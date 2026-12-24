//! The helper's own files: who else runs, the saved servers, the log. All of them are for this user alone.
use serde_json::{json, Value};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub fn home() -> PathBuf {
    let var = |n: &str| std::env::var_os(n).filter(|v| !v.is_empty()).map(PathBuf::from);
    if let Some(at) = var("VT_HELPER_HOME") {
        return at;
    }
    let user = var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap_or_default();
    if cfg!(windows) {
        var("APPDATA").unwrap_or_else(|| user.join("AppData").join("Roaming")).join("Video Tool")
    } else if cfg!(target_os = "macos") {
        user.join("Library").join("Application Support").join("Video Tool")
    } else {
        var("XDG_CONFIG_HOME").unwrap_or_else(|| user.join(".config")).join("Video Tool")
    }
}

pub fn read_json(file: &Path) -> Option<Value> {
    serde_json::from_str(&fs::read_to_string(file).ok()?).ok()
}

fn options(new: bool) -> fs::OpenOptions {
    let mut o = fs::OpenOptions::new();
    o.write(true);
    if new { o.create_new(true) } else { o.create(true).truncate(true) };
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    o
}

/// Written beside it and moved into place: a reader never sees half a file.
pub fn write_private(file: &Path, data: &Value) -> std::io::Result<()> {
    let part = file.with_extension(format!("{}.tmp", std::process::id()));
    options(false).open(&part)?.write_all(serde_json::to_string_pretty(data)?.as_bytes())?;
    fs::rename(&part, file)
}

/// Fails with AlreadyExists when somebody else was first.
pub fn claim(file: &Path, data: &Value) -> std::io::Result<()> {
    options(true).open(file)?.write_all(data.to_string().as_bytes())
}

pub fn random_hex(bytes: usize) -> String {
    let mut b = vec![0u8; bytes];
    getrandom::fill(&mut b).expect("the system gives random numbers");
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// The name this computer gives itself to every server (client/desktop/device.js, the same file): random, made once.
pub fn device_id(home: &Path) -> String {
    let file = home.join("device.json");
    let read = || {
        let id = read_json(&file)?.get("id")?.as_str()?.to_string();
        ((4..=40).contains(&id.len()) && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')).then_some(id)
    };
    read().unwrap_or_else(|| {
        let made = random_hex(4);
        let _ = fs::create_dir_all(home);
        let _ = claim(&file, &json!({ "id": made }));
        read().unwrap_or(made) // the app may have written it at the same moment: the first one is the name
    })
}

/// 2026-12-25T10:20:30.123Z
pub fn iso(at: SystemTime) -> String {
    let d = at.duration_since(UNIX_EPOCH).unwrap_or_default();
    let (secs, ms) = (d.as_secs(), d.subsec_millis());
    let (days, s) = ((secs / 86400) as i64, secs % 86400);
    let z = days + 719468; // days to a date (Howard Hinnant's civil_from_days)
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (day, month) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{ms:03}Z", s / 3600, s / 60 % 60, s % 60)
}

pub struct Log {
    pub file: PathBuf,
    pub limit: u64,
}
impl Log {
    /// A log must never stop the helper: what cannot be written is left out.
    pub fn line(&self, message: &str) {
        if fs::metadata(&self.file).is_ok_and(|m| m.len() > self.limit) {
            let _ = fs::rename(&self.file, self.file.with_extension("log.1"));
        }
        if let Ok(mut f) = fs::OpenOptions::new().append(true).create(true).open(&self.file) {
            let _ = f.write_all(format!("[{}] {message}\n", iso(SystemTime::now())).as_bytes());
        }
    }
}

/// How much memory this process holds, in MB.
pub fn memory_mb() -> f64 {
    #[cfg(windows)]
    let bytes = unsafe {
        use windows_sys::Win32::System::{ProcessStatus::*, Threading::GetCurrentProcess};
        let mut m: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
        GetProcessMemoryInfo(GetCurrentProcess(), &mut m, std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32);
        m.WorkingSetSize as u64
    };
    #[cfg(not(windows))]
    let bytes = fs::read_to_string("/proc/self/statm").ok().and_then(|s| s.split(' ').nth(1)?.parse::<u64>().ok()).unwrap_or(0) * 4096;
    (bytes as f64 / 104857.6).round() / 10.0
}

pub fn hostname() -> String {
    let named = |n: &str| std::env::var(n).ok().filter(|v| !v.trim().is_empty());
    named("VT_HELPER_NAME")
        .or_else(|| named("COMPUTERNAME"))
        .or_else(|| fs::read_to_string("/etc/hostname").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
        .or_else(|| named("HOSTNAME"))
        .unwrap_or_else(|| "This computer".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn times_are_written_as_javascript_writes_them() {
        assert_eq!(iso(UNIX_EPOCH + Duration::from_millis(1_798_194_507_161)), "2026-12-25T10:28:27.161Z");
        assert_eq!(iso(UNIX_EPOCH + Duration::from_secs(951_782_400)), "2000-02-29T00:00:00.000Z");
        assert_eq!(iso(UNIX_EPOCH), "1970-01-01T00:00:00.000Z");
    }
}
