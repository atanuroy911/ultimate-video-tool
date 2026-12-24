//! Claude and Codex on this computer: are they installed and signed in (the twins of status() in client/desktop/director-runner.js and codex-runner.js),
//! and one task done by them. The task itself is started by client/desktop/helper-task.js, which owns how these programs may be called: it is there only
//! while a task runs, and it is told to stop through its input, so it can end the program it started.
use crate::helper::Job;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;

pub const KINDS: [&str; 2] = ["claude", "codex"];
// Claude Code with a key in the environment would bill it per use instead of using the person's own login
const NOT_FOR_CLAUDE: [&str; 4] = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX"];

#[derive(Clone, Default)]
pub struct State {
    pub found: bool,
    pub logged_in: bool,
    pub version: String,
    pub reason: String,
}

struct Program {
    file: PathBuf,
    first: Option<PathBuf>, // the script, for a Claude Code installed with npm
}

fn quiet(c: &mut Command) -> &mut Command {
    #[cfg(windows)]
    c.creation_flags(0x0800_0000); // no console window
    c.kill_on_drop(true)
}

/// Where the program is (client/desktop/assistant-command.js, the same order).
fn find(name: &str, runner: &Path) -> Option<Program> {
    let plain = |file: PathBuf| Some(Program { file, first: None });
    if !cfg!(windows) {
        return plain(name.into());
    }
    let folders: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).filter(|d| d.is_absolute()).collect()).unwrap_or_default();
    let user = std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_default();
    let exe = format!("{name}.exe");
    if let Some(f) = folders.iter().map(|d| d.join(&exe)).chain([user.join(".local").join("bin").join(&exe)]).find(|f| f.is_file()) {
        return plain(f);
    }
    for modules in folders.iter().filter(|d| d.join(format!("{name}.cmd")).is_file()).map(|d| d.join("node_modules")) {
        if name == "claude" {
            let js = modules.join("@anthropic-ai").join("claude-code").join("cli.js");
            if js.is_file() {
                return Some(Program { file: runner.into(), first: Some(js) });
            }
        } else {
            let arch = if cfg!(target_arch = "aarch64") { "aarch64" } else { "x86_64" };
            for package in ["codex", "codex-win32-x64", "codex-win32-arm64"] {
                let f = modules.join("@openai").join(package).join("vendor").join(format!("{arch}-pc-windows-msvc")).join("codex").join("codex.exe");
                if f.is_file() {
                    return plain(f);
                }
            }
        }
    }
    if name == "codex" {
        // the one that comes with the ChatGPT app: a folder per version, the newest is in use
        let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|| user.join("AppData").join("Local"));
        let all = std::fs::read_dir(local.join("OpenAI").join("Codex").join("bin")).ok()?;
        return all.flatten().map(|d| d.path().join("codex.exe")).filter_map(|f| Some((std::fs::metadata(&f).ok()?.modified().ok()?, f))).max().and_then(|(_, f)| plain(f));
    }
    None
}

async fn answer(program: &Program, args: &[&str], claude: bool) -> Option<(bool, String, String)> {
    let mut c = Command::new(&program.file);
    if let Some(js) = &program.first {
        c.arg(js).env("ELECTRON_RUN_AS_NODE", "1");
    }
    c.args(args).stdin(Stdio::null());
    if claude {
        NOT_FOR_CLAUDE.iter().for_each(|k| { c.env_remove(k); });
    }
    let out = tokio::time::timeout(Duration::from_secs(10), quiet(&mut c).output()).await.ok()?.ok()?;
    Some((out.status.success(), String::from_utf8_lossy(&out.stdout).into_owned(), String::from_utf8_lossy(&out.stderr).into_owned()))
}

pub async fn status(kind: &str, runner: &Path) -> State {
    let claude = kind == "claude";
    let missing = |why: &str| State { reason: why.into(), ..State::default() };
    let Some(program) = find(kind, runner) else {
        return missing(if claude { "Claude Code was not found. Install it and sign in on this PC." } else { "Codex was not found. Install it and sign in on this PC." });
    };
    let Some((true, out, err)) = answer(&program, &["--version"], claude).await else {
        return missing(if claude { "Claude Code is not installed on this computer." } else { "Codex CLI is not installed on this computer." });
    };
    let version = if out.trim().is_empty() && claude { err } else { out }.trim().chars().take(80).collect();
    let login = answer(&program, if claude { &["auth", "status"] } else { &["login", "status"] }, claude).await;
    let logged_in = match (&login, claude) {
        (None, _) => false,
        (Some((ok, _, _)), false) => *ok,
        (Some((ok, out, err)), true) => said_logged_in(*ok, out, err),
    };
    let reason = match (logged_in, claude) {
        (true, _) => "",
        (false, true) => "Open Claude Code once and log in.",
        (false, false) => "Open Codex and sign in on this computer.",
    };
    State { found: true, logged_in, version, reason: reason.into() }
}

fn said_logged_in(ok: bool, out: &str, err: &str) -> bool {
    if let Ok(v) = serde_json::from_str::<Value>(if out.trim().is_empty() { "{}" } else { out }) {
        return v.get("loggedIn").or(v.get("logged_in")).is_some_and(|x| x.as_bool().unwrap_or(false));
    }
    let text = format!("{out}\n{err}").to_lowercase();
    ok && ["logged in", "loggedin", "logged_in", "logged-in", "authenticated"].iter().any(|w| text.contains(w))
}

/// One task. `say` hears {"log": ...} (for the server) and {"note": ...} (for the log) while it runs; the answer is what the runner gives back.
pub async fn perform(job: &Job, task: Value, runner: &Path, script: &Path, say: impl Fn(&Value)) -> Value {
    let failed = |why: String| json!({ "ok": false, "error": why, "error_kind": "other" });
    let mut c = Command::new(runner);
    c.arg(script).env("ELECTRON_RUN_AS_NODE", "1").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    let mut child = match quiet(&mut c).spawn() {
        Ok(c) => c,
        Err(e) => return failed(format!("The task could not be started ({e}).")),
    };
    let (mut to, from) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
    let first = json!({ "type": job.kind_of_task, "assistant": job.assistant, "task": task }).to_string() + "\n";
    drop(task);
    let mut result = None;
    let talk = async {
        if to.write_all(first.as_bytes()).await.is_err() {
            return;
        }
        drop(first);
        let mut lines = BufReader::new(from).lines();
        loop {
            tokio::select! {
                line = lines.next_line() => match line {
                    Ok(Some(l)) => if let Ok(mut m) = serde_json::from_str::<Value>(&l) {
                        match m.get_mut("result") { Some(r) => { result = Some(r.take()); return; } None => say(&m) }
                    },
                    _ => return,
                },
                _ = job.stopped() => {
                    let _ = to.write_all(b"cancel\n").await;                       // it ends the program it started, then itself
                    let _ = tokio::time::timeout(Duration::from_secs(5), async { while let Ok(Some(_)) = lines.next_line().await {} }).await;
                    return;
                }
            }
        }
    };
    talk.await;
    drop(to);
    if tokio::time::timeout(Duration::from_secs(5), child.wait()).await.is_err() {
        let _ = child.kill().await;
    }
    result.unwrap_or_else(|| failed("The task ended without an answer.".into()))
}

#[cfg(test)]
mod tests {
    use super::said_logged_in;

    #[test]
    fn what_claude_says_about_the_login() {
        assert!(said_logged_in(true, "{\"loggedIn\": true}", ""));
        assert!(!said_logged_in(true, "{\"loggedIn\": false, \"note\": \"logged in\"}", ""));
        assert!(!said_logged_in(true, "", ""));
        assert!(said_logged_in(true, "Logged in as someone", ""));
        assert!(!said_logged_in(false, "logged in", ""));
    }
}
