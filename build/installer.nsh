!include "nsDialogs.nsh"
!include "LogicLib.nsh"

Var GitDialog
Var GitKeyField
Var GitKey
Var GitSkip
Var GitAuto
Var GitAutoStart
Var GitKeyStatus
Var GitShown
Var DeleteUserData

!macro customPageAfterChangeDir
  Page custom GitKeyCreate GitKeyLeave
!macroend

Function GitOpenSite
  ExecShell "open" "https://aistudio.google.com/apikey"
FunctionEnd

Function GitToggleKey
  ${If} $GitShown == "1"
    StrCpy $GitShown "0"
    SendMessage $GitKeyField ${EM_SETPASSWORDCHAR} 42 0
  ${Else}
    StrCpy $GitShown "1"
    SendMessage $GitKeyField ${EM_SETPASSWORDCHAR} 0 0
  ${EndIf}
FunctionEnd

Function GitCheckKey
  ${NSD_GetText} $GitKeyField $GitKey
  ClearErrors
  FileOpen $0 "$PLUGINSDIR\git-key-check.txt" w
  IfErrors keycheck_fail
  FileWrite $0 $GitKey
  FileClose $0
  nsExec::ExecToStack 'powershell.exe -NoProfile -NonInteractive -Command "$$k = (Get-Content -Raw -LiteralPath ''$PLUGINSDIR\git-key-check.txt'').Trim(); Remove-Item -LiteralPath ''$PLUGINSDIR\git-key-check.txt'' -Force; try { $$r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 20 -Uri (''https://generativelanguage.googleapis.com/v1beta/models?key='' + [uri]::EscapeDataString($$k)); if ($$r.StatusCode -eq 200) { exit 0 } else { exit 2 } } catch { exit 1 }"'
  Pop $1
  ${If} $1 == "0"
    ${NSD_SetText} $GitKeyStatus "המפתח תקין"
  ${Else}
    ${NSD_SetText} $GitKeyStatus "לא הצלחתי לאמת עכשיו. אפשר לדלג ולהדביק אחר כך."
  ${EndIf}
  Return
  keycheck_fail:
    ${NSD_SetText} $GitKeyStatus "לא הצלחתי לבדוק."
FunctionEnd

Function GitKeyCreate
  ${If} ${Silent}
    Abort
  ${EndIf}
  StrCpy $GitShown "0"
  nsDialogs::Create 1018
  Pop $GitDialog
  ${If} $GitDialog == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 20u "מפתח Google Gemini API"
  Pop $0
  ${NSD_CreatePassword} 0 24u 210u 14u ""
  Pop $GitKeyField
  ${NSD_CreateButton} 216u 24u 70u 14u "הצג / הסתר"
  Pop $0
  ${NSD_OnClick} $0 GitToggleKey
  ${NSD_CreateLink} 0 44u 100% 12u "https://aistudio.google.com/apikey"
  Pop $0
  ${NSD_OnClick} $0 GitOpenSite
  ${NSD_CreateButton} 0 62u 90u 14u "בדיקת מפתח"
  Pop $0
  ${NSD_OnClick} $0 GitCheckKey
  ${NSD_CreateCheckbox} 0 84u 100% 12u "אמלא אחר כך"
  Pop $GitSkip
  ${NSD_CreateCheckbox} 0 100u 100% 12u "הפעל את גיט עם Windows"
  Pop $GitAuto
  ${NSD_Check} $GitAuto
  ${NSD_CreateLabel} 0 118u 100% 24u ""
  Pop $GitKeyStatus
  nsDialogs::Show
FunctionEnd

Function GitKeyLooksValid
  StrCpy $2 $GitKey 4
  StrCpy $3 $GitKey 3
  StrLen $4 $GitKey
  ${If} $4 < 24
    StrCpy $1 "0"
    Return
  ${EndIf}
  ${If} $2 == "AIza"
  ${OrIf} $3 == "AQ."
    StrCpy $1 "1"
  ${Else}
    StrCpy $1 "0"
  ${EndIf}
FunctionEnd

Function GitKeyLeave
  ${If} ${Silent}
    Return
  ${EndIf}
  ${NSD_GetText} $GitKeyField $GitKey
  ${NSD_GetState} $GitSkip $0
  ${NSD_GetState} $GitAuto $5
  ${If} $5 == ${BST_CHECKED}
    StrCpy $GitAutoStart "1"
  ${Else}
    StrCpy $GitAutoStart "0"
  ${EndIf}
  ${If} $0 == ${BST_CHECKED}
    StrCpy $GitKey ""
    Return
  ${EndIf}
  Call GitKeyLooksValid
  ${If} $1 != "1"
    MessageBox MB_OK|MB_ICONEXCLAMATION "המפתח צריך להתחיל ב-AQ. או ב-AIza, או סמנו 'אמלא אחר כך'."
    Abort
  ${EndIf}
FunctionEnd

!macro customInstall
  ${If} $GitKey != ""
    ClearErrors
    FileOpen $0 "$TEMP\git-pending-key" w
    IfErrors done_key
    FileWrite $0 $GitKey
    FileClose $0
    StrCpy $GitKey ""
  ${EndIf}
  done_key:
  FileOpen $0 "$TEMP\git-autostart" w
  FileWrite $0 $GitAutoStart
  FileClose $0
  ${If} $GitAutoStart == "1"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Git" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  ${EndIf}
!macroend

!macro customUnWelcomePage
  UninstPage custom un.DataCreate un.DataLeave
!macroend

Function un.DataCreate
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateCheckbox} 0 0 100% 24u "מחק גם זיכרון ונתוני זיהוי פנים וקול"
  Pop $DeleteUserData
  nsDialogs::Show
FunctionEnd

Function un.DataLeave
  ${NSD_GetState} $DeleteUserData $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $DeleteUserData "1"
  ${Else}
    StrCpy $DeleteUserData "0"
  ${EndIf}
FunctionEnd

!macro customUnInstall
  ${If} $DeleteUserData == "1"
    RMDir /r "$APPDATA\GitAssistant"
    RMDir /r "$APPDATA\Git"
  ${EndIf}
!macroend
