# Used by the installer and the uninstaller (installer.nsh): what runs from the app's folder, and what holds its files.
#   VT_APP_DIR  the app's folder      VT_MODE  open | close | who      VT_GRACE  seconds to let the app close by itself first
# open:  exit 1 when something runs from the folder.
# close: ends what runs from the folder and waits until it stays quiet (Claude Code starts its Video Tool connection again at once). Exit 1 when it does not.
# who:   prints the names of the programs that hold the program's files, whatever folder they are in.
$ErrorActionPreference = 'SilentlyContinue'
$dir = $env:VT_APP_DIR.TrimEnd('\') + '\'
$log = Join-Path $dir 'Library\update.log'
function Note($text) { if (Test-Path (Join-Path $dir 'Library')) { Add-Content -LiteralPath $log -Encoding UTF8 -Value ('[' + (Get-Date).ToString('s') + '] ' + $text) } }
function Running { @(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($dir, 'OrdinalIgnoreCase') -and $_.ProcessName -notlike 'Uninstall*' -and $_.Id -ne $PID }) }

if ($env:VT_MODE -eq 'open') { if ((Running).Count) { exit 1 } else { exit 0 } }

if ($env:VT_MODE -eq 'close') {
  $until = (Get-Date).AddSeconds([int]$env:VT_GRACE)
  $quiet = 0
  for ($i = 0; $i -lt 100; $i++) {
    $now = Running
    if ($now.Count -eq 0) { $quiet++; if ($quiet -ge 3) { exit 0 } }
    else {
      $quiet = 0
      if ((Get-Date) -ge $until) {
        Note ('closing ' + (($now | ForEach-Object { $_.ProcessName + ' (' + $_.Id + ')' }) -join ', '))
        $now | Stop-Process -Force
      }
    }
    Start-Sleep -Milliseconds 250
  }
  Note 'something keeps starting from this folder'
  exit 1
}

if ($env:VT_MODE -eq 'who') {
  Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class VTHolders {
  [StructLayout(LayoutKind.Sequential)] struct UP { public int Id; public System.Runtime.InteropServices.ComTypes.FILETIME Start; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PI { public UP Process;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string Name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string Service;
    public int Type; public uint Status; public uint Session; [MarshalAs(UnmanagedType.Bool)] public bool Restartable; }
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmStartSession(out uint h, int f, string k);
  [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint h);
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmRegisterResources(uint h, uint n, string[] files, uint a, IntPtr b, uint c, string[] d);
  [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint h, out uint need, ref uint have, [In, Out] PI[] list, ref uint reasons);
  public static string[] Of(string[] files) {
    uint h; var names = new List<string>();
    if (RmStartSession(out h, 0, Guid.NewGuid().ToString("N")) != 0) return names.ToArray();
    try {
      if (RmRegisterResources(h, (uint)files.Length, files, 0, IntPtr.Zero, 0, null) != 0) return names.ToArray();
      uint need = 0, have = 64, reasons = 0; var list = new PI[have];
      if (RmGetList(h, out need, ref have, list, ref reasons) != 0) return names.ToArray();
      for (int i = 0; i < have; i++) {
        string name = (list[i].Name ?? "").Trim();                  // a program without a description of its own: its file name
        if (name == "") try { name = System.Diagnostics.Process.GetProcessById(list[i].Process.Id).ProcessName; } catch { name = "a program that just closed"; }
        if (!names.Contains(name)) names.Add(name);
      }
    } finally { RmEndSession(h); }
    return names.ToArray();
  }
}
'@
  $files = @(Get-ChildItem -LiteralPath $dir -Force | Where-Object { $_.Name -ne 'Library' -and $_.Name -ne '.old' } | ForEach-Object {
    if ($_.PSIsContainer) { Get-ChildItem -LiteralPath $_.FullName -Recurse -File | Where-Object { $_.Extension -in '.asar', '.exe', '.dll', '.pak', '.node' } | ForEach-Object { $_.FullName } } else { $_.FullName } } | Select-Object -First 400)
  $names = [VTHolders]::Of([string[]]$files)
  Note ('files are held by: ' + ($names -join ', '))
  [Console]::Out.Write(($names | Select-Object -First 3) -join ', ')
}
