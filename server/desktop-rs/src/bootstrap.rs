//! First-run (and after-update) setup of what the server runs on, inside the person's own folder (the Rust side of
//! server/desktop/bootstrap.js; the same folders and the same stamp, so the Electron and the Rust manager share one setup):
//!   - portable `uv` installs Python 3.11 and the locked Python packages; portable Node installs the video renderer
//!   - ffmpeg / ffprobe come with the installer (resources/bin)
//! Nothing is installed system-wide and no administrator rights are needed. Every step is skipped when already done.
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const WIN: bool = cfg!(windows);
pub const NODE_VERSION: &str = "22.22.1";

fn arch() -> &'static str { if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" } }

fn uv_asset() -> String {
    if WIN { "uv-x86_64-pc-windows-msvc.zip".into() }
    else if cfg!(target_os = "macos") { format!("uv-{}-apple-darwin.tar.gz", if arch() == "arm64" { "aarch64" } else { "x86_64" }) }
    else { format!("uv-{}-unknown-linux-gnu.tar.gz", if arch() == "arm64" { "aarch64" } else { "x86_64" }) }
}

fn node_platform() -> String {
    if WIN { "win-x64".into() } else if cfg!(target_os = "macos") { format!("darwin-{}", arch()) } else { format!("linux-{}", arch()) }
}

fn node_asset() -> String {
    let ext = if WIN { "zip" } else if cfg!(target_os = "macos") { "tar.gz" } else { "tar.xz" };
    format!("node-v{NODE_VERSION}-{}.{ext}", node_platform())
}

/// Every path the server needs, under `home` (the per-app folder).
#[derive(Clone)]
pub struct Layout {
    pub src: PathBuf,
    pub version: String,
    pub runtime: PathBuf,
    pub tools: PathBuf,
    pub venv: PathBuf,
    pub data: PathBuf,
    pub python: PathBuf,
    pub uv: PathBuf,
    pub node_dir: PathBuf,
    pub bin_dir: PathBuf,
    pub stamp: PathBuf,
    /// ffmpeg / ffprobe shipped with the installer, copied into bin_dir on setup
    pub bundled_bin: Option<PathBuf>,
}

pub fn layout(home: &Path, src: &Path, version: &str, bundled_bin: Option<PathBuf>) -> Layout {
    let runtime = home.join("runtime");
    let tools = home.join("tools");
    let venv = runtime.join(".venv");
    Layout {
        src: src.into(), version: version.into(),
        python: if WIN { venv.join("Scripts").join("python.exe") } else { venv.join("bin").join("python") },
        uv: tools.join("uv").join(if WIN { "uv.exe" } else { "uv" }),
        node_dir: tools.join("node"), bin_dir: tools.join("bin"), stamp: runtime.join(".installed.json"), data: home.join("data"),
        runtime, tools, venv, bundled_bin,
    }
}

/// A hash of the program's source (the same walk as bootstrap.js sourceHash): a new version, or changed files, means setup again.
pub fn source_hash(l: &Layout) -> String {
    let mut h = Sha256::new();
    fn walk(src: &Path, p: &Path, h: &mut Sha256) {
        let Ok(meta) = fs::metadata(p) else { return };
        if meta.is_file() {
            let rel = p.strip_prefix(src).unwrap_or(p);
            let rel: Vec<String> = rel.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
            h.update(rel.join(std::path::MAIN_SEPARATOR_STR).as_bytes());
            if let Ok(b) = fs::read(p) { h.update(&b); }
            return;
        }
        let mut names: Vec<String> = fs::read_dir(p).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        names.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));                        // JavaScript's default sort order
        for n in names {
            if !["__pycache__", "node_modules", ".venv", "user"].contains(&n.as_str()) { walk(src, &p.join(n), h); }
        }
    }
    for name in ["vt", "design", "assets", "renderer/runtime", "renderer/package-lock.json", "pyproject.toml", "uv.lock"] {
        walk(&l.src, &l.src.join(name), &mut h);
    }
    format!("{:x}", h.finalize())
}

pub fn is_ready(l: &Layout) -> bool {
    let Ok(s) = fs::read_to_string(&l.stamp) else { return false };
    let Ok(v) = serde_json::from_str::<Value>(&s) else { return false };
    v.get("version").and_then(Value::as_str) == Some(l.version.as_str()) && v.get("done") == Some(&json!(true))
        && l.python.exists() && v.get("source_hash").and_then(Value::as_str) == Some(source_hash(l).as_str())
}

pub fn node_bin_dir(l: &Layout) -> Option<PathBuf> {
    let dir = l.node_dir.join(format!("node-v{NODE_VERSION}-{}", node_platform()));
    find_first(&dir, if WIN { "node.exe" } else { "node" }).and_then(|f| f.parent().map(Path::to_path_buf))
}

fn find_first(dir: &Path, name: &str) -> Option<PathBuf> {
    for e in fs::read_dir(dir).ok()?.flatten() {
        let p = e.path();
        let ft = e.file_type().ok()?;
        if ft.is_file() && e.file_name() == name { return Some(p); }
        if ft.is_dir() { if let Some(f) = find_first(&p, name) { return Some(f); } }
    }
    None
}

/// The environment for the Python server process.
pub fn server_env(l: &Layout) -> Vec<(String, String)> {
    let mut path = vec![l.bin_dir.clone()];
    if let Some(nb) = node_bin_dir(l) { path.push(nb); }
    path.extend(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()));
    let path = std::env::join_paths(path).map(|p| p.to_string_lossy().into_owned()).unwrap_or_default();
    [("PATH", path.as_str()), ("VT_DATA", &l.data.to_string_lossy()), ("PYTHONIOENCODING", "utf-8"), ("HYPERFRAMES_NO_TELEMETRY", "1"),
     ("DO_NOT_TRACK", "1"), ("HF_HUB_DISABLE_XET", "1"), ("PYTHONUNBUFFERED", "1")]
        .iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
}

pub type Say<'a> = &'a (dyn Fn(Value) + Sync);

fn download(url: &str, dest: &Path, say: Say, from: f64, span: f64) -> Result<(), String> {
    let agent = ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(30)).redirects(6).user_agent("video-tool-desktop").build();
    let res = agent.get(url).call().map_err(|e| format!("download failed: {url}: {e}"))?;
    let total: u64 = res.header("content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
    fs::create_dir_all(dest.parent().unwrap()).map_err(|e| e.to_string())?;
    let part = dest.with_extension("part");
    let mut out = fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut r = res.into_reader();
    let (mut got, mut buf, mut last) = (0u64, vec![0u8; 1 << 16], 0.0f64);
    loop {
        let n = r.read(&mut buf).map_err(|e| format!("download failed: {url}: {e}"))?;
        if n == 0 { break; }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        got += n as u64;
        if total > 0 { let f = got as f64 / total as f64; if f - last > 0.01 { last = f; say(json!({"progress": from + f * span})); } }
    }
    drop(out);
    fs::rename(&part, dest).map_err(|e| e.to_string())
}

fn command(cmd: &Path) -> Command {
    let mut c = Command::new(cmd);
    #[cfg(windows)]
    c.creation_flags(CREATE_NO_WINDOW);
    c
}

/// Run a program, passing each output line on; the last lines go into the error when it fails.
fn sh(cmd: &Path, args: &[&str], cwd: &Path, env: &[(String, String)], say: Say) -> Result<(), String> {
    let mut child = command(cmd).args(args).current_dir(cwd).envs(env.iter().map(|(k, v)| (k, v)))
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()
        .map_err(|e| format!("{} could not start: {e}", cmd.display()))?;
    let tail = Arc::new(Mutex::new(String::new()));
    let readers: Vec<_> = [child.stdout.take().map(|p| Box::new(p) as Box<dyn Read + Send>), child.stderr.take().map(|p| Box::new(p) as Box<dyn Read + Send>)]
        .into_iter().flatten().map(|pipe| {
            let tail = Arc::clone(&tail);
            let lines: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(vec![]));
            let out = Arc::clone(&lines);
            (thread::spawn(move || {
                for line in BufReader::new(pipe).lines().map_while(Result::ok) {
                    if line.trim().is_empty() { continue; }
                    let mut t = tail.lock().unwrap();
                    t.push('\n'); t.push_str(&line);
                    if t.len() > 1500 { let mut s = t.len() - 1500; while !t.is_char_boundary(s) { s += 1; } t.drain(..s); }
                    out.lock().unwrap().push(line);
                }
            }), lines)
        }).collect();
    // pass lines on while the program runs
    loop {
        for (_, lines) in &readers { for l in lines.lock().unwrap().drain(..) { say(json!({"line": l})); } }
        if let Ok(Some(status)) = child.try_wait() {
            for (h, lines) in readers { let _ = h.join(); for l in lines.lock().unwrap().drain(..) { say(json!({"line": l})); } }
            if status.success() { return Ok(()); }
            let name = cmd.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            return Err(format!("{name} {} failed (exit {:?})\n{}", args.iter().take(3).cloned().collect::<Vec<_>>().join(" "), status.code(), tail.lock().unwrap()));
        }
        thread::sleep(Duration::from_millis(150));
    }
}

fn extract(archive: &Path, dest: &Path) -> Result<(), String> {
    fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    // bsdtar ships with Windows 10+ (by full path: Git's GNU tar can shadow it), macOS and Linux; it reads zip, tar.gz and tar.xz
    let tar = if WIN { PathBuf::from(std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into())).join("System32").join("tar.exe") } else { PathBuf::from("tar") };
    let ok = command(&tar).arg("-xf").arg(archive).arg("-C").arg(dest).status().map(|s| s.success()).unwrap_or(false);
    if ok { return Ok(()); }
    if WIN && archive.extension().is_some_and(|e| e.eq_ignore_ascii_case("zip")) {
        let ps = format!("Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force", archive.display(), dest.display());
        if command(Path::new("powershell.exe")).args(["-NoProfile", "-Command", &ps]).status().map(|s| s.success()).unwrap_or(false) { return Ok(()); }
    }
    Err(format!("could not unpack {}", archive.file_name().unwrap_or_default().to_string_lossy()))
}

/// The real interpreter folder, not uv's Windows minor-version junction (an interrupted install can leave that dangling).
fn installed_python(dir: &Path) -> Option<PathBuf> {
    let mut names: Vec<_> = fs::read_dir(dir).ok()?.flatten().filter(|e| e.file_type().map(|t| t.is_dir() && !t.is_symlink()).unwrap_or(false))
        .map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.starts_with("cpython-3.11.")).collect();
    names.sort_by_key(|n| std::cmp::Reverse(n.split(['.', '-']).nth(3).and_then(|p| p.parse::<u32>().ok()).unwrap_or(0)));
    names.into_iter().map(|n| dir.join(n).join(if WIN { "python.exe" } else { "bin/python3.11" }))
        .find(|p| command(p).args(["-c", "import sys; assert sys.version_info[:2] == (3,11)"]).status().map(|s| s.success()).unwrap_or(false))
}

fn copy_tree(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for e in fs::read_dir(src)?.flatten() {
        let n = e.file_name();
        let s = n.to_string_lossy();
        if s == "__pycache__" || s == "node_modules" || s == ".venv" || s.ends_with(".pyc") { continue; }
        let (from, to) = (e.path(), dst.join(&n));
        if e.file_type()?.is_dir() { copy_tree(&from, &to)?; } else { fs::copy(&from, &to)?; }
    }
    Ok(())
}

pub fn bootstrap(l: &Layout, say: Say, cpu_only: bool) -> Result<(), String> {
    let step = |s: &str, p: f64| say(json!({"step": s, "progress": p}));
    step("Setting up for the first time. This takes a few minutes.", 0.02);
    copy_tree(&l.src, &l.runtime).map_err(|e| format!("could not copy the program: {e}"))?;

    // ffmpeg / ffprobe (shipped with the installer)
    fs::create_dir_all(&l.bin_dir).map_err(|e| e.to_string())?;
    for name in ["ffmpeg", "ffprobe"] {
        let file = format!("{name}{}", if WIN { ".exe" } else { "" });
        let dst = l.bin_dir.join(&file);
        match l.bundled_bin.as_ref().map(|b| b.join(&file)).filter(|p| p.exists()) {
            Some(src) if !dst.exists() => { fs::copy(&src, &dst).map_err(|e| e.to_string())?; }
            Some(_) => {}
            None => say(json!({"line": format!("note: {name} not bundled; using the system one if present")})),
        }
    }

    // uv
    if !l.uv.exists() {
        step("Downloading tools (step 1 of 5)", 0.06);
        let tmp = l.tools.join("dl").join(uv_asset());
        download(&format!("https://github.com/astral-sh/uv/releases/latest/download/{}", uv_asset()), &tmp, say, 0.06, 0.04)?;
        let x = l.tools.join("uv-x");
        let _ = fs::remove_dir_all(&x);
        extract(&tmp, &x)?;
        let found = find_first(&x, if WIN { "uv.exe" } else { "uv" }).ok_or("uv was not found in the downloaded archive")?;
        fs::create_dir_all(l.uv.parent().unwrap()).map_err(|e| e.to_string())?;
        fs::copy(&found, &l.uv).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        { use std::os::unix::fs::PermissionsExt; let _ = fs::set_permissions(&l.uv, fs::Permissions::from_mode(0o755)); }
        let _ = fs::remove_dir_all(&x);
    }

    let py_dir = l.tools.join("python");
    let mut env: Vec<(String, String)> = vec![
        ("UV_CACHE_DIR".into(), l.tools.join("uv-cache").to_string_lossy().into_owned()),
        ("UV_PYTHON_INSTALL_DIR".into(), py_dir.to_string_lossy().into_owned()),
        ("HF_HUB_DISABLE_XET".into(), "1".into()), ("PYTHONIOENCODING".into(), "utf-8".into()),
    ];

    // Python 3.11 and the packages
    if !l.python.exists() {
        step("Installing tools (step 2 of 5)", 0.12);
        let mut interp = installed_python(&py_dir);
        if interp.is_none() {
            if let Err(e) = sh(&l.uv, &["python", "install", "3.11", "--no-bin", "--no-registry"], &l.runtime, &env, say) {
                if !(WIN && e.contains("Missing expected target directory for Python minor version link") && installed_python(&py_dir).is_some()) { return Err(e); }
                say(json!({"line": "Python is ready; using its verified executable directly."}));
            }
            interp = installed_python(&py_dir);
        }
        let interp = interp.ok_or("Python downloaded but could not start. Try setup again.")?;
        sh(&l.uv, &["venv", "--python", &interp.to_string_lossy(), "--no-managed-python", &l.venv.to_string_lossy()], &l.runtime, &env, say)?;
    }
    // one locked environment, with the graphics card's flavour of torch
    let mut flavour = "cpu".to_string();
    if !cpu_only {
        if let Ok(o) = command(&l.python).arg(l.runtime.join("vt").join("gpu_detect.py")).output() {
            let s = String::from_utf8_lossy(&o.stdout).trim().to_string();
            if o.status.success() && ["cu128", "cu124", "cu118", "cpu"].contains(&s.as_str()) { flavour = s; }
        }
    }
    step("Installing video and voice tools (step 3 of 5)", 0.3);
    env.push(("UV_PROJECT_ENVIRONMENT".into(), l.venv.to_string_lossy().into_owned()));
    sh(&l.uv, &["sync", "--frozen", "--no-dev", "--extra", &flavour, "--python", &l.python.to_string_lossy()], &l.runtime, &env, say)?;

    // Node and the video renderer
    if node_bin_dir(l).is_none() {
        step("Downloading the video renderer (step 4 of 5)", 0.62);
        let tmp = l.tools.join("dl").join(node_asset());
        download(&format!("https://nodejs.org/dist/v{NODE_VERSION}/{}", node_asset()), &tmp, say, 0.62, 0.06)?;
        let _ = fs::remove_dir_all(&l.node_dir);
        extract(&tmp, &l.node_dir)?;
    }
    let nb = node_bin_dir(l).ok_or("Node.js could not be unpacked")?;
    let path = std::env::join_paths(std::iter::once(nb.clone()).chain(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())))
        .map(|p| p.to_string_lossy().into_owned()).unwrap_or_default();
    let nenv: Vec<(String, String)> = vec![("PATH".into(), path), ("HYPERFRAMES_NO_TELEMETRY".into(), "1".into()), ("DO_NOT_TRACK".into(), "1".into())];
    let rdir = l.runtime.join("renderer");
    let node = nb.join(if WIN { "node.exe" } else { "node" });
    if !rdir.join("node_modules").join("hyperframes").exists() {
        step("Installing the video renderer (step 5 of 5)", 0.7);
        // npm through node itself: no .cmd shim, no shell, the same on every platform
        let cli = [nb.join("node_modules/npm/bin/npm-cli.js"), nb.join("../lib/node_modules/npm/bin/npm-cli.js")].into_iter().find(|f| f.exists())
            .ok_or("npm was not found in the downloaded Node.js")?;
        sh(&node, &[&cli.to_string_lossy(), "ci", "--no-audit", "--no-fund"], &rdir, &nenv, say)?;
    }
    if !l.runtime.join("design/fonts/fonts.css").exists() { sh(&node, &["scripts/build-fonts.mjs"], &rdir, &nenv, say)?; }
    if !l.runtime.join("design/icons/lucide.json").exists() { sh(&node, &["scripts/build-icons.mjs"], &rdir, &nenv, say)?; }

    let stamp = json!({"version": l.version, "source_hash": source_hash(l), "done": true, "at": crate::server::iso_now()});
    fs::write(&l.stamp, stamp.to_string()).map_err(|e| e.to_string())?;
    step("Ready", 1.0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("uvt-rs-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn the_source_hash_changes_with_a_file_and_skips_caches() {
        let src = tmp("hash");
        fs::create_dir_all(src.join("vt/__pycache__")).unwrap();
        fs::write(src.join("vt/a.py"), "x = 1").unwrap();
        fs::write(src.join("pyproject.toml"), "[project]").unwrap();
        let l = layout(&src.join("home"), &src, "1.0.0", None);
        let h1 = source_hash(&l);
        fs::write(src.join("vt/__pycache__/a.pyc"), "junk").unwrap();
        assert_eq!(source_hash(&l), h1, "a cache file does not count");
        fs::write(src.join("vt/a.py"), "x = 2").unwrap();
        assert_ne!(source_hash(&l), h1, "a changed file does");
    }

    #[test]
    fn setup_counts_as_done_only_for_this_version_and_source() {
        let src = tmp("ready");
        fs::create_dir_all(src.join("vt")).unwrap();
        fs::write(src.join("vt/a.py"), "x = 1").unwrap();
        let home = src.join("home");
        let l = layout(&home, &src, "1.0.0", None);
        assert!(!is_ready(&l));
        fs::create_dir_all(l.python.parent().unwrap()).unwrap();
        fs::write(&l.python, "").unwrap();
        fs::write(&l.stamp, json!({"version": "1.0.0", "source_hash": source_hash(&l), "done": true}).to_string()).unwrap();
        assert!(is_ready(&l));
        assert!(!is_ready(&layout(&home, &src, "1.0.1", None)), "a new version sets up again");
        fs::write(src.join("vt/a.py"), "x = 2").unwrap();
        assert!(!is_ready(&l), "changed source sets up again");
    }

    /// The same hash as bootstrap.js for the real program folder (`UVT_JS_HASH` from node): the two managers share one setup.
    #[test]
    fn the_hash_matches_the_electron_managers() {
        let Ok(js) = std::env::var("UVT_JS_HASH") else { return };
        let src = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
        assert_eq!(source_hash(&layout(Path::new("."), &src, "x", None)), js);
    }

    #[test]
    fn the_program_is_copied_without_caches() {
        let src = tmp("copy");
        fs::create_dir_all(src.join("vt/__pycache__")).unwrap();
        fs::create_dir_all(src.join("renderer/node_modules/x")).unwrap();
        fs::write(src.join("vt/a.py"), "x").unwrap();
        fs::write(src.join("vt/b.pyc"), "x").unwrap();
        let dst = src.join("out");
        copy_tree(&src.join("vt"), &dst.join("vt")).unwrap();
        copy_tree(&src.join("renderer"), &dst.join("renderer")).unwrap();
        assert!(dst.join("vt/a.py").exists());
        assert!(!dst.join("vt/b.pyc").exists() && !dst.join("vt/__pycache__").exists() && !dst.join("renderer/node_modules").exists());
    }
}
