#![cfg_attr(windows, windows_subsystem = "windows")]
//! The helper: the small program on this computer that keeps Claude and Codex ready for your Video Tool servers.
//! It starts with the computer and stays when the app is closed. It only calls out to each saved server (/ws), so firewalls and routers never matter.
//! The app starts it (client/desktop/helper-control.js) and tells it, through the environment:
//!   VT_HELPER_HOME     the folder of its files        VT_HELPER_VERSION  the app's version (an older helper is replaced)
//!   VT_HELPER_RUNNER   the app's own program, used as Node to run one task       VT_HELPER_TASK  the script for one task (helper-task.js)
//!   VT_HELPER_NAME     another name for this computer                            VT_HELPER_TEST  other waiting times and pretended assistants, for the test
mod assistants;
mod files;
mod helper;

use helper::{Helper, Options, Times};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::{sleep, timeout};

const MAX_BODY: usize = 64 * 1024;

fn main() {
    let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().expect("the system gives a runtime");
    let code = tokio::task::LocalSet::new().block_on(&rt, run());
    std::process::exit(code);
}

async fn run() -> i32 {
    let home = files::home();
    let run_file = home.join("helper-run.json");
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "--stop" || a == "--status") {
        let stop = args.iter().any(|a| a == "--stop");
        let other = files::read_json(&run_file).unwrap_or_default();
        let answer = if stop { call(&other, "POST", "/stop").await } else { call(&other, "GET", "/status").await };
        println!("{}", match &answer { None => "not running".into(), Some(_) if stop => "stopping".into(), Some(b) => format!("{b:#}") });
        return i32::from(answer.is_none() && !stop);
    }
    if std::fs::create_dir_all(&home).is_err() { return 1; }
    let Ok(listener) = TcpListener::bind("127.0.0.1:0").await else { return 1 };
    let port = listener.local_addr().map(|a| a.port()).unwrap_or(0);
    let key: Rc<str> = files::random_hex(32).into();

    let test = std::env::var("VT_HELPER_TEST").ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).unwrap_or_default();
    let ms = |name: &str, or: u64| Duration::from_millis(test.get(name).and_then(Value::as_u64).unwrap_or(or).max(1));
    let backoff = test.get("backoff").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_u64).collect()).filter(|a: &Vec<u64>| !a.is_empty());
    let var = |n: &str| std::env::var(n).unwrap_or_default();
    let helper = Helper::new(Options {
        version: Some(var("VT_HELPER_VERSION")).filter(|v| !v.is_empty()).unwrap_or_else(|| env!("CARGO_PKG_VERSION").into()),
        hostname: files::hostname(),
        log: files::Log { file: home.join("helper.log"), limit: test.get("log_limit").and_then(Value::as_u64).unwrap_or(1024 * 1024) },
        home,
        times: Times {
            backoff: backoff.unwrap_or_else(|| vec![2000, 4000, 8000, 16000, 30000]).into_iter().map(Duration::from_millis).collect(),
            check: ms("check", 20_000), settled: ms("settled", 300_000), quiet: ms("quiet", 70_000), watch: ms("watch", 10_000),
        },
        runner: PathBuf::from(var("VT_HELPER_RUNNER")),
        script: PathBuf::from(var("VT_HELPER_TASK")),
        pretend: test.get("assistants").and_then(Value::as_str).map(PathBuf::from),
    });

    // the connection answers while the file is claimed, so another one that starts now finds this one alive
    let (quit, mut told) = tokio::sync::mpsc::unbounded_channel::<()>();
    let (serving, k) = (helper.clone(), key.clone());
    tokio::task::spawn_local(async move {
        loop {
            match listener.accept().await {
                Ok((sock, _)) => { tokio::task::spawn_local(serve(sock, serving.clone(), k.clone(), quit.clone())); }
                Err(_) => sleep(Duration::from_millis(100)).await,
            }
        }
    });
    let mine = json!({ "port": port, "key": &*key, "pid": std::process::id(), "started": helper.started() });
    match claim(&run_file, &mine).await { Ok(true) => {} Ok(false) => return 0, Err(_) => return 1 }
    helper.begin();
    tokio::select! { _ = told.recv() => {}, _ = ended_from_outside() => {} }
    sleep(Duration::from_millis(50)).await; // the one who asked gets its answer
    // first: nobody may find a helper that is on its way out
    if files::read_json(&run_file).is_some_and(|r| r["pid"] == mine["pid"]) { let _ = std::fs::remove_file(&run_file); }
    helper.end().await;
    0
}

#[cfg(unix)]
async fn ended_from_outside() {
    use tokio::signal::unix::{signal, SignalKind};
    match (signal(SignalKind::terminate()), signal(SignalKind::interrupt())) {
        (Ok(mut a), Ok(mut b)) => { tokio::select! { _ = a.recv() => {}, _ = b.recv() => {} } }
        _ => std::future::pending().await,
    }
}
#[cfg(not(unix))]
async fn ended_from_outside() { std::future::pending().await }

/// One helper per user: the run file names a helper that answers, or it is stale. True when this one owns the file now.
async fn claim(file: &Path, mine: &Value) -> std::io::Result<bool> {
    for _ in 0..4 {
        match files::claim(file, mine) {
            Ok(()) => return Ok(true),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e),
        }
        let mut other = files::read_json(file);
        if other.is_none() { sleep(Duration::from_millis(250)).await; other = files::read_json(file); } // being written by a helper that started this instant
        if let Some(o) = &other { if call(o, "GET", "/status").await.is_some_and(|b| b["role"] == "helper") { return Ok(false); } }
        let _ = std::fs::remove_file(file);
    }
    Ok(false)
}

/// Ask a running helper (its port and key are in helper-run.json) something. None when nothing answers.
async fn call(run: &Value, method: &str, route: &str) -> Option<Value> {
    let (port, key) = (u16::try_from(run.get("port")?.as_u64()?).ok()?, run.get("key")?.as_str()?);
    timeout(Duration::from_millis(1500), async {
        let mut s = TcpStream::connect(("127.0.0.1", port)).await.ok()?;
        s.write_all(format!("{method} {route} HTTP/1.0\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {key}\r\nContent-Length: 0\r\n\r\n").as_bytes()).await.ok()?;
        let mut all = Vec::new();
        s.read_to_end(&mut all).await.ok()?;
        let all = String::from_utf8_lossy(&all);
        let (head, body) = all.split_once("\r\n\r\n")?;
        head.split(' ').nth(1).filter(|c| *c == "200")?;
        serde_json::from_str(body).ok()
    }).await.ok()?
}

/// One question from the app: small, local, with the key. The connection is closed after it.
async fn serve(mut sock: TcpStream, helper: Rc<Helper>, key: Rc<str>, quit: tokio::sync::mpsc::UnboundedSender<()>) {
    let Ok(Some((code, body))) = timeout(Duration::from_secs(30), reply(&mut sock, &helper, &key, &quit)).await else { return };
    let words = match code { 200 => "OK", 401 => "Unauthorized", 404 => "Not Found", 413 => "Payload Too Large", _ => "Bad Request" };
    let body = if code == 401 { String::new() } else { body.to_string() };
    let head = format!("HTTP/1.1 {code} {words}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
    let _ = timeout(Duration::from_secs(5), async {
        sock.write_all((head + &body).as_bytes()).await?;
        sock.shutdown().await?;
        let mut rest = [0u8; 4096];
        while sock.read(&mut rest).await? > 0 {} // what was still being sent is taken, or the answer would be lost with the connection
        std::io::Result::Ok(())
    }).await;
}

fn same(a: &[u8], b: &[u8]) -> bool { a.len() == b.len() && a.iter().zip(b).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0 }

async fn reply(sock: &mut TcpStream, helper: &Rc<Helper>, key: &str, quit: &tokio::sync::mpsc::UnboundedSender<()>) -> Option<(u16, Value)> {
    let mut data = Vec::new();
    let mut part = [0u8; 4096];
    let end = loop {
        if let Some(at) = data.windows(4).position(|w| w == b"\r\n\r\n") { break at; }
        let n = sock.read(&mut part).await.ok()?;
        if n == 0 || data.len() > 32 * 1024 { return None; }
        data.extend_from_slice(&part[..n]);
    };
    let head = String::from_utf8_lossy(&data[..end]).into_owned();
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split(' ');
    let (method, target) = (first.next()?, first.next()?);
    let header = |name: &str| head.split("\r\n").skip(1).filter_map(|l| l.split_once(':')).find(|(k, _)| k.trim().eq_ignore_ascii_case(name)).map(|(_, v)| v.trim().to_string());
    if !same(header("authorization").unwrap_or_default().as_bytes(), format!("Bearer {key}").as_bytes()) { return Some((401, Value::Null)); }
    let problem = |code: u16, why: &str| Some((code, json!({ "error": why })));
    let length: usize = header("content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
    if length > MAX_BODY { return problem(413, "Too large."); }
    let mut body = data.split_off(end + 4);
    while body.len() < length {
        let n = sock.read(&mut part).await.ok()?;
        if n == 0 { return None; }
        body.extend_from_slice(&part[..n]);
    }
    let body: Value = if body.is_empty() { json!({}) } else { match serde_json::from_slice(&body) { Ok(b) => b, Err(_) => return problem(400, "That was not JSON.") } };
    let result = match (method, target.split('?').next().unwrap_or("")) {
        ("GET", "/status") => Ok(helper.info()),
        ("POST", "/servers") => helper.add_server(&body),
        ("DELETE", "/servers") => helper.remove_server(&body),
        ("POST", "/refresh") => Ok(helper.refresh().await),
        ("POST", "/stop") => { let _ = quit.send(()); Ok(json!({ "stopping": true })) }
        _ => return problem(404, "Unknown."),
    };
    Some(match result { Ok(v) => (200, v), Err(e) => (400, json!({ "error": e })) })
}
