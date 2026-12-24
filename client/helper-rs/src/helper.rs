//! The helper itself: one link to every saved server, the tasks they send, the answers that wait for a link, and what the app may ask of it.
//! Everything runs on one thread, so nothing here is locked. It behaves as client/desktop/helper.js does (that one still runs where this program is missing);
//! client/desktop/test-helper-rs.js holds this one to the list test-helper.js has for that one.
use crate::{assistants, files};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Map, Value};
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::rc::Rc;
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::{mpsc, watch, Mutex};
use tokio::task::spawn_local;
use tokio::time::{sleep, timeout};
use tokio_tungstenite::tungstenite::{client::IntoClientRequest, protocol::WebSocketConfig, Error as WsError, Message};

const MAX_MESSAGE: usize = 40 * 1024 * 1024;
const MAX_IMAGES: usize = 12;
const WAIT_BEFORE_DROP: Duration = Duration::from_secs(120); // a waiting task whose server has been gone this long is skipped: the server has given up on it
const KEEP_RESULT: Duration = Duration::from_secs(600); // a finished answer that could not be delivered is offered again for this long
const FRESH: Duration = Duration::from_secs(60); // before a task, an older look at Claude and Codex is taken again

/// How long things wait. Only the test gives others (VT_HELPER_TEST).
pub struct Times {
    pub backoff: Vec<Duration>,
    pub check: Duration, // the servers hear what is ready this often, and an assistant that is not ready is looked at again
    pub settled: Duration, // one that is signed in is looked at this often: each look starts its program
    pub quiet: Duration,
    pub watch: Duration,
}

/// Said once, heard by everyone who waits for it, also later.
struct Signal(watch::Sender<bool>);
impl Signal {
    fn new() -> Self { Signal(watch::channel(false).0) }
    fn say(&self) { self.0.send_replace(true); }
    fn said(&self) -> bool { *self.0.borrow() }
    async fn heard(&self) { let _ = self.0.subscribe().wait_for(|x| *x).await; }
}

#[derive(Clone, Copy, PartialEq)]
enum LinkState { Connecting, Connected, Waiting }

struct Link {
    server: String,
    token: String,
    state: Cell<LinkState>,
    last_error: RefCell<String>,
    since: Cell<Option<SystemTime>>,
    dropped: Cell<Option<Instant>>,
    out: RefCell<Option<mpsc::UnboundedSender<Value>>>,
    held: RefCell<Vec<(Instant, Value)>>,
    recent: RefCell<HashMap<String, Instant>>,
    boot: RefCell<String>,
    closed: Signal,
}

pub struct Job {
    link: Rc<Link>,
    request: String,
    project: String,
    pub kind_of_task: &'static str, // direct (a planning session) or ask (one question)
    pub assistant: &'static str,
    task: RefCell<Value>,
    stop: Signal,
}
impl Job {
    pub async fn stopped(&self) { self.stop.heard().await }
}

#[derive(Default)]
struct Queue { running: usize, waiting: VecDeque<Rc<Job>> }

/// One planning session at a time (it runs for minutes); two quick questions together.
fn slots(kind: &str) -> usize { if kind == "direct" { 1 } else { 2 } }

pub struct Helper {
    pub version: String,
    pub hostname: String,
    pub home: PathBuf,
    pub times: Times,
    pub log: files::Log,
    pub runner: PathBuf,
    pub script: PathBuf,
    pub pretend: Option<PathBuf>, // the test's file with what Claude and Codex are, instead of this computer's
    device: String,
    started: SystemTime,
    links: RefCell<Vec<Rc<Link>>>,
    known: RefCell<HashMap<&'static str, (assistants::State, Instant)>>,
    checking: Mutex<()>,
    direct: RefCell<Queue>,
    ask: RefCell<Queue>,
    jobs: RefCell<Vec<Rc<Job>>>,
    ending: Signal,
}

pub struct Options {
    pub version: String,
    pub hostname: String,
    pub home: PathBuf,
    pub times: Times,
    pub log: files::Log,
    pub runner: PathBuf,
    pub script: PathBuf,
    pub pretend: Option<PathBuf>,
}

fn text(v: &Value, key: &str) -> String { v.get(key).and_then(Value::as_str).unwrap_or("").to_string() }
fn truthy(v: Option<&Value>) -> bool { v.and_then(Value::as_bool).unwrap_or(false) }
fn cut(s: &str, n: usize) -> String { s.chars().take(n).collect() }
fn seconds(t: Duration) -> f64 { (t.as_secs_f64() * 10.0).round() / 10.0 }

fn request_ok(r: &str) -> bool {
    (1..=64).contains(&r.len()) && r.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}

/// The address a server is known by (serverURL in client/desktop/transport.js).
pub fn server_url(value: &str) -> Result<String, String> {
    let u = url::Url::parse(value).map_err(|_| "Invalid URL".to_string())?;
    let plain = u.username().is_empty() && u.password().is_none() && u.path() == "/" && u.query().is_none_or(str::is_empty) && u.fragment().is_none_or(str::is_empty);
    if !["http", "https"].contains(&u.scheme()) || !plain {
        return Err("Choose the processing server address.".into());
    }
    Ok(u.origin().ascii_serialization())
}

/// What went wrong with a connection, in the words the Server page shows.
fn friendly(e: &WsError) -> String {
    use std::io::ErrorKind::*;
    match e {
        WsError::Http(r) if [401, 403].contains(&r.status().as_u16()) => "This server only accepts computers on its own network.".into(),
        WsError::Http(r) => format!("Unexpected server response: {}", r.status().as_u16()),
        WsError::Io(e) => match e.kind() {
            ConnectionRefused | ConnectionReset | ConnectionAborted | BrokenPipe | UnexpectedEof => "The server is not answering.".into(),
            TimedOut | HostUnreachable | NetworkUnreachable => "The server could not be reached.".into(),
            _ if matches!(e.raw_os_error(), Some(11001..=11004)) || e.to_string().contains("lookup") => "The server's address was not found.".into(),
            _ => cut(&e.to_string(), 160),
        },
        WsError::ConnectionClosed | WsError::AlreadyClosed | WsError::Protocol(_) => "The connection was lost.".into(),
        e => cut(&e.to_string(), 160),
    }
}

impl Helper {
    pub fn new(o: Options) -> Rc<Self> {
        Rc::new(Helper {
            device: files::device_id(&o.home),
            version: o.version, hostname: o.hostname, home: o.home, times: o.times, log: o.log, runner: o.runner, script: o.script, pretend: o.pretend,
            started: SystemTime::now(),
            links: RefCell::default(), known: RefCell::default(), checking: Mutex::new(()),
            direct: RefCell::default(), ask: RefCell::default(), jobs: RefCell::default(), ending: Signal::new(),
        })
    }

    pub fn started(&self) -> String { files::iso(self.started) }

    /// The saved servers are reached again, and Claude and Codex are looked at for as long as the helper runs.
    pub fn begin(self: &Rc<Self>) {
        self.log.line(&format!("helper {} started (pid {})", self.version, std::process::id()));
        for s in files::read_json(&self.home.join("helper.json")).and_then(|v| v.get("servers")?.as_array().cloned()).unwrap_or_default() {
            match server_url(&text(&s, "server")) {
                Ok(server) => self.link(server, text(&s, "token")),
                Err(e) => self.log.line(&format!("skipped a saved server: {e}")),
            }
        }
        let me = self.clone();
        spawn_local(async move {
            me.check(false).await;
            loop {
                sleep(me.times.check).await;
                me.check(false).await;
                me.links.borrow().iter().for_each(|l| me.announce(l));
            }
        });
    }

    /// Everything it does is stopped; a task gets a moment to end the program it started.
    pub async fn end(&self) {
        self.ending.say();
        for l in self.links.take() { self.close(&l); }
        self.jobs.borrow().iter().for_each(|j| j.stop.say());
        for _ in 0..60 {
            if self.direct.borrow().running + self.ask.borrow().running == 0 { break; }
            sleep(Duration::from_millis(50)).await;
        }
        self.log.line("helper stopped");
    }

    // ------------------------------------------------------------------ Claude and Codex
    /// `now` looks at both; otherwise only at those whose last look is old enough. Someone who asks while a look is going on gets that one.
    pub async fn check(&self, now: bool) {
        let asked = Instant::now();
        let busy = self.checking.try_lock().is_err();
        let _one = self.checking.lock().await;
        if busy && self.known.borrow().values().filter(|(_, at)| *at >= asked).count() == assistants::KINDS.len() { return; }
        let look = |kind: &'static str| async move {
            let due = match self.known.borrow().get(kind) {
                Some((s, at)) if !now => at.elapsed() >= if s.found && s.logged_in { self.times.settled } else { Duration::ZERO },
                _ => true,
            };
            if !due { return; }
            let state = match &self.pretend {
                None => assistants::status(kind, &self.runner).await,
                Some(f) => {
                    let v = files::read_json(f).and_then(|v| v.get(kind).cloned()).unwrap_or_default();
                    assistants::State { found: truthy(v.get("found")), logged_in: truthy(v.get("logged_in")), version: text(&v, "version"), reason: text(&v, "reason") }
                }
            };
            self.known.borrow_mut().insert(kind, (state, Instant::now()));
        };
        tokio::join!(look("claude"), look("codex"));
    }

    fn announce(&self, link: &Link) {
        for kind in assistants::KINDS {
            if let Some((s, _)) = self.known.borrow().get(kind).filter(|(s, _)| s.found) {
                self.send(link, json!({ "type": "director", "director": kind, "device_name": self.hostname, "version": s.version, "logged_in": s.logged_in }));
            }
        }
    }

    // ------------------------------------------------------------------ one link per server
    fn link(self: &Rc<Self>, server: String, token: String) {
        let link = Rc::new(Link {
            server, token, state: Cell::new(LinkState::Connecting), last_error: RefCell::default(), since: Cell::new(None), dropped: Cell::new(None),
            out: RefCell::default(), held: RefCell::default(), recent: RefCell::default(), boot: RefCell::default(), closed: Signal::new(),
        });
        let mut links = self.links.borrow_mut();
        match links.iter().position(|l| l.server == link.server) {
            Some(n) => { let old = std::mem::replace(&mut links[n], link.clone()); self.close(&old); }
            None => links.push(link.clone()),
        }
        let me = self.clone();
        spawn_local(async move {
            tokio::select! { _ = me.keep(&link) => {}, _ = link.closed.heard() => {} }
            link.out.take();
        });
    }

    fn close(&self, link: &Rc<Link>) {
        link.closed.say();
        self.stop_jobs(link);
    }

    fn stop_jobs(&self, link: &Rc<Link>) -> usize {
        self.jobs.borrow().iter().filter(|j| Rc::ptr_eq(&j.link, link)).map(|j| j.stop.say()).count()
    }

    /// Connected, and connected again whenever it ends.
    async fn keep(self: &Rc<Self>, link: &Rc<Link>) {
        let mut attempts = 0;
        loop {
            link.state.set(LinkState::Connecting);
            match timeout(Duration::from_secs(15), self.open(link)).await {
                Err(_) => *link.last_error.borrow_mut() = "The server could not be reached.".into(),
                Ok(Err(e)) => *link.last_error.borrow_mut() = friendly(&e),
                Ok(Ok(sock)) => {
                    attempts = 0;
                    let why = self.talk(link, sock).await;
                    self.log.line(&format!("lost the connection to {}", link.server));
                    *link.last_error.borrow_mut() = why;
                }
            }
            link.state.set(LinkState::Waiting);
            link.since.set(None);
            link.dropped.set(Some(Instant::now()));
            sleep(self.times.backoff[attempts.min(self.times.backoff.len() - 1)]).await;
            attempts += 1;
        }
    }

    async fn open(&self, link: &Link) -> Result<Sock, WsError> {
        let mut request = format!("{}/ws", link.server.replacen("http", "ws", 1)).into_client_request()?;     // http: ws:, https: wss:
        let headers = request.headers_mut();
        headers.insert("X-VT-Device", self.device.parse()?);
        if !link.token.is_empty() { headers.insert("Authorization", format!("Bearer {}", link.token).parse()?); }
        let config = WebSocketConfig::default().max_message_size(Some(MAX_MESSAGE)).max_frame_size(Some(MAX_MESSAGE)).read_buffer_size(16 * 1024);
        Ok(tokio_tungstenite::connect_async_with_config(request, Some(config), true).await?.0)
    }

    /// Until the connection ends; the answer is why it did.
    async fn talk(self: &Rc<Self>, link: &Rc<Link>, sock: Sock) -> String {
        let (mut to, mut from) = sock.split();
        let (tx, mut out) = mpsc::unbounded_channel::<Value>();
        link.out.replace(Some(tx));
        link.state.set(LinkState::Connected);
        link.last_error.borrow_mut().clear();
        link.since.set(Some(SystemTime::now()));
        self.log.line(&format!("connected to {}", link.server));
        self.announce(link);
        {
            let (me, link) = (self.clone(), link.clone());
            spawn_local(async move { me.check(true).await; me.announce(&link); });
        }
        for (at, m) in link.held.take() { if at.elapsed() < KEEP_RESULT { self.deliver(link, m); } }

        let mut seen = Instant::now();
        let mut watch = tokio::time::interval(self.times.watch);
        let quiet = "The connection went quiet.".to_string();
        let mut unsent = None;
        let why = loop {
            tokio::select! {
                m = from.next() => match m {
                    Some(Ok(m)) => { seen = Instant::now(); if let Message::Text(_) | Message::Binary(_) = m { self.heard(link, m.into_data().as_ref()); } }
                    Some(Err(e)) => break friendly(&e),
                    None => break "The connection was lost.".into(),
                },
                m = out.recv() => {
                    let Some(m) = m else { break String::new() };
                    match timeout(self.times.quiet, to.send(Message::text(m.to_string()))).await {
                        Ok(Ok(())) => {}
                        Ok(Err(e)) => { unsent = Some(m); break friendly(&e); }
                        Err(_) => { unsent = Some(m); break quiet; }
                    }
                }
                // a connection that went quiet (the computer slept, a router dropped it) is replaced: nothing is heard from a dead one
                _ = watch.tick() => {
                    if seen.elapsed() > self.times.quiet { break quiet; }
                    if !matches!(timeout(self.times.quiet, to.send(Message::Ping(Default::default()))).await, Ok(Ok(()))) { break "The connection was lost.".into(); }
                }
            }
        };
        link.out.take();
        // an answer that did not leave any more is held for the next connection
        while let Some(m) = unsent.take().or_else(|| out.try_recv().ok()) {
            if text(&m, "type").ends_with("_done") { self.hold(link, m); }
        }
        why
    }

    fn send(&self, link: &Link, message: Value) -> Option<Value> {
        match &*link.out.borrow() { Some(out) => out.send(message).err().map(|e| e.0), None => Some(message) }
    }

    /// A finished answer goes back on the same link; when that link is down it is offered again as soon as it returns.
    fn deliver(&self, link: &Link, message: Value) {
        if let Some(m) = self.send(link, message) { self.hold(link, m); }
    }

    fn hold(&self, link: &Link, message: Value) {
        let mut held = link.held.borrow_mut();
        held.push((Instant::now(), message));
        if held.len() > 20 { held.remove(0); }
    }

    // ------------------------------------------------------------------ tasks
    fn heard(self: &Rc<Self>, link: &Rc<Link>, raw: &[u8]) {
        let Ok(task) = serde_json::from_slice::<Value>(raw) else { return };
        let kind = text(&task, "type");
        if kind == "hello" { return self.hello(link, &text(&task, "boot")); }
        let request = text(&task, "request");
        if !request_ok(&request) { return; }
        let kind: &'static str = match kind.as_str() {
            "cancel" => {
                if let Some(j) = self.job(link, &request) { j.stop.say(); self.log.line(&format!("cancelled {} {request}", j.kind_of_task)); }
                return;
            }
            "direct" => "direct",
            "ask" => "ask",
            _ => return,
        };
        let refuse = |why: &str| self.deliver(link, json!({ "type": done(kind), "request": request, "ok": false, "text": "", "error": why, "error_kind": "other" }));
        if text(&task, "prompt").is_empty() { return refuse("The request had no prompt."); }
        let pictures = match task.get("images") { None | Some(Value::Null) => Some(0), Some(Value::Array(a)) => Some(a.len()), _ => None };
        if kind == "ask" && pictures.is_none_or(|n| n > MAX_IMAGES) { return refuse("Too many pictures were sent."); }
        link.recent.borrow_mut().retain(|_, at| at.elapsed() <= KEEP_RESULT);
        // the server asked again after a dropped connection: this one is being done, or was done and its answer is sent or held
        if self.job(link, &request).is_some() || link.recent.borrow().contains_key(&request) { return; }
        let job = Rc::new(Job {
            link: link.clone(), project: text(&task, "project"), kind_of_task: kind, assistant: if text(&task, "assistant") == "codex" { "codex" } else { "claude" },
            request, task: RefCell::new(task), stop: Signal::new(),
        });
        self.jobs.borrow_mut().push(job.clone());
        self.queue(kind).borrow_mut().waiting.push_back(job);
        self.pump(kind);
    }

    fn queue(&self, kind: &str) -> &RefCell<Queue> { if kind == "direct" { &self.direct } else { &self.ask } }
    fn job(&self, link: &Rc<Link>, request: &str) -> Option<Rc<Job>> { self.jobs.borrow().iter().find(|j| Rc::ptr_eq(&j.link, link) && j.request == request).cloned() }
    fn forget(&self, job: &Rc<Job>) { self.jobs.borrow_mut().retain(|j| !Rc::ptr_eq(j, job)); }

    /// The first thing a server says. Another boot id than last time means the server restarted: nothing it was waiting for exists any more, so work for it stops.
    fn hello(&self, link: &Rc<Link>, boot: &str) {
        let boot = cut(boot, 40);
        if boot.is_empty() { return; }
        let before = link.boot.replace(boot.clone());
        if !before.is_empty() && before != boot {
            let stopped = self.stop_jobs(link);
            link.held.borrow_mut().clear();
            link.recent.borrow_mut().clear();
            self.log.line(&format!("{} was restarted: stopped {stopped} task(s) it was waiting for", link.server));
        }
    }

    fn pump(self: &Rc<Self>, kind: &'static str) {
        loop {
            let job = {
                let mut q = self.queue(kind).borrow_mut();
                if q.running >= slots(kind) { return; }
                let Some(job) = q.waiting.pop_front() else { return };
                let gone = job.link.closed.said() || (job.link.state.get() != LinkState::Connected && job.link.dropped.get().is_some_and(|t| t.elapsed() > WAIT_BEFORE_DROP));
                if job.stop.said() || gone { self.forget(&job); continue; }
                q.running += 1;
                job
            };
            let me = self.clone();
            spawn_local(async move {
                let began = Instant::now();
                let r = me.perform(&job).await;
                me.queue(kind).borrow_mut().running -= 1;
                me.forget(&job);
                let ok = truthy(r.get("ok"));
                let problem = text(&r, "error_kind");
                if !ok && problem == "login" { me.known.borrow_mut().remove(job.assistant); }                        // looked at again at the next chance
                let how = if ok { "done".into() } else { format!("failed ({})", if problem.is_empty() { "other" } else { &problem }) };
                me.log.line(&format!("{kind} {} {how} in {} s", job.request, seconds(began.elapsed())));
                if !job.stop.said() {
                    job.link.recent.borrow_mut().insert(job.request.clone(), Instant::now());
                    me.deliver(&job.link, answer(&job, ok, r));
                }
                me.pump(kind);
            });
        }
    }

    async fn perform(&self, job: &Job) -> Value {
        let fresh = |s: &Self| s.known.borrow().get(job.assistant).is_some_and(|(_, at)| at.elapsed() < FRESH);
        if !fresh(self) { self.check(true).await; }
        let name = if job.assistant == "codex" { "Codex" } else { "Claude" };
        let refused = |why: String| json!({ "ok": false, "error": why, "error_kind": "login" });
        match self.known.borrow().get(job.assistant) {
            Some((s, _)) if s.found && s.logged_in => {}
            Some((s, _)) if s.found => return refused(format!("{name} is not signed in on this computer. Open it once and sign in.")),
            _ => return refused(format!("{name} is not installed on this computer.")),
        }
        let mut t = job.task.take();
        let mut take = |key: &str| t.get_mut(key).map(Value::take).unwrap_or(Value::Null);
        let task = if job.kind_of_task == "direct" {
            let scoped = take("director_token");                             // a task receives only its project's credential, never the computer's own key beside it
            let own = if scoped.as_str().unwrap_or("").is_empty() { job.link.token.as_str() } else { "" };
            json!({ "prompt": take("prompt"), "server": job.link.server, "token": own, "directorToken": scoped, "model": take("model") })
        } else {
            json!({ "system": take("system"), "prompt": take("prompt"), "schema": take("schema"), "images": take("images"), "model": take("model"), "timeout": take("timeout") })
        };
        assistants::perform(job, task, &self.runner, &self.script, |m| {
            if let Some(line) = m.get("log") { self.send(&job.link, json!({ "type": "director_log", "request": job.request, "project": job.project, "message": line })); }
            if let Some(note) = m.get("note").and_then(Value::as_str) { self.log.line(&format!("{}: {}", job.request, cut(note, 300))); }
        }).await
    }

    // ------------------------------------------------------------------ what a person (or the app) can ask of it
    pub fn info(&self) -> Value {
        let known = self.known.borrow();
        let ready: Map<String, Value> = assistants::KINDS.iter().map(|k| (k.to_string(), match known.get(k) {
            Some((s, _)) => json!({ "found": s.found, "logged_in": s.logged_in, "version": s.version, "reason": s.reason }),
            None => json!({ "found": false, "logged_in": false, "version": "", "reason": "Checking…" }),
        })).collect();
        let servers: Vec<Value> = self.links.borrow().iter().map(|l| json!({
            "server": l.server, "connected": l.state.get() == LinkState::Connected,
            "state": match l.state.get() { LinkState::Connecting => "connecting", LinkState::Connected => "connected", LinkState::Waiting => "waiting" },
            "last_error": *l.last_error.borrow(), "since": l.since.get().map(files::iso),
        })).collect();
        let count = |q: &RefCell<Queue>| { let q = q.borrow(); json!({ "running": q.running, "waiting": q.waiting.len() }) };
        json!({
            "role": "helper", "version": self.version, "pid": std::process::id(), "started": self.started(), "rss_mb": files::memory_mb(), "program": "rust",
            "servers": servers, "assistants": ready, "busy": self.direct.borrow().running + self.ask.borrow().running > 0,
            "queue": { "direct": count(&self.direct), "ask": count(&self.ask) },
        })
    }

    fn save(&self) -> Result<(), String> {
        let servers: Vec<Value> = self.links.borrow().iter().map(|l| if l.token.is_empty() { json!({ "server": l.server }) } else { json!({ "server": l.server, "token": l.token }) }).collect();
        files::write_private(&self.home.join("helper.json"), &json!({ "version": 1, "servers": servers })).map_err(|e| e.to_string())
    }

    pub fn add_server(self: &Rc<Self>, body: &Value) -> Result<Value, String> {
        let server = server_url(&text(body, "server"))?;
        let key = match body.get("token") {                                   // only a server outside the person's own network asks for one
            None | Some(Value::Null) => "",
            Some(Value::String(s)) if s.len() <= 512 && s.bytes().all(|c| (0x20..0x7f).contains(&c)) => s,
            _ => return Err("That key is not valid.".into()),
        };
        if !self.links.borrow().iter().any(|l| l.server == server && l.token == key) {
            self.link(server, key.to_string());
            self.save()?;
        }
        Ok(self.info())
    }

    pub fn remove_server(&self, body: &Value) -> Result<Value, String> {
        let server = server_url(&text(body, "server"))?;
        let found = self.links.borrow().iter().position(|l| l.server == server);
        if let Some(n) = found {
            let link = self.links.borrow_mut().remove(n);
            self.close(&link);
            self.save()?;
        }
        Ok(self.info())
    }

    pub async fn refresh(&self) -> Value {
        self.check(true).await;
        self.links.borrow().iter().for_each(|l| self.announce(l));
        self.info()
    }
}

type Sock = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

fn done(kind: &str) -> &'static str { if kind == "direct" { "director_done" } else { "ask_done" } }

fn answer(job: &Job, ok: bool, mut r: Value) -> Value {
    let error = cut(&text(&r, "error"), 500);
    let mut take = |key: &str, other: Value| r.get_mut(key).map(Value::take).filter(|v| !v.is_null()).unwrap_or(other);
    let mut a = json!({ "type": done(job.kind_of_task), "request": job.request, "ok": ok, "error": error, "error_kind": take("error_kind", json!("")) });
    if job.kind_of_task == "direct" {
        a["exit_code"] = take("exit_code", Value::Null);
        a["model"] = take("model", json!(""));
    } else {
        a["text"] = if ok { take("text", json!("")) } else { json!("") };
        a["models"] = take("models", json!([]));
    }
    a
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_server_is_known_by_its_plain_address() {
        assert_eq!(server_url("http://192.168.1.5:8765/").unwrap(), "http://192.168.1.5:8765");
        assert_eq!(server_url("HTTPS://Video.Example:443").unwrap(), "https://video.example");
        for bad in ["ftp://nowhere", "http://a/b", "http://u:p@a", "http://a/?x=1", "http://a/#x", "", "nonsense"] { assert!(server_url(bad).is_err(), "{bad}"); }
    }

    #[test]
    fn a_request_has_a_plain_name() {
        assert!(request_ok("a-1_B") && !request_ok("") && !request_ok("a b") && !request_ok(&"x".repeat(65)));
    }
}
