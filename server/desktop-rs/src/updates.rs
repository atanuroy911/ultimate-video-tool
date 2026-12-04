//! Updates from the GitHub releases (PLAN-RUST R2.3; the Electron edition's server/desktop/updates.js does the same with
//! electron-updater). Each release carries `server-rs-<platform>.json`: {"version", "file", "sha512"}. A newer version's installer is
//! downloaded in the background, checked against that SHA-512, and installed when the person says "Restart to update" (or at the next
//! quit). The same trust as the Electron edition: the release's own checksum, over HTTPS from GitHub.
//! Off when run from source (no installer to update) or with VT_NO_UPDATES=1.
use std::fs;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};
use sha2::{Digest, Sha512};

pub const HOURS: u64 = 6;
const RELEASES: &str = "https://github.com/atanuroy911/ultimate-video-tool/releases/latest/download";

fn platform() -> &'static str { if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "macos" } else { "linux" } }

/// 0.6.10 > 0.6.9; a pre-release (0.7.0-beta) is never offered.
pub fn newer(next: &str, current: &str) -> bool {
    let parse = |v: &str| -> Option<Vec<u64>> { if v.contains('-') { return None; } v.trim_start_matches('v').split('.').map(|p| p.parse().ok()).collect() };
    match (parse(next), parse(current)) { (Some(a), Some(b)) => a > b, _ => false }
}

pub struct Updates {
    current: String,
    dir: PathBuf,
    enabled: bool,
    state: Mutex<Value>,
    ready: Mutex<Option<PathBuf>>,
}

impl Updates {
    pub fn new(current: &str, dir: PathBuf, enabled: bool) -> Arc<Self> {
        let state = if enabled { json!({"status": "idle", "version": current, "next": null, "percent": 0, "message": ""}) }
            else { json!({"status": "off", "version": current, "message": "Run from source: no update checks."}) };
        Arc::new(Self { current: current.into(), dir, enabled, state: Mutex::new(state), ready: Mutex::new(None) })
    }

    pub fn state(&self) -> Value { self.state.lock().unwrap().clone() }

    fn set(&self, patch: Value) {
        let mut s = self.state.lock().unwrap();
        if let (Some(s), Some(p)) = (s.as_object_mut(), patch.as_object()) { for (k, v) in p { s.insert(k.clone(), v.clone()); } }
    }

    /// Look for a newer version and download it. Blocking: call it from a thread.
    pub fn check(&self) -> Value {
        if !self.enabled { return self.state(); }
        let st = self.state().get("status").and_then(Value::as_str).unwrap_or("").to_string();
        if st == "downloading" || st == "ready" || st == "checking" { return self.state(); }
        self.set(json!({"status": "checking", "message": ""}));
        match self.fetch() {
            Ok(Some(next)) => self.set(json!({"status": "ready", "next": next, "percent": 100})),
            Ok(None) => self.set(json!({"status": "current", "next": null})),
            Err(e) => self.set(json!({"status": "error", "message": format!("The update check did not work: {e}")})),
        }
        self.state()
    }

    fn fetch(&self) -> Result<Option<String>, String> {
        let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(60)).redirects(6).user_agent("video-tool-desktop").build();
        let manifest = match agent.get(&format!("{RELEASES}/server-rs-{}.json", platform())).call() {
            Ok(r) => r.into_json::<Value>().map_err(|e| e.to_string())?,
            Err(ureq::Error::Status(404, _)) => return Ok(None),                  // a release without the Rust edition: nothing to update to
            Err(e) => return Err(e.to_string().chars().take(200).collect()),
        };
        let (Some(version), Some(file), Some(sha)) = (manifest["version"].as_str(), manifest["file"].as_str(), manifest["sha512"].as_str()) else {
            return Err("the release's update file is incomplete".into());
        };
        if !newer(version, &self.current) { return Ok(None); }
        if file.contains('/') || file.contains('\\') || file.contains("..") { return Err("the release's update file names a strange file".into()); }
        self.set(json!({"status": "downloading", "next": version, "percent": 0}));
        let res = agent.get(&format!("{RELEASES}/{file}")).call().map_err(|e| e.to_string().chars().take(200).collect::<String>())?;
        let total: u64 = res.header("content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
        fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        let dest = self.dir.join(file);
        let part = self.dir.join(format!("{file}.part"));
        let mut out = fs::File::create(&part).map_err(|e| e.to_string())?;
        let (mut r, mut h, mut got, mut buf) = (res.into_reader(), Sha512::new(), 0u64, vec![0u8; 1 << 16]);
        loop {
            let n = r.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 { break; }
            out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            h.update(&buf[..n]);
            got += n as u64;
            if total > 0 { self.set(json!({"percent": got * 100 / total})); }
        }
        drop(out);
        if !format!("{:x}", h.finalize()).eq_ignore_ascii_case(sha) {
            let _ = fs::remove_file(&part);
            return Err("the downloaded installer did not match the release's checksum; it was deleted".into());
        }
        fs::rename(&part, &dest).map_err(|e| e.to_string())?;
        *self.ready.lock().unwrap() = Some(dest);
        Ok(Some(version.into()))
    }

    /// Start the downloaded installer; the caller then stops the server and quits. Windows: Tauri's NSIS installer with /S (quiet)
    /// /UPDATE (keep the shortcuts as they are) /R (start the app again when done). Elsewhere: the person installs the downloaded
    /// package (a .deb needs their password), so it is only opened.
    pub fn install(&self) -> Result<(), String> {
        let path = self.ready.lock().unwrap().clone().ok_or("No update is ready yet.")?;
        #[cfg(windows)]
        {
            std::process::Command::new(&path).args(["/S", "/UPDATE", "/R"]).spawn().map_err(|e| e.to_string())?;
        }
        #[cfg(not(windows))]
        {
            std::process::Command::new("xdg-open").arg(&path).spawn().map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_newer_stable_version_is_offered() {
        assert!(newer("0.6.10", "0.6.9"));
        assert!(newer("1.0.0", "0.9.9"));
        assert!(!newer("0.6.2", "0.6.2"));
        assert!(!newer("0.6.1", "0.6.2"), "never an older one");
        assert!(!newer("0.7.0-beta.1", "0.6.2"), "never a pre-release");
        assert!(!newer("junk", "0.6.2"));
    }

    #[test]
    fn from_source_there_are_no_checks() {
        let u = Updates::new("0.6.0", std::env::temp_dir(), false);
        assert_eq!(u.check()["status"], "off");
        assert!(u.install().is_err());
    }
}
