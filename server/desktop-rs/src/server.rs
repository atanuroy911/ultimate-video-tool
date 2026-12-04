//! Starting, watching and stopping the Python processing server (the Rust side of server/desktop/main.js, server-control.js and
//! server-port.js). Only a server on this computer (127.0.0.1) is ever controlled.
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Where the Python server comes from. R2.1 runs the repository's own (`VT_USE_REPO=1`); the first-run setup of a portable Python
/// (server/desktop/bootstrap.js) is R2.2.
pub struct Launch {
    pub python: PathBuf,
    pub cwd: PathBuf,
    pub env: Vec<(String, String)>,
}

pub struct Server {
    pub home: PathBuf,
    child: Mutex<Option<Child>>,
    origin: Mutex<Option<String>>,
    stopping: Mutex<bool>,
    crashes: Mutex<Vec<u64>>,
    log: Mutex<()>,
}

fn now_ms() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }

pub fn iso_now() -> String {
    // seconds since 1970 as an ISO-like UTC time, without a date library
    let s = now_ms() / 1000;
    let (days, rem) = (s / 86400, s % 86400);
    let (h, m, sec) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    let (y, mo, d) = civil(days as i64);
    format!("{y:04}-{mo:02}-{d:02}T{h:02}:{m:02}:{sec:02}Z")
}

fn civil(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

/// What to do when the server process ends (server-control.js afterExit): "none" while we stop it, "asked" for the server's own
/// restart (exit code 75), "crash" to start a crashed server again (at most 3 times in 10 minutes), "failed" after that.
pub fn after_exit(code: Option<i32>, stopping: bool, crashes: &mut Vec<u64>, now: u64) -> &'static str {
    if stopping { return "none"; }
    if code == Some(75) { return "asked"; }
    if code == Some(0) { return "stopped"; }
    crashes.retain(|t| now.saturating_sub(*t) <= 600_000);
    if crashes.len() >= 3 { return "failed"; }
    crashes.push(now);
    "crash"
}

/// Only http(s)://127.0.0.1|localhost|[::1]:port/ may be controlled.
pub fn local_url(value: &str) -> Result<String, String> {
    let bad = || "The server manager can control only a local processing server.".to_string();
    let rest = value.strip_prefix("http://").ok_or_else(bad)?;
    let rest = rest.trim_end_matches('/');
    let (host, port) = rest.rsplit_once(':').ok_or_else(bad)?;
    if !["127.0.0.1", "localhost", "[::1]"].contains(&host) || port.parse::<u16>().is_err() || rest.contains('@') || rest.contains('/') {
        return Err(bad());
    }
    Ok(format!("http://{host}:{port}"))
}

pub fn request(base: &str, route: &str, method: &str, body: Option<Value>) -> Result<Value, String> {
    let origin = local_url(base)?;
    if !route.starts_with('/') || route.starts_with("//") { return Err("Invalid local server request.".into()); }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(5)).redirects(0).build();
    let req = agent.request(method, &format!("{origin}{route}")).set("Content-Type", "application/json");
    let res = if method == "POST" { req.send_json(body.unwrap_or(json!({}))) } else { req.call() };
    match res {
        Ok(r) => r.into_json::<Value>().map_err(|_| "The local server returned an unreadable response.".into()),
        Err(ureq::Error::Status(code, r)) => {
            let detail = r.into_json::<Value>().ok().and_then(|v| v.get("detail").and_then(|d| d.as_str().map(String::from)));
            Err(detail.unwrap_or_else(|| format!("Server request failed ({code}).")))
        }
        Err(_) => Err("The local server did not answer in time.".into()),
    }
}

/// What the page shows about the server (server-control.js inspect).
pub fn inspect(base: Option<&str>) -> Value {
    let Some(base) = base else { return json!({"running": false, "addresses": [], "name": "This computer"}) };
    let url = local_url(base).unwrap_or_default();
    let run = || -> Result<Value, String> {
        request(base, "/api/health", "GET", None)?;
        let info = request(base, "/api/server", "GET", None)?;
        let gpu = request(base, "/api/system/gpus", "GET", None).ok().and_then(|g| {
            let cards = g.get("cards")?.as_array()?;
            let needs = g.get("needs_choice")?.as_bool()?;
            let allowed: Vec<Value> = cards.iter().filter(|c| c.get("allowed").and_then(Value::as_bool) == Some(true)).filter_map(|c| c.get("name").cloned()).collect();
            Some(json!({"cards": cards.len(), "needs_choice": needs, "allowed": allowed}))
        });
        Ok(json!({"running": true, "name": info.get("name"), "addresses": info.get("addresses").cloned().unwrap_or(json!([])), "url": url,
                  "gpu": gpu, "trust": info.get("trust_network").and_then(Value::as_bool) == Some(true)}))
    };
    run().unwrap_or_else(|e| json!({"running": false, "addresses": [], "url": url, "reason": e}))
}

fn occupied(port: u16) -> bool {
    ["127.0.0.1", "[::1]"].iter().any(|h| {
        format!("{h}:{port}").parse::<SocketAddr>().map(|a| TcpStream::connect_timeout(&a, Duration::from_millis(800)).is_ok()).unwrap_or(false)
    })
}

/// A free local port: the preferred one when nothing answers on it (Windows accepts overlapping binds, so a real connection is tried).
pub fn choose_port(preferred: u16, required: bool) -> Result<u16, String> {
    if preferred != 0 && !occupied(preferred) && TcpListener::bind(("127.0.0.1", preferred)).is_ok() { return Ok(preferred); }
    if required { return Err(format!("Port {preferred} is already in use.")); }
    for _ in 0..8 {
        let port = TcpListener::bind(("127.0.0.1", 0)).and_then(|l| l.local_addr()).map(|a| a.port()).map_err(|e| e.to_string())?;
        if !occupied(port) { return Ok(port); }
    }
    Err("Could not find an available local server port.".into())
}

fn ready(port: u16) -> bool {
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_millis(1500)).build();
    agent.get(&format!("http://127.0.0.1:{port}/.well-known/video-tool")).call().ok()
        .and_then(|r| r.into_json::<Value>().ok()).and_then(|v| v.get("app").and_then(|a| a.as_str().map(|s| s == "video-tool"))).unwrap_or(false)
}

fn kill_tree(child: &mut Child) {
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill").args(["/pid", &child.id().to_string(), "/T", "/F"]).creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::null()).stderr(Stdio::null()).status();
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new("kill").args(["-TERM", &child.id().to_string()]).status();
    }
    let until = Instant::now() + Duration::from_secs(8);
    while Instant::now() < until {
        if let Ok(Some(_)) = child.try_wait() { return; }
        thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
}

impl Server {
    pub fn new(home: PathBuf) -> Arc<Self> {
        let _ = fs::create_dir_all(&home);
        Arc::new(Self { home, child: Mutex::new(None), origin: Mutex::new(None), stopping: Mutex::new(false), crashes: Mutex::new(vec![]), log: Mutex::new(()) })
    }

    pub fn log_file(&self) -> PathBuf { self.home.join("desktop.log") }

    pub fn log(&self, line: &str) {
        let _g = self.log.lock().unwrap();
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(self.log_file()) {
            let _ = writeln!(f, "[{}] {}", iso_now(), line.trim_end());
        }
    }

    pub fn read_log(&self) -> String {
        let text = fs::read_to_string(self.log_file()).unwrap_or_default();
        let cut = text.len().saturating_sub(2_000_000);
        let mut start = cut;
        while start < text.len() && !text.is_char_boundary(start) { start += 1; }
        text[start..].to_string()
    }

    pub fn origin(&self) -> Option<String> { self.origin.lock().unwrap().clone() }

    fn status_file(&self, v: Value) { let _ = fs::write(self.home.join("server-status.json"), v.to_string()); }

    pub fn running_pid(&self) -> Option<u32> {
        let mut c = self.child.lock().unwrap();
        match c.as_mut() { Some(ch) => matches!(ch.try_wait(), Ok(None)).then(|| ch.id()), None => None }
    }

    pub fn stop(&self) {
        *self.stopping.lock().unwrap() = true;
        if let Some(mut ch) = self.child.lock().unwrap().take() {
            if matches!(ch.try_wait(), Ok(None)) { kill_tree(&mut ch); }
        }
        *self.origin.lock().unwrap() = None;
        *self.stopping.lock().unwrap() = false;
        self.status_file(json!({"running": false}));
    }

    /// Start the server and wait until it answers; `on_exit` is told what to do when it ends later ("asked", "crash", "failed", "stopped").
    pub fn start(self: &Arc<Self>, launch: &Launch, preferred: u16, required: bool, progress: &dyn Fn(&str), on_exit: Arc<dyn Fn(&'static str) + Send + Sync>) -> Result<(), String> {
        if let (Some(_), Some(o)) = (self.running_pid(), self.origin()) {
            if ready(o.rsplit(':').next().and_then(|p| p.parse().ok()).unwrap_or(0)) { return Ok(()); }
        }
        let mut port = choose_port(preferred, required)?;
        for attempt in 0..4 {
            self.log(&format!("Starting processing API on {port}"));
            let mut cmd = Command::new(&launch.python);
            cmd.args(["-m", "vt.cli", "studio", "--host", "0.0.0.0", "--port", &port.to_string(), "--no-open"])
                .current_dir(&launch.cwd).envs(launch.env.iter().map(|(k, v)| (k.as_str(), v.as_str())))
                .env("VT_SUPERVISOR", "desktop").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);
            let mut child = cmd.spawn().map_err(|e| format!("The processing server could not start: {e}"))?;
            let output = Arc::new(Mutex::new(String::new()));
            for pipe in [child.stdout.take().map(|p| Box::new(p) as Box<dyn std::io::Read + Send>), child.stderr.take().map(|p| Box::new(p) as Box<dyn std::io::Read + Send>)].into_iter().flatten() {
                let (me, out) = (Arc::clone(self), Arc::clone(&output));
                thread::spawn(move || {
                    for line in BufReader::new(pipe).lines().map_while(Result::ok) {
                        me.log(&line);
                        let mut o = out.lock().unwrap();
                        o.push_str(&line); o.push('\n');
                        if o.len() > 12000 { let cut = o.len() - 12000; let mut s = cut; while !o.is_char_boundary(s) { s += 1; } o.drain(..s); }
                    }
                });
            }
            let pid = child.id();
            *self.child.lock().unwrap() = Some(child);
            let until = Instant::now() + Duration::from_secs(90);
            while Instant::now() < until && self.running_pid() == Some(pid) {
                if ready(port) {
                    let origin = format!("http://127.0.0.1:{port}");
                    *self.origin.lock().unwrap() = Some(origin.clone());
                    self.status_file(json!({"running": true, "url": origin, "pid": pid, "at": iso_now()}));
                    self.watch(pid, on_exit);
                    return Ok(());
                }
                thread::sleep(Duration::from_millis(350));
            }
            let out = output.lock().unwrap().to_lowercase();
            let in_use = ["already in use", "eaddrinuse", "10048", "address already"].iter().any(|s| out.contains(s));
            if attempt < 3 && !required && in_use {
                self.stop();
                port = choose_port(0, false)?;
                progress("Choosing another address automatically…");
                continue;
            }
            self.stop();
            return Err("The processing server could not start. View the log for details.".into());
        }
        Err("The processing server could not start. View the log for details.".into())
    }

    fn watch(self: &Arc<Self>, pid: u32, on_exit: Arc<dyn Fn(&'static str) + Send + Sync>) {
        let me = Arc::clone(self);
        thread::spawn(move || loop {
            thread::sleep(Duration::from_millis(500));
            let mut guard = me.child.lock().unwrap();
            let Some(ch) = guard.as_mut() else { return };
            if ch.id() != pid { return; }
            if let Ok(Some(status)) = ch.try_wait() {
                guard.take();
                drop(guard);
                me.log(&format!("Processing server exited {:?}", status.code()));
                *me.origin.lock().unwrap() = None;
                let stopping = *me.stopping.lock().unwrap();
                let next = after_exit(status.code(), stopping, &mut me.crashes.lock().unwrap(), now_ms());
                if next != "none" { on_exit(next); }
                return;
            }
        });
    }
}

/// The server's home folder: %APPDATA%/Ultimate Video Tool Server, or UVT_DEV_HOME/server while developing.
pub fn home() -> PathBuf {
    if let Ok(dev) = std::env::var("UVT_DEV_HOME") { return Path::new(&dev).join("server"); }
    #[cfg(windows)]
    let base = std::env::var("APPDATA").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from("."));
    #[cfg(not(windows))]
    let base = std::env::var("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".config"));
    base.join("Ultimate Video Tool Server")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_local_servers_are_controlled() {
        assert_eq!(local_url("http://127.0.0.1:8790").unwrap(), "http://127.0.0.1:8790");
        assert_eq!(local_url("http://localhost:8790/").unwrap(), "http://localhost:8790");
        for bad in ["http://192.168.1.5:8790", "http://127.0.0.1.evil.com:80", "http://user@127.0.0.1:8790", "http://127.0.0.1:8790/x", "file:///c:/", "http://127.0.0.1"] {
            assert!(local_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_crashed_server_is_started_again_at_most_three_times_in_ten_minutes() {
        let mut c = vec![];
        assert_eq!(after_exit(Some(1), true, &mut c, 0), "none");
        assert_eq!(after_exit(Some(75), false, &mut c, 0), "asked");
        assert_eq!(after_exit(Some(0), false, &mut c, 0), "stopped");
        for t in [1, 2, 3] { assert_eq!(after_exit(Some(1), false, &mut c, t), "crash"); }
        assert_eq!(after_exit(Some(1), false, &mut c, 4), "failed");
        assert_eq!(after_exit(Some(1), false, &mut c, 700_000), "crash");
    }

    #[test]
    fn dates_are_written_in_utc() {
        assert_eq!(civil(0), (1970, 1, 1));
        assert_eq!(civil(20_427), (2025, 12, 5));
    }

    #[test]
    fn a_free_port_is_found_when_the_preferred_one_is_taken() {
        let l = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let taken = l.local_addr().unwrap().port();
        assert!(choose_port(taken, true).is_err());
        let p = choose_port(taken, false).unwrap();
        assert_ne!(p, taken);
    }
}
