# Ultimate Video Tool Server, in Rust (PLAN-RUST R2)

The server manager (tray icon + one window) rewritten in Rust with Tauri 2. It shows the same page as the Electron one
(`../desktop/server-manager.html`, copied in at build time by `build.rs`) and starts, watches and stops the same Python server.

Closing the window drops the web view: with the window closed it uses about 6 MB, where the Electron manager keeps about 184 MB.

Run it against the repository's Python while developing (a scratch home and port, so an installed server is left alone):

    cargo build --release
    UVT_DEV_HOME=E:/UltimateVideoTool/scratch/rs-home VT_SERVER_PORT=8792 \
      VT_PYTHON=E:/UltimateVideoTool/venv-workbench/Scripts/python.exe ./target/release/uvt-server-manager.exe

`cargo test` checks the parts with rules (only local servers are controlled, crash restarts, port choice).

Not here yet: the first-run setup of a portable Python (R2.2), updates (R2.3), installers (R2.4). Until then the Electron
manager in `../desktop` is the one that ships.
