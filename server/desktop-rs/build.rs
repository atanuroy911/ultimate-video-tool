// The window shows the same page as the Electron server manager (../desktop): copied here at build time, with a small bridge that
// gives the page the `serverManager` API it already uses (state, act, onProgress).
use std::fs;
use std::path::Path;

fn main() {
    let src = Path::new("../desktop");
    let ui = Path::new("ui");
    fs::create_dir_all(ui).expect("ui folder");
    for f in ["server-manager-ui.js", "log-view.js", "server-icon.png"] {
        fs::copy(src.join(f), ui.join(f)).unwrap_or_else(|e| panic!("copy {f}: {e}"));
        println!("cargo:rerun-if-changed=../desktop/{f}");
    }
    let html = fs::read_to_string(src.join("server-manager.html")).expect("server-manager.html");
    let html = html.replacen("<script src=\"log-view.js\">", "<script src=\"tauri-bridge.js\"></script><script src=\"log-view.js\">", 1);
    fs::write(ui.join("server-manager.html"), html).expect("write html");
    println!("cargo:rerun-if-changed=../desktop/server-manager.html");
    fs::copy("tauri-bridge.js", ui.join("tauri-bridge.js")).expect("bridge");
    println!("cargo:rerun-if-changed=tauri-bridge.js");
    tauri_build::build()
}
