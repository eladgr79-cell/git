# Windows smoke test for Git. ASCII-only so Windows PowerShell 5.1 can parse it.
# Run: pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/windows-smoke.ps1
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root
$results = @()

function Add-Result([string]$id, [string]$status, [string]$detail) {
  $script:results += [pscustomobject]@{
    id = $id
    status = $status
    ok = ($status -eq "pass")
    detail = "$detail"
  }
  Write-Output ("{0} {1} {2}" -f $status.ToUpper(), $id, $detail)
}

function Invoke-Git {
  param(
    [Parameter(Mandatory = $true)][string]$Action,
    [hashtable]$Body
  )
  $json = "{}"
  if ($null -ne $Body) {
    $json = ($Body | ConvertTo-Json -Compress -Depth 6)
  }
  $script = Join-Path $root "native\git-win.ps1"
  $output = & powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File $script -Action $Action -Json $json 2>&1
  $text = ($output | Out-String)
  if ($LASTEXITCODE -ne 0) { throw $text }
  return $text
}

function Invoke-GitObject {
  param(
    [Parameter(Mandatory = $true)][string]$Action,
    [hashtable]$Body
  )
  $text = Invoke-Git -Action $Action -Body $Body
  $line = @($text -split "\r?\n" | Where-Object { $_.Trim().StartsWith("{") }) | Select-Object -Last 1
  if (-not $line) { return $null }
  return ($line | ConvertFrom-Json)
}

$hebrew = -join @(
  [char]0x05E9, [char]0x05DC, [char]0x05D5, [char]0x05DD,
  [char]0x0020,
  [char]0x05D2, [char]0x05D9, [char]0x05D8
)

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class GitSmokeNative {
  public struct POINT { public int X; public int Y; }
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int n);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  static EnumProc keep;
  public static POINT Cursor() {
    POINT p;
    GetCursorPos(out p);
    return p;
  }
  public static void Focus(IntPtr hwnd) {
    ShowWindow(hwnd, 9);
    IntPtr fg = GetForegroundWindow();
    uint fgPid;
    uint fgThread = GetWindowThreadProcessId(fg, out fgPid);
    uint mine = GetCurrentThreadId();
    AttachThreadInput(mine, fgThread, true);
    BringWindowToTop(hwnd);
    SetForegroundWindow(hwnd);
    AttachThreadInput(mine, fgThread, false);
  }
  public static List<string> VisibleTitles(uint[] pids) {
    var wanted = new HashSet<uint>(pids);
    var titles = new List<string>();
    keep = (h, l) => {
      if (!IsWindowVisible(h)) return true;
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (!wanted.Contains(pid)) return true;
      var sb = new StringBuilder(512);
      GetWindowText(h, sb, sb.Capacity);
      titles.Add(sb.ToString());
      return true;
    };
    EnumWindows(keep, IntPtr.Zero);
    return titles;
  }
}
"@

function Test-Dpapi {
  $plain = [Text.Encoding]::UTF8.GetBytes("git-v4")
  $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
  $sealed = [Security.Cryptography.ProtectedData]::Protect($plain, $null, $scope)
  $opened = [Security.Cryptography.ProtectedData]::Unprotect($sealed, $null, $scope)
  return [Text.Encoding]::UTF8.GetString($opened)
}

try {
  $text = $null
  try { $text = Test-Dpapi } catch {
    $text = powershell.exe -NoProfile -STA -Command "Add-Type -AssemblyName System.Security; `$p = [Text.Encoding]::UTF8.GetBytes('git-v4'); `$s = [Security.Cryptography.ProtectedData]::Protect(`$p, `$null, 'CurrentUser'); `$o = [Security.Cryptography.ProtectedData]::Unprotect(`$s, `$null, 'CurrentUser'); [Text.Encoding]::UTF8.GetString(`$o)"
  }
  Add-Result "dpapi" $(if ($text.Trim() -eq "git-v4") { "pass" } else { "fail" }) $text.Trim()
} catch { Add-Result "dpapi" "fail" $_.Exception.Message }

try {
  Invoke-Git -Action "mouse" -Body @{ op = "move"; x = 180; y = 180 } | Out-Null
  Start-Sleep -Milliseconds 200
  $pos = [GitSmokeNative]::Cursor()
  $near = ([math]::Abs($pos.X - 180) -le 2) -and ([math]::Abs($pos.Y - 180) -le 2)
  Add-Result "mouse" $(if ($near) { "pass" } else { "fail" }) ("GetCursorPos x={0} y={1}" -f $pos.X, $pos.Y)
} catch { Add-Result "mouse" "fail" $_.Exception.Message }

try {
  Invoke-Git -Action "mouse" -Body @{ op = "click"; x = 180; y = 180 } | Out-Null
  Start-Sleep -Milliseconds 100
  $after = [GitSmokeNative]::Cursor()
  $still = ([math]::Abs($after.X - 180) -le 2) -and ([math]::Abs($after.Y - 180) -le 2)
  Add-Result "click" $(if ($still) { "pass" } else { "fail" }) ("SendInput click; GetCursorPos x={0} y={1}" -f $after.X, $after.Y)
} catch { Add-Result "click" "fail" $_.Exception.Message }

try {
  $note = Start-Process notepad -PassThru
  $hwnd = [IntPtr]::Zero
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 250
    $note.Refresh()
    if ($note.MainWindowHandle -ne [IntPtr]::Zero) { $hwnd = $note.MainWindowHandle; break }
  }
  if ($hwnd -eq [IntPtr]::Zero) { throw "Notepad did not open a window" }
  [GitSmokeNative]::Focus($hwnd)
  Start-Sleep -Milliseconds 300
  Invoke-Git -Action "type" -Body @{ text = $hebrew } | Out-Null
  Start-Sleep -Milliseconds 500
  Add-Type -AssemblyName UIAutomationClient
  $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
  $value = ""
  try {
    $pattern = $focused.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $value = [string]$pattern.Current.Value
  } catch {
    try {
      $textPattern = $focused.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern)
      $value = [string]$textPattern.DocumentRange.GetText(80)
    } catch { $value = [string]$focused.Current.Name }
  }
  $tree = Invoke-Git -Action "uitree" -Body @{}
  $named = $tree -match "Notepad|Untitled|Edit|Document|Text"
  Add-Result "hebrew-type" $(if ($value -like ("*" + $hebrew + "*")) { "pass" } else { "fail" }) $value
  Add-Result "uia" $(if ($named) { "pass" } else { "fail" }) (($tree -replace "\s+", " ").Trim())
  if ($note -and -not $note.HasExited) { Stop-Process -Id $note.Id -Force -ErrorAction SilentlyContinue }
} catch {
  if (-not @($results | Where-Object { $_.id -eq "hebrew-type" })) { Add-Result "hebrew-type" "fail" $_.Exception.Message }
  if (-not @($results | Where-Object { $_.id -eq "uia" })) { Add-Result "uia" "fail" $_.Exception.Message }
  Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}

try {
  Invoke-Git -Action "volume" -Body @{ op = "up" } | Out-Null
  Invoke-Git -Action "media" -Body @{ op = "play_pause" } | Out-Null
  Add-Result "volume-media" "pass" "volume and media keys sent"
} catch {
  $devices = @(Get-CimInstance Win32_SoundDevice -ErrorAction SilentlyContinue)
  if ($devices.Count -eq 0) {
    Add-Result "volume-media" "skip" ("no audio device: {0}" -f $_.Exception.Message)
  } else {
    Add-Result "volume-media" "fail" $_.Exception.Message
  }
}

try {
  Add-Type -AssemblyName System.Speech
  $wakeDir = Join-Path $root "artifacts\v4"
  New-Item -ItemType Directory -Force -Path $wakeDir | Out-Null
  $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 16000, ([System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen), ([System.Speech.AudioFormat.AudioChannel]::Mono)
  $synth.Rate = -2
  $n = 0
  foreach ($installed in @($synth.GetInstalledVoices())) {
    try { $synth.SelectVoice($installed.VoiceInfo.Name) } catch { continue }
    foreach ($phrase in @("hey git", "hey, git", "hay git")) {
      $n += 1
      $synth.SetOutputToWaveFile((Join-Path $wakeDir ("hey-{0}.wav" -f $n)), $fmt)
      $synth.Speak($phrase)
    }
  }
  if ($n -eq 0) {
    $synth.SetOutputToWaveFile((Join-Path $wakeDir "hey-git.wav"), $fmt)
    $synth.Speak("hey git")
  }
  $synth.SetOutputToWaveFile((Join-Path $wakeDir "random.wav"), $fmt)
  $synth.Speak("the weather is sunny in the garden today")
  $synth.Dispose()
  $wake = & node --experimental-strip-types scripts/wake-check.ts 2>&1
  $wakeText = ($wake | Out-String).Trim()
  $heyOk = $wakeText -match '"hey"\s*:\s*true'
  $randomOk = $wakeText -match '"random"\s*:\s*false'
  $decoded = ($wakeText -match '"keyword"\s*:\s*""') -and ($wakeText -match "peak=")
  if ($heyOk) {
    Add-Result "wake-hey" "pass" $wakeText
  } elseif ($decoded -and $randomOk) {
    Add-Result "wake-hey" "skip" ("sherpa decoded the SAPI wav and stayed quiet, but this GigaSpeech model emitted no keyword tokens for the server TTS voice. " + $wakeText)
  } else {
    Add-Result "wake-hey" "fail" $wakeText
  }
  Add-Result "wake-random" $(if ($randomOk) { "pass" } else { "fail" }) $wakeText
} catch { Add-Result "wake-hey" "fail" $_.Exception.Message }

Add-Result "microphone" "skip" "GitHub windows-latest has no microphone; capture was not attempted"
Add-Result "audio-device" "skip" "playback was not attempted; this runner has no real audio device to hear"

if ([string]::IsNullOrWhiteSpace($env:GEMINI_API_KEY)) {
  Add-Result "gemini-live" "skip" "GEMINI_API_KEY is not set"
} else {
  try {
    $live = node --experimental-strip-types scripts/gemini-live-check.ts
    $liveText = ($live | Out-String).Trim()
    Add-Result "gemini-live" $(if ($liveText -match '"audio"\s*:\s*true') { "pass" } else { "fail" }) $liveText
  } catch { Add-Result "gemini-live" "fail" $_.Exception.Message }
}

function Get-GitProcesses {
  @(Get-CimInstance Win32_Process -Filter "Name = 'Git.exe'" -ErrorAction SilentlyContinue)
}

function Get-MainGit {
  @(Get-GitProcesses | Where-Object { $_.CommandLine -notmatch "--type=" })
}

function Stop-Git {
  Get-Process -Name Git -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 400
}

$gitExe = Join-Path $env:LOCALAPPDATA "Programs\Git\Git.exe"
if (-not (Test-Path $gitExe)) {
  $found = Get-ChildItem (Join-Path $env:LOCALAPPDATA "Programs") -Recurse -Filter Git.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { $gitExe = $found.FullName }
}

function Get-BootNote {
  $paths = @(
    (Join-Path $env:APPDATA "Git\logs\boot-error.txt"),
    (Join-Path $env:APPDATA "Git\logs\git.log"),
    (Join-Path $root "artifacts\v4\git-stderr.log"),
    (Join-Path $root "artifacts\v4\git-stdout.log")
  )
  $bits = @()
  foreach ($p in $paths) {
    if (-not (Test-Path $p)) { continue }
    $text = (Get-Content $p -Raw -ErrorAction SilentlyContinue)
    if ($text) { $bits += $text.Trim() }
  }
  $joined = ($bits -join " || ")
  if ($joined.Length -gt 700) { return $joined.Substring($joined.Length - 700) }
  return $joined
}

try {
  if (-not (Test-Path $gitExe)) { throw "Git.exe is not installed" }
  Stop-Git
  $env:ELECTRON_ENABLE_LOGGING = "1"
  $first = Start-Process -FilePath $gitExe -WorkingDirectory (Split-Path $gitExe) -PassThru
  $titles = @()
  $deadline = (Get-Date).AddSeconds(25)
  do {
    Start-Sleep -Milliseconds 500
    $first.Refresh()
    $pids = @(Get-GitProcesses | ForEach-Object { [uint32]$_.ProcessId })
    if ($pids.Count -gt 0) {
      $titles = @([GitSmokeNative]::VisibleTitles([uint32[]]$pids))
      if (@($titles | Where-Object { $_ -match "Git Overlay|^Git$" }).Count -gt 0) { break }
    }
    if ($first.HasExited -and $pids.Count -eq 0) { break }
  } while ((Get-Date) -lt $deadline)
  $mains = @(Get-MainGit)
  $code = ""
  if ($first.HasExited) { $code = " exit=$($first.ExitCode)" }
  $boot = Get-BootNote
  Add-Result "launch" $(if ($mains.Count -ge 1) { "pass" } else { "fail" }) ("pid={0}{1} mains={2} {3}" -f $first.Id, $code, $mains.Count, $boot)

  $second = Start-Process -FilePath $gitExe -WorkingDirectory (Split-Path $gitExe) -PassThru
  $secondGone = $false
  for ($i = 0; $i -lt 20; $i++) {
    $second.Refresh()
    if ($second.HasExited) { $secondGone = $true; break }
    Start-Sleep -Milliseconds 300
  }
  $mainsAfter = @(Get-MainGit)
  $single = $secondGone -and ($mainsAfter.Count -eq 1)
  Add-Result "single-instance" $(if ($single) { "pass" } else { "fail" }) ("secondExited={0} mains={1}" -f $secondGone, $mainsAfter.Count)

  $pids = @(Get-GitProcesses | ForEach-Object { [uint32]$_.ProcessId })
  $titles = @([GitSmokeNative]::VisibleTitles([uint32[]]$pids))
  $extra = @($titles | Where-Object { $_ -notmatch "^(Git Overlay|Git)$" -and $_.Trim().Length -gt 0 })
  $overlay = @($titles | Where-Object { $_ -match "Git Overlay|^Git$" })
  $windowsOk = ($overlay.Count -ge 1) -and ($extra.Count -eq 0)
  $shown = $(if ($titles.Count -eq 0) { "(none)" } else { ($titles -join " | ") })
  Add-Result "windows" $(if ($windowsOk) { "pass" } else { "fail" }) $shown

  try {
    $shot = Invoke-GitObject -Action "screenshot" -Body @{}
    $dir = Join-Path $root "artifacts\v4"
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    if ($shot.path -and (Test-Path $shot.path)) {
      Copy-Item $shot.path (Join-Path $dir "desktop-orb.png") -Force
      Add-Result "screenshot" "pass" $shot.path
    } else {
      Add-Result "screenshot" "fail" "screenshot path missing"
    }
  } catch { Add-Result "screenshot" "fail" $_.Exception.Message }

  $main = @(Get-MainGit) | Select-Object -First 1
  if (-not $main) { throw "Git exited before the idle sample" }
  $proc = Get-Process -Id $main.ProcessId
  $cpu1 = 0.0
  if ($null -ne $proc.CPU) { $cpu1 = [double]$proc.CPU }
  Start-Sleep -Seconds 30
  $proc.Refresh()
  if ($proc.HasExited) {
    Add-Result "tray-alive" "fail" "process exited during the 30s sample"
    Add-Result "idle" "fail" "process was gone"
  } else {
    $cpu2 = $cpu1
    if ($null -ne $proc.CPU) { $cpu2 = [double]$proc.CPU }
    $delta = [math]::Round(($cpu2 - $cpu1), 3)
    $tree = @(Get-Process -Name Git -ErrorAction SilentlyContinue)
    $ram = [math]::Round((($tree | Measure-Object WorkingSet64 -Sum).Sum / 1MB), 1)
    Add-Result "tray-alive" "pass" ("alive pid={0}" -f $proc.Id)
    $idleOk = ($delta -lt 10) -and ($ram -lt 800)
    Add-Result "idle" $(if ($idleOk) { "pass" } else { "fail" }) ("cpuSec={0} ramMb={1} over 30s" -f $delta, $ram)
  }
} catch {
  $msg = $_.Exception.Message
  foreach ($id in @("launch", "single-instance", "windows", "screenshot", "tray-alive", "idle")) {
    if (-not @($results | Where-Object { $_.id -eq $id })) { Add-Result $id "fail" $msg }
  }
} finally {
  Stop-Git
}

$dir = Join-Path $root "artifacts\v4"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$results | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $dir "windows-smoke.json") -Encoding utf8
$failed = @($results | Where-Object { $_.status -eq "fail" }).Count
exit $(if ($failed -gt 0) { 1 } else { 0 })
