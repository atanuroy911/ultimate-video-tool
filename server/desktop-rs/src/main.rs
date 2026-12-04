//! Ultimate Video Tool Server, in Rust (docs/plans/PLAN-RUST.MD R2): a tray icon and one small window that start, watch and stop
//! the Python processing server. The window shows the same page as the Electron manager (server/desktop/server-manager.html).
//! Closing the window drops its web view entirely; only the tray stays (a few MB), unlike Electron, which keeps its browser running.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bootstrap;
mod server;
mod updates;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;

use serde_json::{json, Value};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use server::{inspect, request, Launch, Server};

const RUN: &str = "Ultimate Video Tool Server";

struct App {
    server: Arc<Server>,
    updates: Arc<updates::Updates>,
    port: (u16, bool),
    operation: Mutex<String>,
    error: Mutex<String>,
    progress: Mutex<Value>,
}

/// What runs the server. While developing (`VT_USE_REPO=1`): the repository's own Python. Installed: the program bundled with the
/// installer (resources/app-src), set up on first start and after an update in the person's own folder (bootstrap.rs).
fn launch(handle: &AppHandle, home: &std::path::Path) -> Result<Launch, String> {
    if std::env::var("VT_USE_REPO").as_deref() == Ok("1") {
        let source = std::env::var("VT_SOURCE").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(".."));
        let python = std::env::var("VT_PYTHON").map(PathBuf::from)
            .unwrap_or_else(|_| source.join(".venv").join(if cfg!(windows) { "Scripts/python.exe" } else { "bin/python" }));
        let mut env = vec![("PYTHONIOENCODING".into(), "utf-8".into()), ("PYTHONUNBUFFERED".into(), "1".into())];
        if std::env::var("VT_DATA").is_err() { env.push(("VT_DATA".into(), home.join("data").to_string_lossy().into_owned())); }
        return Ok(Launch { python, cwd: source, env });
    }
    let res = handle.path().resource_dir().map_err(|e| e.to_string())?;
    let version = handle.package_info().version.to_string();
    // VT_APP_SRC: a program folder to set up from, for testing the first-run setup without an installer
    let src = std::env::var("VT_APP_SRC").map(PathBuf::from).unwrap_or_else(|_| res.join("app-src"));
    let l = bootstrap::layout(home, &src, &version, Some(res.join("bin")));
    if !bootstrap::is_ready(&l) {
        let h = handle.clone();
        let server = Arc::clone(&handle.state::<Arc<App>>().server);
        let say = move |v: Value| {
            if let Some(line) = v.get("line").and_then(Value::as_str) { server.log(line); return; }
            progress(&h, v);
        };
        bootstrap::bootstrap(&l, &say, std::env::var("VT_CPU_ONLY").as_deref() == Ok("1"))?;
    }
    Ok(Launch { python: l.python.clone(), cwd: l.runtime.clone(), env: bootstrap::server_env(&l) })
}

// ---- start when the person signs in (the same Run entry name as the Electron manager, so one replaces the other)

fn exe() -> String { std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default() }

#[cfg(windows)]
fn autostart(on: Option<bool>) -> bool {
    use winreg::enums::HKEY_CURRENT_USER;
    let Ok((key, _)) = winreg::RegKey::predef(HKEY_CURRENT_USER).create_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Run") else { return false };
    match on {
        Some(true) => { let _ = key.set_value(RUN, &format!("\"{}\" --background", exe())); }
        Some(false) => { let _ = key.delete_value(RUN); }
        None => {}
    }
    key.get_value::<String, _>(RUN).map(|v| v.to_lowercase().contains(&exe().to_lowercase())).unwrap_or(false)
}

#[cfg(not(windows))]
fn autostart(on: Option<bool>) -> bool {
    let dir = std::env::var("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".config")).join("autostart");
    let file = dir.join("ultimate-video-tool-server.desktop");
    match on {
        Some(true) => {
            let _ = std::fs::create_dir_all(&dir);
            let _ = std::fs::write(&file, format!("[Desktop Entry]\nType=Application\nName={RUN}\nExec=\"{}\" --background\nTerminal=false\n", exe()));
        }
        Some(false) => { let _ = std::fs::remove_file(&file); }
        None => {}
    }
    file.exists()
}

// ---- the page's two calls

fn state_of(app: &App) -> Value {
    let mut s = inspect(app.server.origin().as_deref());
    let o = s.as_object_mut().unwrap();
    o.insert("computer".into(), json!(hostname()));
    o.insert("operation".into(), json!(*app.operation.lock().unwrap()));
    o.insert("error".into(), json!(*app.error.lock().unwrap()));
    o.insert("progress".into(), app.progress.lock().unwrap().clone());
    o.insert("autostart".into(), json!(autostart(None)));
    o.insert("tray".into(), json!(true));
    o.insert("update".into(), app.updates.state());
    let gpu_marker = app.server.home.join("gpu-question-shown");
    let ask = o.get("gpu").and_then(|g| Some(g.get("needs_choice")?.as_bool()? && g.get("cards")?.as_u64()? >= 2)).unwrap_or(false) && !gpu_marker.exists();
    o.insert("askGpu".into(), json!(ask));
    s
}

fn hostname() -> String {
    std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_else(|_| "This computer".into())
}

#[tauri::command]
async fn state(app: State<'_, Arc<App>>) -> Result<Value, String> {
    let app = Arc::clone(&app);
    tauri::async_runtime::spawn_blocking(move || state_of(&app)).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn act(handle: AppHandle, app: State<'_, Arc<App>>, action: String) -> Result<Value, String> {
    let app = Arc::clone(&app);
    tauri::async_runtime::spawn_blocking(move || run_action(&handle, &app, &action)).await.map_err(|e| e.to_string())?
}

fn running_url(app: &App) -> Result<String, String> {
    let url = app.server.origin().ok_or("Start the server first.")?;
    if inspect(Some(&url)).get("running").and_then(Value::as_bool) != Some(true) { return Err("Start the server first.".into()); }
    Ok(url)
}

fn copy(text: &str) -> Result<(), String> {
    arboard::Clipboard::new().and_then(|mut c| c.set_text(text.to_string())).map_err(|e| format!("Could not copy: {e}"))
}

fn run_action(handle: &AppHandle, app: &Arc<App>, action: &str) -> Result<Value, String> {
    match action {
        "copy-address" => {
            let s = state_of(app);
            if s.get("running").and_then(Value::as_bool) != Some(true) { return Err("Start the server first.".into()); }
            let lan: Vec<String> = s.get("addresses").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str)
                .filter(|a| !["//127.", "//localhost", "//[::1]"].iter().any(|l| a.contains(l))).map(String::from).collect();
            let first = lan.first().ok_or("Other computers can't reach it yet. Check that this computer is on your network.")?;
            copy(first)?;
            Ok(json!({"ok": true, "copied": first}))
        }
        "trust-on" | "trust-off" => {
            let url = running_url(app)?;
            request(&url, "/api/server/trust-network", "POST", Some(json!({"on": action == "trust-on"})))?;
            Ok(json!({"ok": true}))
        }
        "copy-key" => {
            let url = running_url(app)?;
            let k = request(&url, "/api/server/key", "GET", None)?;
            let key = k.get("key").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or("This server did not give its key.")?;
            copy(key)?;
            Ok(json!({"ok": true}))
        }
        "engine-settings" | "gpu-settings" => {
            let url = running_url(app)?;
            if action == "gpu-settings" { let _ = std::fs::write(app.server.home.join("gpu-question-shown"), "shown"); }
            Ok(json!({"url": format!("{url}/manage?embedded=1{}", if action == "gpu-settings" { "#gpus" } else { "" })}))
        }
        "open-log" => Ok(json!({"log": app.server.read_log()})),
        "update-check" => Ok(json!({"update": app.updates.check()})),
        "update-install" => {
            app.updates.install()?;                                  // the installer waits for this program to end, then starts it again
            app.server.stop();
            handle.exit(0);
            Ok(json!({"ok": true}))
        }
        "autostart-on" | "autostart-off" => { autostart(Some(action == "autostart-on")); Ok(json!({"ok": true})) }
        "start" | "stop" | "restart" | "quit" => {
            {
                let mut op = app.operation.lock().unwrap();
                if !op.is_empty() { return Err("Wait for the current server action to finish.".into()); }
                *op = match action { "start" => "Starting", "restart" => "Restarting", _ => "Stopping" }.into();
            }
            *app.error.lock().unwrap() = String::new();
            refresh_tray(handle);
            let result = (|| -> Result<Value, String> {
                if action != "start" { app.server.stop(); }
                if action == "start" || action == "restart" { start_server(handle, app)?; }
                Ok(json!({"ok": true}))
            })();
            app.operation.lock().unwrap().clear();
            if let Err(e) = &result { *app.error.lock().unwrap() = e.clone(); }
            refresh_tray(handle);
            if action == "quit" { handle.exit(0); }
            result
        }
        _ => Err("Unknown server action.".into()),
    }
}

fn progress(handle: &AppHandle, value: Value) {
    if let Some(app) = handle.try_state::<Arc<App>>() {
        let mut p = app.progress.lock().unwrap();
        if let (Some(p), Some(v)) = (p.as_object_mut(), value.as_object()) { for (k, x) in v { p.insert(k.clone(), x.clone()); } }
    }
    let _ = handle.emit("progress", value);
}

fn start_server(handle: &AppHandle, app: &Arc<App>) -> Result<(), String> {
    let h = handle.clone();
    let on_exit: Arc<dyn Fn(&'static str) + Send + Sync> = Arc::new(move |next| {
        let h2 = h.clone();
        match next {
            "asked" | "crash" => {
                progress(&h2, json!({"step": if next == "asked" { "Restarting…" } else { "The server stopped unexpectedly. Starting it again…" }}));
                let h4 = h2.clone();
                thread::spawn(move || {
                    let app = Arc::clone(&h4.state::<Arc<App>>());
                    if let Err(e) = start_server(&h4, &app) { app.server.log(&e); progress(&h4, json!({"error": true, "step": e})); }
                    refresh_tray(&h4);
                });
            }
            "failed" => progress(&h2, json!({"step": "The server stopped 3 times in 10 minutes. View its log or start it again."})),
            _ => progress(&h2, json!({"step": "Server stopped."})),
        }
        refresh_tray(&h2);
    });
    let h3 = handle.clone();
    let launch = launch(handle, &app.server.home)?;
    app.server.start(&launch, app.port.0, app.port.1, &move |s| progress(&h3, json!({"step": s})), on_exit)?;
    *app.progress.lock().unwrap() = json!({});
    Ok(())
}

// ---- the window (made when shown, destroyed when closed) and the tray

fn show(handle: &AppHandle) {
    if let Some(w) = handle.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let _ = WebviewWindowBuilder::new(handle, "main", WebviewUrl::App("server-manager.html".into()))
        .title(RUN).inner_size(850.0, 820.0).min_inner_size(560.0, 600.0).build();
}

fn tray_menu(handle: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let app = handle.state::<Arc<App>>();
    let running = app.server.origin().is_some();
    let op = app.operation.lock().unwrap().clone();
    let status = if !op.is_empty() { op.clone() } else if running { "● Running".into() } else { "○ Stopped".into() };
    Menu::with_items(handle, &[
        &MenuItem::with_id(handle, "title", RUN, false, None::<&str>)?,
        &MenuItem::with_id(handle, "status", status, false, None::<&str>)?,
        &PredefinedMenuItem::separator(handle)?,
        &MenuItem::with_id(handle, "open", "Open", true, None::<&str>)?,
        &MenuItem::with_id(handle, "engines", "AI programs and models…", running, None::<&str>)?,
        &MenuItem::with_id(handle, "copy", "Copy address", running, None::<&str>)?,
        &PredefinedMenuItem::separator(handle)?,
        &MenuItem::with_id(handle, "toggle", if running { "Stop server" } else { "Start server" }, op.is_empty(), None::<&str>)?,
        &MenuItem::with_id(handle, "quit", "Quit server", true, None::<&str>)?,
    ])
}

fn refresh_tray(handle: &AppHandle) {
    let h = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        if let (Some(tray), Ok(menu)) = (h.tray_by_id("main"), tray_menu(&h)) {
            let _ = tray.set_menu(Some(menu));
            let running = h.state::<Arc<App>>().server.origin().is_some();
            let _ = tray.set_tooltip(Some(format!("{RUN} — {}", if running { "Running" } else { "Stopped" })));
        }
    });
}

fn background_action(handle: &AppHandle, action: &'static str) {
    let h = handle.clone();
    thread::spawn(move || {
        let app = Arc::clone(&h.state::<Arc<App>>());
        if let Err(e) = run_action(&h, &app, action) { app.server.log(&format!("{action} failed: {e}")); *app.error.lock().unwrap() = e; show(&h); }
    });
}

fn main() {
    let home = server::home();
    let port = std::env::var("VT_SERVER_PORT").ok().and_then(|p| p.parse().ok()).map(|p| (p, true)).unwrap_or((8790, false));
    // updates only for an installed copy (not from source, not on a scratch home, not with VT_NO_UPDATES=1)
    let installed = std::env::var("VT_USE_REPO").is_err() && std::env::var("UVT_DEV_HOME").is_err() && std::env::var("VT_NO_UPDATES").as_deref() != Ok("1");
    let version = env!("CARGO_PKG_VERSION");
    let updates = updates::Updates::new(version, home.join("updates"), installed);
    let app = Arc::new(App { server: Server::new(home.clone()), updates: Arc::clone(&updates), port, operation: Mutex::default(), error: Mutex::default(), progress: Mutex::new(json!({})) });
    let background = std::env::args().any(|a| a == "--background");

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|h, _args, _cwd| show(h)))      // a second start only shows this one's window
        .manage(Arc::clone(&app))
        .invoke_handler(tauri::generate_handler![state, act])
        .setup(move |a| {
            let handle = a.handle().clone();
            TrayIconBuilder::with_id("main")
                .icon(a.default_window_icon().cloned().ok_or("no icon")?)
                .tooltip(RUN)
                .menu(&tray_menu(&handle)?)
                .show_menu_on_left_click(false)
                .on_menu_event(|h, e| match e.id().as_ref() {
                    "open" => show(h),
                    "engines" => { show(h); let _ = h.emit("progress", json!({"engines": true})); }
                    "copy" => background_action(h, "copy-address"),
                    "toggle" => background_action(h, if h.state::<Arc<App>>().server.origin().is_some() { "stop" } else { "start" }),
                    "quit" => background_action(h, "quit"),
                    _ => {}
                })
                .on_tray_icon_event(|t, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e { show(t.app_handle()); }
                })
                .build(a)?;
            let marker = home.join("server-manager-initialized.json");
            if std::env::var("UVT_DEV_HOME").is_err() && !marker.exists() { autostart(Some(true)); let _ = std::fs::write(&marker, "{}"); }
            if !background { show(&handle); }
            background_action(&handle, "start");
            let u = Arc::clone(&updates);
            thread::spawn(move || {                                    // half a minute after start, then every few hours
                thread::sleep(std::time::Duration::from_secs(30));
                loop { u.check(); thread::sleep(std::time::Duration::from_secs(updates::HOURS * 3600)); }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the server manager could not start")
        .run(|handle, event| match event {
            // closing the window drops the web view; the tray keeps the server running
            tauri::RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
            tauri::RunEvent::Exit => handle.state::<Arc<App>>().server.stop(),
            _ => {}
        });
}
