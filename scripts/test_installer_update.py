"""A real rehearsal of an update on Windows with a tiny stand-in app: the same installer script (client/desktop/build/installer.nsh), its own name, folder and
registry entries, removed again at the end. The old version is built with the installer script of an earlier release (--old-script), because its uninstaller
is the one that runs when a person updates.

    python scripts/test_installer_update.py [--old-script file.nsh] [--work folder]

1. Update while the app, a background part under another name and a program that starts the app again at once (as Claude Code does) hold the files.
2. Update while a program outside the folder holds a file: refused, and the old version stays whole.
3. Uninstall.
4. Only on GitHub (it clears the real app's folders under AppData): the uninstall as a person clicks through it, once keeping the videos and once with everything."""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESKTOP = ROOT / "client" / "desktop"
NAME = "VT Update Test"
CSC = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
STANDIN = r"""
using System; using System.IO; using System.Diagnostics; using System.Threading;
class P { static void Main(string[] a) {
  string me = Process.GetCurrentProcess().MainModule.FileName, dir = Path.GetDirectoryName(me);
  if (a.Length > 1 && a[0] == "respawn") {                       // a program elsewhere that starts the app again whenever it is closed
    DateTime end = DateTime.Now.AddSeconds(60); Process p = null;
    while (DateTime.Now < end) { if (File.Exists(a[2])) return;
      try { if ((p == null || p.HasExited) && File.Exists(a[1])) p = Process.Start(new ProcessStartInfo(a[1], "bridge") { UseShellExecute = false }); } catch {}
      Thread.Sleep(400); } return; }
  if (a.Length > 0 && a[0] == "--vt-uninstall") return;
  string root = dir; while (root != null && !Directory.Exists(Path.Combine(root, "Library"))) root = Path.GetDirectoryName(root);
  if (a.Length > 0 && a[0] == "bridge" && root != null && File.Exists(Path.Combine(root, @"Library\updating"))) return;     // what mcp-bridge.js does
  if (a.Length > 0 && a[0] == "--updated" && root != null) File.WriteAllText(Path.Combine(root, @"Library\started.txt"), File.ReadAllText(Path.Combine(root, "version.txt")));
  using (File.Open(Path.Combine(root ?? dir, @"resources\app.asar"), FileMode.Open, FileAccess.Read, FileShare.Read)) Thread.Sleep(120000);
} }
"""


def build(work: Path, version: str, script: Path) -> Path:
    app = work / f"app-{version}"
    (app / "resources" / "inner").mkdir(parents=True)
    shutil.copy(work / "standin.exe", app / f"{NAME}.exe")
    shutil.copy(work / "standin.exe", app / "resources" / "inner" / "claude-agent.exe")
    (app / "resources" / "app.asar").write_bytes(version.encode() * 20000)
    (app / "version.txt").write_text(version)
    resources = work / f"res-{version}"
    resources.mkdir()
    for f in ("icon.ico", "close-app.ps1"):
        shutil.copy(DESKTOP / "build" / f, resources / f)
    shutil.copy(script, resources / "installer.nsh")
    project = work / f"project-{version}"
    project.mkdir()
    (project / "package.json").write_text(json.dumps({"name": "vt-update-test", "version": version, "main": "x.js", "author": "test", "description": "test"}))
    (project / "x.js").write_text("")
    config = {"appId": "app.videotool.updatetest", "productName": NAME, "electronVersion": "40.0.0", "directories": {"output": str(work / f"out-{version}"), "buildResources": str(resources)},
              "win": {"target": [{"target": "nsis", "arch": ["x64"]}], "icon": str(resources / "icon.ico"), "signAndEditExecutable": False},
              "nsis": {"include": str(resources / "installer.nsh"), "oneClick": False, "perMachine": False, "allowToChangeInstallationDirectory": True, "deleteAppDataOnUninstall": False,
                       "createDesktopShortcut": False, "differentialPackage": False},
              "artifactName": "setup-${version}.${ext}", "compression": "store"}
    (work / f"config-{version}.json").write_text(json.dumps(config))
    done = subprocess.run(["node", str(DESKTOP / "node_modules/electron-builder/cli.js"), "--win", "nsis", "--prepackaged", str(app), "--publish", "never", "--projectDir", str(project),
                           "--config", str(work / f"config-{version}.json")], capture_output=True, text=True, encoding="utf-8", errors="replace")
    out = work / f"out-{version}" / f"setup-{version}.exe"
    if not out.exists():
        sys.exit(done.stdout[-3500:] + done.stderr[-2500:])
    return out


def setup(exe: Path, args: str, timeout: float = 150) -> tuple[int, float]:
    began = time.time()
    p = subprocess.Popen(f'"{exe}" {args}')
    try:
        code = p.wait(timeout)
    except subprocess.TimeoutExpired:
        subprocess.run(["taskkill", "/pid", str(p.pid), "/t", "/f"], capture_output=True)
        code = -99                                                    # it waits for a click
    return code, time.time() - began


def click_through(title: str, all_: bool, done, timeout: float = 90) -> bool:
    """Press Next in the uninstaller's window until `done()`; with `all_` the choice "Remove my videos too" and its question first."""
    import ctypes
    from ctypes import wintypes

    u = ctypes.windll.user32
    found = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def text(h) -> str:
        b = ctypes.create_unicode_buffer(300)
        u.GetWindowTextW(h, b, 300)
        return b.value

    def collect(walk) -> list:
        got: list = []
        walk(found(lambda h, _: got.append(h) or True))
        return got

    press = lambda h: u.PostMessageW(h, 0x00F5, 0, 0)                 # BM_CLICK
    until, chosen = time.time() + timeout, False
    while time.time() < until:
        windows = [h for h in collect(lambda f: u.EnumWindows(f, 0)) if u.IsWindowVisible(h) and title in text(h)]
        if done() and not windows:
            return True
        for w in windows:
            yes, next_ = u.GetDlgItem(w, 6), u.GetDlgItem(w, 1)
            radio = [c for c in collect(lambda f: u.EnumChildWindows(w, f, 0)) if u.IsWindowVisible(c) and text(c) == "Remove my videos too"]
            if yes:
                press(yes)
            elif all_ and radio and not chosen:
                press(radio[0])
                chosen = True
                break                                                  # Next only after the choice was taken in
            elif next_ and u.IsWindowEnabled(next_):
                press(next_)
        time.sleep(0.7)
    print("      windows: " + repr([[text(h)] + [text(c) for c in collect(lambda f: u.EnumChildWindows(h, f, 0)) if text(c)] for h in windows]))
    return False


def by_hand(work: Path, home: Path, installer: Path, check) -> None:
    """The whole uninstall with its question, on a Library as a person has it: models, engines (one still running), a path longer than 260 characters."""
    for all_ in (False, True):
        code, _ = setup(installer, f'/S "/D={home}"')
        check("this version installs on its own", code == 0 and (home / f"{NAME}.exe").exists(), f"code {code}{crash_of(code)}")
        if not home.exists():
            continue
        lib = home / "Library"
        for f in ("app/Preferences", "cache/tmp/x", "tools/uv/uv.exe", "runtime/vt/cli.py", "data/settings.json", "data/models/comfyui/unet/model.safetensors",
                  "data/models/ollama/blobs/sha256-1", "data/projects/film/video.mp4", "installed-by-app", "desktop.log"):
            (lib / f).parent.mkdir(parents=True, exist_ok=True)
            (lib / f).write_text("x")
        deep = "\\\\?\\" + str(lib / "data/engines/comfyui/.venv" / ("a" * 90) / ("b" * 90) / ("c" * 90))
        os.makedirs(deep)
        Path(deep + "\\weights.bin").write_text("x")
        shutil.copy(work / "standin.exe", lib / "data/engines/comfyui/engine.exe")
        engine = subprocess.Popen([str(lib / "data/engines/comfyui/engine.exe")])
        time.sleep(1)
        left = lambda: sorted(p.relative_to(home).as_posix() for p in home.rglob("*") if p.is_file()) if home.exists() else []
        want = [] if all_ else ["Library/data/projects/film/video.mp4"]
        subprocess.Popen([str(home / f"Uninstall {NAME}.exe"), "/currentuser"])
        ended = click_through(NAME, all_, lambda: left() == want)
        check("a person removes everything: nothing stays" if all_ else "a person keeps the videos: only they stay", ended and left() == want and (not all_ or not home.exists()),
              ", ".join(left()[:8]) or ("the folder is still there" if home.exists() else "gone"))
        check("the running engine was stopped", engine.poll() is not None)
        engine.kill()
        shutil.rmtree("\\\\?\\" + str(home), ignore_errors=True)


def crash_of(code: int) -> str:
    """What Windows wrote down about an installer that crashed: the module and the place in it."""
    if code != 3221225477:
        return ""
    time.sleep(4)
    got = subprocess.run(["powershell", "-NoProfile", "-Command", "(Get-WinEvent -FilterHashtable @{LogName='Application';Id=1000} -MaxEvents 1).Message"], capture_output=True, text=True).stdout
    return " | " + " ".join(got.split())[:500]


def forget() -> None:
    """The stand-in's own registry entries (never the real app's: its name must be in them), left when a run was stopped halfway."""
    import winreg

    for base in (r"Software", r"Software\Microsoft\Windows\CurrentVersion\Uninstall"):
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, base) as root:
                names = [winreg.EnumKey(root, i) for i in range(winreg.QueryInfoKey(root)[0])]
        except FileNotFoundError:                                      # a new computer: nothing was ever installed for this person
            continue
        for name in names:
            try:
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, f"{base}\\{name}") as key:
                    value = str(winreg.QueryValueEx(key, "InstallLocation" if base == "Software" else "UninstallString")[0])
            except OSError:
                continue
            if f"\\{NAME}" in value:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, f"{base}\\{name}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--old-script", type=Path, default=DESKTOP / "build" / "installer.nsh")
    ap.add_argument("--work", type=Path)
    o = ap.parse_args()
    work = Path(tempfile.mkdtemp(prefix="vt-update-", dir=o.work))
    home = work / "installed" / NAME
    fails: list[str] = []

    def check(what: str, ok: bool, more: str = "") -> None:
        print(("ok    " if ok else "FAIL  ") + what + (f"  ({more})" if more else ""), flush=True)
        if not ok:
            fails.append(what)

    (work / "standin.cs").write_text(STANDIN)
    subprocess.run([str(CSC), "/nologo", "/target:winexe", f"/out:{work / 'standin.exe'}", str(work / "standin.cs")], check=True)
    shutil.copy(work / "standin.exe", work / "respawner.exe")
    stop = work / "stop"
    procs = []
    forget()
    try:
        old, new = build(work, "1.0.0", o.old_script), build(work, "1.1.0", DESKTOP / "build" / "installer.nsh")
        third = build(work, "1.2.0", DESKTOP / "build" / "installer.nsh")
        version = lambda: (home / "version.txt").read_text() if (home / "version.txt").exists() else ""
        code, _ = setup(old, f'/S "/D={home}"')
        for again in range(3):                                       # seen on GitHub, 2026-12-24: the old installer itself crashed (0xC0000005) before it wrote anything
            if code != 3221225477:
                break
            print(f"      the old installer crashed; try {again + 2}{crash_of(code)}", flush=True)
            time.sleep(5)
            code, _ = setup(old, f'/S "/D={home}"')
        check("the old version installs", code == 0 and version() == "1.0.0", f"code {code}")
        (home / "Library" / "data").mkdir(parents=True)
        (home / "Library" / "data" / "video.txt").write_text("mine")

        exe = home / f"{NAME}.exe"
        procs += [subprocess.Popen([str(exe)]), subprocess.Popen([str(home / "resources/inner/claude-agent.exe")]),
                  subprocess.Popen([str(work / "respawner.exe"), "respawn", str(exe), str(stop)])]
        time.sleep(1.5)
        code, took = setup(new, "--updated --force-run")
        time.sleep(2)
        check("it updates although its programs run and are started again", code == 0 and version() == "1.1.0", f"code {code}, {took:.0f} s, now {version()}")
        check("no second try was needed", took < 40, f"{took:.0f} s")
        check("the videos are untouched", (home / "Library/data/video.txt").read_text() == "mine")
        check("the new version opens by itself", (home / "Library/started.txt").exists() and (home / "Library/started.txt").read_text() == "1.1.0")
        check("nothing is left behind", not (home / ".old").exists() and not (home / "Library/updating").exists())
        stop.write_text("")
        time.sleep(1)
        subprocess.run(["taskkill", "/im", f"{NAME}.exe", "/f"], capture_output=True)

        holder = open(home / "resources/app.asar", "rb")             # Python shares reading and writing, not moving
        code, took = setup(third, "/S --updated --force-run", 200)
        whole = (home / "resources/app.asar").exists() and (home / f"{NAME}.exe").exists() and (home / "resources/inner/claude-agent.exe").exists()
        check("a file another program holds: refused, and the old version stays whole", code == 2 and version() == "1.1.0" and whole, f"code {code}, {took:.0f} s, now {version()}")
        log = (home / "Library/update.log")
        check("the log names who held it", log.exists() and "ython" in log.read_text("utf-8-sig"), log.read_text("utf-8-sig").strip().splitlines()[-1][-160:] if log.exists() else "no log")
        check("the app may start again", not (home / "Library/updating").exists())
        holder.close()
        subprocess.run(["taskkill", "/im", f"{NAME}.exe", "/f"], capture_output=True)
        code, took = setup(third, "/S --updated")
        check("the next try installs it", code == 0 and version() == "1.2.0", f"code {code}, {took:.0f} s")
    finally:
        stop.write_text("")
        for p in procs:
            p.kill()
        subprocess.run(["taskkill", "/im", f"{NAME}.exe", "/f"], capture_output=True)
        un = home / f"Uninstall {NAME}.exe"
        if un.exists():
            subprocess.run(f'"{un}" /S /currentuser _?={home}', timeout=120)
            check("it uninstalls", not (home / f"{NAME}.exe").exists())
        time.sleep(1)
        forget()
        if os.environ.get("GITHUB_ACTIONS"):
            codes = []
            for _ in range(12):                                          # a first install each time: it crashed about once in three (client/desktop/fix-installer.js)
                shutil.rmtree(home, ignore_errors=True)
                forget()
                codes.append(setup(third, f'/S "/D={home}"')[0])
            check("twelve first installs in a row", not any(codes), str(codes))
            subprocess.run(f'"{un}" /S /currentuser _?={home}', timeout=120)
            shutil.rmtree(home, ignore_errors=True)
            forget()
            by_hand(work, home, third, check)
        shutil.rmtree(work, ignore_errors=True)
    print("ALL OK" if not fails else f"{len(fails)} FAILED")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
