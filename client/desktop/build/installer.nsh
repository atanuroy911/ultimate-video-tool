; One uninstall for both editions that leaves nothing behind (docs/plans/PLAN-UNINSTALL.MD).
; The server asks one question (keep my videos or not); everything else Video Tool put on the computer goes either way: settings,
; models, engines, caches, login tasks, temporary folders and the Video Tool tools in Claude Code, Codex and Claude Desktop.
; The client keeps no videos, so it asks nothing. Updates and silent uninstalls keep everything.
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

!macro customHeader
!ifdef BUILD_UNINSTALLER
Var VTDialog
Var VTKeep
Var VTAll
Var VTRemoveAll
Var VTDataRoot
Var VTFind
Var VTName

Function un.VTChoices
  !ifndef VT_SERVER
    ${IfNot} ${FileExists} "$APPDATA\${VT_ENGINE_NAME}\installed-by-app"
      Abort
    ${EndIf}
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
  ${NSD_CreateLabel} 12u 29u 94% 36u "Your videos stay in $APPDATA\${VT_ENGINE_NAME}\data\projects. Settings, models, engines and downloads are removed."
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
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "Delete your videos in $APPDATA\${VT_ENGINE_NAME}\data\projects?$\r$\n$\r$\nThis can't be undone." IDYES vt_confirmed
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
          RMDir /r "$VTDataRoot"
        ${Else}
          ; everything in the app's folder except data\projects (the Python runtime could not remove itself)
          FindFirst $VTFind $VTName "$VTDataRoot\*"
          ${DoWhile} $VTName != ""
            ${If} $VTName != "."
            ${AndIf} $VTName != ".."
            ${AndIf} $VTName != "data"
              RMDir /r "$VTDataRoot\$VTName"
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
              RMDir /r "$VTDataRoot\data\$VTName"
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
        RMDir /r "$VTDataRoot"                                  ; the client's steps ran in customRemoveFiles, while its program was still there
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

; The client's own steps (uninstall.js) need its program, which electron-builder deletes before customUnInstall: they run here, then the
; files are removed exactly as electron-builder does by default (templates/nsis/uninstaller.nsh).
!macro customRemoveFiles
  !ifndef VT_SERVER
    ${IfNot} ${Silent}
    ${AndIfNot} ${isUpdated}
    ${AndIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      nsExec::Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --vt-uninstall'
      Pop $0
    ${EndIf}
  !endif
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
!macroend
