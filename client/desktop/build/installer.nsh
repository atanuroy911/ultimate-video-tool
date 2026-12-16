; One uninstall for both editions that leaves nothing behind (docs/plans/PLAN-UNINSTALL.MD).
; It asks one question where there are videos (keep them or not); everything else Video Tool put on the computer goes either way: settings,
; models, engines, caches, login tasks, temporary folders and the Video Tool tools in Claude Code, Codex and Claude Desktop.
; Updates and silent uninstalls keep everything.
; The one app lives in one folder (client/desktop/place.js): $INSTDIR is the program, $INSTDIR\Library is everything else (the videos and
; tens of GB of models among it). electron-builder empties $INSTDIR on every update, so the steps below go around Library.
!include nsDialogs.nsh
!include LogicLib.nsh

!if "${APP_ID}" == "app.videotool.server"
  !define VT_DATA_NAME "Ultimate Video Tool Server"
  !define VT_SERVER 1
!else
  !define VT_DATA_NAME "Video Tool"
!endif
; where the engine lives: the server-only edition, and the one app when this computer makes videos itself (it leaves installed-by-app there)
!define VT_ENGINE_NAME "Ultimate Video Tool Server"
!define VT_LIBRARY "Library"

; cmd's rmdir with \\?\ also removes paths longer than 260 characters (node_modules), which RMDir leaves behind; it does not follow links
!macro VTRemoveDir DIR
  ${If} ${FileExists} "${DIR}\*.*"
    nsExec::Exec '"$SYSDIR\cmd.exe" /d /c rmdir /s /q "\\?\${DIR}"'
    Pop $0
    RMDir /r "${DIR}"
  ${EndIf}
!macroend

!ifndef VT_SERVER
; ---- installing: one folder, easy to find, for this person only (the app writes into it, so it cannot be a folder only an administrator may change)
!macro customInit
  ${StdUtils.GetParameter} $R0 "D" ""
  ${If} $perUserInstallationFolder == ""
  ${AndIf} $hasPerMachineInstallation != "1"
  ${AndIf} $R0 == ""
    StrCpy $INSTDIR "$PROFILE\${APP_FILENAME}"
  ${EndIf}
!macroend

!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${If} $hasPerMachineInstallation != "1"
      Abort                                                       ; nothing to ask: .onInit already chose "only for me" and the folder
    ${EndIf}
  !endif
!macroend

!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !define MUI_WELCOMEPAGE_TITLE "Ultimate Video Tool"
  !define MUI_WELCOMEPAGE_TEXT "Everything goes into one folder: the program, the AI programs, their models and your videos.$\r$\n$\r$\nChoose a drive with space on the next page. The program needs about 1 GB now. When it opens it sets up the rest, 15 to 60 GB depending on your graphics card.$\r$\n$\r$\nUpdates keep your videos and models."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customPageAfterChangeDir
  Page custom VTSameFolder
  Function VTSameFolder
    ${If} $perUserInstallationFolder != ""
    ${AndIf} $INSTDIR != $perUserInstallationFolder
    ${AndIf} ${FileExists} "$perUserInstallationFolder\${VT_LIBRARY}\*.*"
      MessageBox MB_OK|MB_ICONINFORMATION "Your videos and models are in $perUserInstallationFolder, so Video Tool is updated there."
      StrCpy $INSTDIR $perUserInstallationFolder
    ${EndIf}
    Abort
  FunctionEnd
!macroend
!endif

; Every entry of $INSTDIR except Library, from the program's folder into .old (or back). Renames on one drive: instant, nothing is copied.
!macro VTMoveProgram FROM TO
  StrCpy $VTFailed ""
  FindFirst $VTFind $VTName "${FROM}\*"
  ${DoWhile} $VTName != ""
    ${If} $VTName != "."
    ${AndIf} $VTName != ".."
    ${AndIf} $VTName != "${VT_LIBRARY}"
    ${AndIf} $VTName != ".old"
      ClearErrors
      Rename "${FROM}\$VTName" "${TO}\$VTName"
      ${If} ${Errors}
      ${AndIf} $VTName != "${UNINSTALL_FILENAME}"                  ; run in place, this program cannot move itself; an update writes it again
        StrCpy $VTFailed "$VTName"
      ${EndIf}
    ${EndIf}
    FindNext $VTFind $VTName
  ${Loop}
  FindClose $VTFind
!macroend

!macro customHeader
!ifdef BUILD_UNINSTALLER
Var VTDialog
Var VTKeep
Var VTAll
Var VTRemoveAll
Var VTDataRoot
Var VTFind
Var VTName
Var VTVideos

!ifndef VT_SERVER
Var VTFailed
Function un.VTProgramAside
  !insertmacro VTRemoveDir "$INSTDIR\.old"
  CreateDirectory "$INSTDIR\.old"
  StrCpy $1 0
  again:
    !insertmacro VTMoveProgram "$INSTDIR" "$INSTDIR\.old"
    ${If} $VTFailed != ""
      IntOp $1 $1 + 1
      ${If} $1 < 10                                               ; a file the closing app or a virus scanner still holds is free a moment later
        Sleep 1000
        Goto again
      ${EndIf}
      StrCpy $2 $VTFailed
      !insertmacro VTMoveProgram "$INSTDIR\.old" "$INSTDIR"
      RMDir "$INSTDIR\.old"
      StrCpy $VTFailed $2
    ${EndIf}
FunctionEnd
!endif

Function un.VTChoices
  !ifndef VT_SERVER
    StrCpy $VTVideos "$INSTDIR\${VT_LIBRARY}\data\projects"
    ${IfNot} ${FileExists} "$VTVideos\*.*"
      ${IfNot} ${FileExists} "$APPDATA\${VT_ENGINE_NAME}\installed-by-app"
        Abort
      ${EndIf}
      StrCpy $VTVideos "$APPDATA\${VT_ENGINE_NAME}\data\projects"
    ${EndIf}
  !else
    StrCpy $VTVideos "$APPDATA\${VT_ENGINE_NAME}\data\projects"
  !endif
  ${If} ${Silent}
    Abort
  ${EndIf}
  ${If} ${isUpdated}
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "What about your videos?" "Everything else Video Tool put on this computer is removed."
  nsDialogs::Create 1018
  Pop $VTDialog
  ${If} $VTDialog == error
    Abort
  ${EndIf}
  ${NSD_CreateRadioButton} 0 4u 100% 22u "Keep my videos (recommended)"
  Pop $VTKeep
  ${NSD_SetState} $VTKeep ${BST_CHECKED}
  ${NSD_CreateLabel} 12u 29u 94% 36u "Your videos stay in $VTVideos. Settings, models, engines and downloads are removed."
  Pop $0
  ${NSD_CreateRadioButton} 0 78u 100% 22u "Remove my videos too"
  Pop $VTAll
  ${NSD_CreateLabel} 12u 103u 94% 46u "Nothing of Video Tool stays on this computer. Files you had in your own folders before are not touched."
  Pop $0
  nsDialogs::Show
FunctionEnd

Function un.VTChoicesLeave
  StrCpy $VTRemoveAll "0"
  ${NSD_GetState} $VTAll $0
  ${If} $0 == ${BST_CHECKED}
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "Delete your videos in $VTVideos?$\r$\n$\r$\nThis can't be undone." IDYES vt_confirmed
    Abort
    vt_confirmed:
    StrCpy $VTRemoveAll "1"
  ${EndIf}
FunctionEnd
!endif
!macroend

!macro customUnInit
  StrCpy $VTRemoveAll "0"
!macroend

!macro customUnWelcomePage
  !insertmacro MUI_UNPAGE_WELCOME
  UninstPage custom un.VTChoices un.VTChoicesLeave
!macroend

; $VTDataRoot is the engine's folder; $VTRemoveAll says whether the videos go too.
!macro VTRemoveEngine
        ; the engine, the writing AI and the picture AI outlive the window: stop what runs from this folder, or its files cannot be removed
        System::Call 'Kernel32::SetEnvironmentVariable(t "VT_STOP_IN", t "$VTDataRoot\")i'
        nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "Get-Process | Where-Object { $$_.Path -and $$_.Path.StartsWith($$env:VT_STOP_IN, 'OrdinalIgnoreCase') } | Stop-Process -Force"`
        Pop $0
        ; Video Tool's own list of what it put on this computer, run with its own Python: models, engines, caches, tasks, assistant entries.
        ${If} ${FileExists} "$VTDataRoot\runtime\.venv\Scripts\python.exe"
          System::Call 'Kernel32::SetEnvironmentVariable(t "VT_DATA", t "$VTDataRoot\data")i'
          SetOutPath "$VTDataRoot\runtime"
          ${If} $VTRemoveAll == "1"
            nsExec::Exec '"$VTDataRoot\runtime\.venv\Scripts\python.exe" -m vt.cli uninstall --yes --all'
          ${Else}
            nsExec::Exec '"$VTDataRoot\runtime\.venv\Scripts\python.exe" -m vt.cli uninstall --yes'
          ${EndIf}
          Pop $0
          SetOutPath "$TEMP"
        ${EndIf}
        ${If} $VTRemoveAll == "1"
          !insertmacro VTRemoveDir "$VTDataRoot"
        ${Else}
          ; everything in the app's folder except data\projects (the Python runtime could not remove itself)
          FindFirst $VTFind $VTName "$VTDataRoot\*"
          ${DoWhile} $VTName != ""
            ${If} $VTName != "."
            ${AndIf} $VTName != ".."
            ${AndIf} $VTName != "data"
              !insertmacro VTRemoveDir "$VTDataRoot\$VTName"
              Delete "$VTDataRoot\$VTName"
            ${EndIf}
            FindNext $VTFind $VTName
          ${Loop}
          FindClose $VTFind
          FindFirst $VTFind $VTName "$VTDataRoot\data\*"
          ${DoWhile} $VTName != ""
            ${If} $VTName != "."
            ${AndIf} $VTName != ".."
            ${AndIf} $VTName != "projects"
              !insertmacro VTRemoveDir "$VTDataRoot\data\$VTName"
              Delete "$VTDataRoot\data\$VTName"
            ${EndIf}
            FindNext $VTFind $VTName
          ${Loop}
          FindClose $VTFind
        ${EndIf}
!macroend

!macro customUnInstall
  ; Remove only this edition's login entry, even on an update.
  !ifdef VT_SERVER
    ${IfNot} ${isUpdated}
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Ultimate Video Tool Server"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "ultimate-video-tool-server"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.Electron"
    ${EndIf}
  !else
    ${IfNot} ${isUpdated}
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Ultimate Video Tool Helper"
    ${EndIf}
  !endif
  ${IfNot} ${Silent}
  ${AndIfNot} ${isUpdated}
    SetShellVarContext current
    GetFullPathName $VTDataRoot "$APPDATA\${VT_DATA_NAME}"
    ${If} $VTDataRoot != "$APPDATA\${VT_DATA_NAME}"
      MessageBox MB_OK|MB_ICONEXCLAMATION "The app was removed. Its folder was left in place because it could not be checked safely."
    ${Else}
      !ifdef VT_SERVER
        !insertmacro VTRemoveEngine
      !else
        RMDir /r "$VTDataRoot"                                  ; the app's own steps ran in customRemoveFiles, while its program was still there
        ${If} ${FileExists} "$INSTDIR\${VT_LIBRARY}\*.*"
          DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Ultimate Video Tool Server"
          StrCpy $VTDataRoot "$INSTDIR\${VT_LIBRARY}"
          !insertmacro VTRemoveEngine
          SetOutPath "$TEMP"
          RMDir "$INSTDIR\${VT_LIBRARY}\data\projects"          ; only when empty: no videos were made
          RMDir "$INSTDIR\${VT_LIBRARY}\data"
          RMDir "$INSTDIR\${VT_LIBRARY}"
          RMDir "$INSTDIR"
        ${EndIf}
        ${If} ${FileExists} "$APPDATA\${VT_ENGINE_NAME}\installed-by-app"
          DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Ultimate Video Tool Server"
          StrCpy $VTDataRoot "$APPDATA\${VT_ENGINE_NAME}"
          !insertmacro VTRemoveEngine
        ${EndIf}
      !endif
    ${EndIf}
    ${If} $installMode == "all"
      SetShellVarContext all
    ${EndIf}
  ${EndIf}
!macroend

; The app's own steps (uninstall.js) need its program, which electron-builder deletes before customUnInstall: they run here, then the
; program goes. The server edition removes its files exactly as electron-builder does by default (templates/nsis/uninstaller.nsh).
!macro customRemoveFiles
  !ifndef VT_SERVER
    ${IfNot} ${Silent}
    ${AndIfNot} ${isUpdated}
    ${AndIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      nsExec::Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --vt-uninstall'
      Pop $0
    ${EndIf}
  !endif
  !ifndef VT_SERVER
    SetOutPath "$TEMP"
    Call un.VTProgramAside
    ${If} $VTFailed != ""
      DetailPrint "File is busy, aborting: $VTFailed"
      Abort "Video Tool could not be changed: $VTFailed is in use. Restart this computer and try again."
    ${EndIf}
    !insertmacro VTRemoveDir "$INSTDIR\.old"
    RMDir "$INSTDIR"                                              ; only when empty: Library stays here (customUnInstall removes it when the person asked)
  !else
    ${if} ${isUpdated}
      CreateDirectory "$PLUGINSDIR\old-install"
      Push ""
      Call un.atomicRMDir
      Pop $R0
      ${if} $R0 != 0
        DetailPrint "File is busy, aborting: $R0"
        Push ""
        Call un.restoreFiles
        Pop $R0
        Abort `Can't rename "$INSTDIR" to "$PLUGINSDIR\old-install".`
      ${endif}
    ${endif}
    RMDir /r $INSTDIR
  !endif
!macroend
