# Windows smoke test for Git v4.
# Run on windows-latest: powershell -ExecutionPolicy Bypass -File scripts/windows-smoke.ps1
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root
$results = @()
function Add-Result($id, $ok, $detail) {
  $script:results += [pscustomobject]@{ id = $id; ok = [bool]$ok; detail = "$detail" }
  Write-Output ("{0} {1} {2}" -f $(if ($ok) {"PASS"} else {"FAIL"}), $id, $detail)
}
function Invoke-Git([string]$action, [string]$json) {
  $json | & powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File (Join-Path $root "native\git-win.ps1") -Action $action
}

# DPAPI
try {
  Add-Type -AssemblyName System.Security
  $plain = [Text.Encoding]::UTF8.GetBytes("git-v4")
  $sealed = [Security.Cryptography.ProtectedData]::Protect($plain, $null, "CurrentUser")
  $opened = [Security.Cryptography.ProtectedData]::Unprotect($sealed, $null, "CurrentUser")
  $text = [Text.Encoding]::UTF8.GetString($opened)
  Add-Result "dpapi" ($text -eq "git-v4") $text
} catch { Add-Result "dpapi" $false $_.Exception.Message }

# Mouse
try {
  Add-Type -AssemblyName System.Windows.Forms
  Invoke-Git "mouse" '{"op":"move","x":180,"y":180}' | Out-Null
  Start-Sleep -Milliseconds 200
  $pos = [System.Windows.Forms.Cursor]::Position
  Add-Result "mouse" ($pos.X -eq 180 -and $pos.Y -eq 180) ("x={0} y={1}" -f $pos.X, $pos.Y)
  Invoke-Git "mouse" '{"op":"click","x":180,"y":180}' | Out-Null
  Add-Result "click" $true "click sent"
} catch { Add-Result "mouse" $false $_.Exception.Message }

# Hebrew typing into Notepad, read back with UIA
try {
  $note = Start-Process notepad -PassThru
  Start-Sleep -Seconds 1
  Invoke-Git "type" '{"text":"שלום גיט"}' | Out-Null
  Start-Sleep -Milliseconds 400
  Add-Type -AssemblyName UIAutomationClient
  $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
  $value = ""
  try {
    $pattern = $focused.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $value = [string]$pattern.Current.Value
  } catch { $value = [string]$focused.Current.Name }
  $tree = Invoke-Git "uitree" "{}"
  Add-Result "hebrew-type" ($value -like "*שלום גיט*") $value
  Add-Result "uia" ($tree -match "Notepad|notepad|Untitled|ללא כותרת|Edit|Document") $tree
  if ($note -and -not $note.HasExited) { Stop-Process -Id $note.Id -Force }
} catch { Add-Result "hebrew-type" $false $_.Exception.Message }

# Volume and media keys should not throw
try {
  Invoke-Git "volume" '{"op":"up"}' | Out-Null
  Invoke-Git "media" '{"op":"play_pause"}' | Out-Null
  Add-Result "volume-media" $true "keys sent"
} catch { Add-Result "volume-media" $false $_.Exception.Message }

# Wake model
try {
  $wake = node --experimental-strip-types scripts/wake-check.ts
  Add-Result "wake-hey" ($wake -match '"hey":true') $wake
  Add-Result "wake-random" ($wake -match '"random":false') $wake
} catch { Add-Result "wake-hey" $false $_.Exception.Message }

if ($env:GEMINI_API_KEY) {
  try {
    $live = node --experimental-strip-types scripts/gemini-live-check.ts
    Add-Result "gemini-live" ($live -match '"audio":true') "audio returned"
  } catch { Add-Result "gemini-live" $false $_.Exception.Message }
} else {
  Add-Result "gemini-live" $false "GEMINI_API_KEY is not set"
}

# Tray and overlay, when the built app is present
$exe = Join-Path $root "artifacts\windows\Git-portable-v4.exe"
if (Test-Path $exe) {
  $env:GIT_SMOKE = "1"
  $proc = Start-Process $exe -PassThru
  Start-Sleep -Seconds 8
  $log = Join-Path $env:APPDATA "Git\logs\smoke-boot.json"
  if (Test-Path $log) {
    $boot = Get-Content $log -Raw | ConvertFrom-Json
    Add-Result "tray" ([bool]$boot.tray) "tray"
    $bottom = $boot.bounds.y -gt 200
    Add-Result "overlay" ($bottom -and $boot.bounds.width -gt 0) ("x={0} y={1}" -f $boot.bounds.x, $boot.bounds.y)
  } else { Add-Result "tray" $false "no smoke-boot.json" }
  if ($proc -and -not $proc.HasExited) {
    $cpu = (Get-Process -Id $proc.Id).CPU
    $mb = [math]::Round((Get-Process -Id $proc.Id).WorkingSet64 / 1MB)
    Add-Result "idle" ($mb -lt 400) ("cpuSec={0} ramMb={1}" -f $cpu, $mb)
    Stop-Process -Id $proc.Id -Force
  }
  Remove-Item Env:GIT_SMOKE
} else {
  Add-Result "tray" $false "Git-portable-v4.exe was not built in this checkout"
}

$dir = Join-Path $root "artifacts\v4"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$results | ConvertTo-Json | Set-Content (Join-Path $dir "windows-smoke.json") -Encoding utf8
$failed = @($results | Where-Object { -not $_.ok }).Count
exit $(if ($failed -gt 0) { 1 } else { 0 })
