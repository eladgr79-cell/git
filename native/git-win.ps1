param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("status", "screenshot", "volume", "media", "window", "mouse", "key", "type", "notify", "bounds", "clipboard", "brightness", "uia", "uitree")]
  [string]$Action,
  [string]$Json = ""
)

$ErrorActionPreference = "Stop"
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
$raw = $Json
if ([string]::IsNullOrWhiteSpace($raw)) { $raw = [Console]::In.ReadToEnd() }
$payload = $null
if ($raw.Trim().Length -gt 0) { $payload = $raw | ConvertFrom-Json }

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class GitInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(int dwFlags, int dx, int dy, int dwData, int dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  public const int LEFTDOWN = 0x0002;
  public const int LEFTUP = 0x0004;
  public const int RIGHTDOWN = 0x0008;
  public const int RIGHTUP = 0x0010;
  public const int WHEEL = 0x0800;
  public const uint KEYUP = 0x0002;
}
"@

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class GitText {
  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT {
    public ushort wVk;
    public ushort wScan;
    public uint dwFlags;
    public uint time;
    public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT {
    public int dx;
    public int dy;
    public uint mouseData;
    public uint dwFlags;
    public uint time;
    public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Explicit)]
  public struct INPUTUNION {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT {
    public uint type;
    public INPUTUNION u;
  }
  [DllImport("user32.dll", SetLastError = true)]
  public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
  [DllImport("user32.dll")]
  public static extern int GetSystemMetrics(int nIndex);
  public const uint MOUSEEVENTF_MOVE = 0x0001;
  public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
  public const uint MOUSEEVENTF_LEFTUP = 0x0004;
  public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
  public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
  public const uint MOUSEEVENTF_WHEEL = 0x0800;
  public const uint MOUSEEVENTF_ABSOLUTE = 0x8000;
  public const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
  public static uint SendMouse(int x, int y, uint flags, int wheel) {
    int vx = GetSystemMetrics(76);
    int vy = GetSystemMetrics(77);
    int vw = GetSystemMetrics(78);
    int vh = GetSystemMetrics(79);
    if (vw < 2) vw = 2;
    if (vh < 2) vh = 2;
    var input = new INPUT();
    input.type = 0;
    input.u.mi.dx = (int)Math.Round((x - vx) * 65535.0 / (vw - 1));
    input.u.mi.dy = (int)Math.Round((y - vy) * 65535.0 / (vh - 1));
    input.u.mi.mouseData = unchecked((uint)wheel);
    input.u.mi.dwFlags = flags | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
    var sent = SendInput(1, new INPUT[] { input }, Marshal.SizeOf(typeof(INPUT)));
    if (sent != 1) {
      throw new System.Exception("SendInput failed size=" + Marshal.SizeOf(typeof(INPUT)) + " err=" + Marshal.GetLastWin32Error());
    }
    return sent;
  }
  public static void Type(string text) {
    var inputs = new INPUT[text.Length * 2];
    for (int i = 0; i < text.Length; i++) {
      ushort ch = text[i];
      inputs[i * 2].type = 1;
      inputs[i * 2].u.ki.wScan = ch;
      inputs[i * 2].u.ki.dwFlags = 0x0004;
      inputs[i * 2 + 1].type = 1;
      inputs[i * 2 + 1].u.ki.wScan = ch;
      inputs[i * 2 + 1].u.ki.dwFlags = 0x0004 | 0x0002;
    }
    SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
  }
}
"@

function Emit($obj) {
  Write-Output ($obj | ConvertTo-Json -Compress)
}

function Tap([byte]$vk) {
  [GitInput]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)
  [GitInput]::keybd_event($vk, 0, [GitInput]::KEYUP, [UIntPtr]::Zero)
}

function KeyCode([string]$name) {
  $map = @{
    enter = 0x0D; return = 0x0D; escape = 0x1B; tab = 0x09; space = 0x20
    backspace = 0x08; delete = 0x2E; up = 0x26; down = 0x28; left = 0x25; right = 0x27
    home = 0x24; end = 0x23; pageup = 0x21; pagedown = 0x22
    ctrl = 0x11; alt = 0x12; shift = 0x10; win = 0x5B
    volumeup = 0xAF; volumedown = 0xAE; volumemute = 0xAD
    mediaplay = 0xB3; medianext = 0xB0; mediaprev = 0xB1; printscreen = 0x2C
  }
  if ($map.ContainsKey($name)) { return [byte]$map[$name] }
  if ($name -match '^f([1-9]|1[0-2])$') { return [byte](0x70 + [int]$Matches[1] - 1) }
  if ($name -match '^[a-z]$') { return [byte][char]$name.ToUpper() }
  if ($name -match '^[0-9]$') { return [byte][char]$name }
  return $null
}

switch ($Action) {
  "bounds" {
    Add-Type -AssemblyName System.Windows.Forms
    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
    Emit @{ left = $b.X; top = $b.Y; width = $b.Width; height = $b.Height }
  }
  "status" {
    $os = Get-CimInstance Win32_OperatingSystem
    $cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
    $total = [math]::Round($os.TotalVisibleMemorySize / 1024)
    $free = [math]::Round($os.FreePhysicalMemory / 1024)
    $used = 0
    if ($total -gt 0) { $used = [math]::Round((($total - $free) / $total) * 100) }
    $bat = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
    $battery = $null
    $charging = $null
    if ($bat) {
      $battery = [int]$bat.EstimatedChargeRemaining
      $charging = $bat.BatteryStatus -eq 2
    }
    $disks = @()
    Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {
      $disks += @{ name = $_.DeviceID.TrimEnd(":"); freeGb = [math]::Round($_.FreeSpace / 1GB); totalGb = [math]::Round($_.Size / 1GB) }
    }
    Emit @{ cpu = [int]$cpu; ramUsedPct = [int]$used; ramTotalMb = [int]$total; batteryPct = $battery; charging = $charging; disks = $disks }
  }
  "screenshot" {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
    $max = 1280
    $out = $bmp
    if ($bmp.Width -gt $max) {
      $h = [int]($bmp.Height * ($max / $bmp.Width))
      $out = New-Object System.Drawing.Bitmap $bmp, $max, $h
    }
    $path = Join-Path $env:TEMP ("git-shot-" + [guid]::NewGuid().ToString() + ".png")
    $out.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose()
    $bmp.Dispose()
    if ($out -ne $bmp) { $out.Dispose() }
    Emit @{ ok = $true; path = $path; left = $b.X; top = $b.Y; width = $b.Width; height = $b.Height }
  }
  "volume" {
    $op = [string]$payload.op
    if ($op -eq "up") { Tap 0xAF; Tap 0xAF }
    elseif ($op -eq "down") { Tap 0xAE; Tap 0xAE }
    elseif ($op -eq "mute" -or $op -eq "unmute") { Tap 0xAD }
    elseif ($op -eq "set") {
      $level = [math]::Max(0, [math]::Min(100, [int]$payload.level)) / 100.0
      # Key taps cannot set an absolute level. The COM path is best-effort.
      Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr pNotify);
  int UnregisterControlChangeNotify(IntPtr pNotify);
  int GetChannelCount(out int pnChannelCount);
  int SetMasterVolumeLevel(float fLevelDB, Guid pguidEventContext);
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int GetMasterVolumeLevel(out float pfLevelDB);
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int SetChannelVolumeLevel(uint nChannel, float fLevelDB, Guid pguidEventContext);
  int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, Guid pguidEventContext);
  int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
  int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int NotImpl1(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
public class GitVolume {
  public static void Set(float level) {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice device;
    enumerator.GetDefaultAudioEndpoint(0, 1, out device);
    Guid iid = typeof(IAudioEndpointVolume).GUID;
    object obj;
    device.Activate(ref iid, 23, IntPtr.Zero, out obj);
    ((IAudioEndpointVolume)obj).SetMasterVolumeLevelScalar(level, Guid.Empty);
  }
}
"@
      [GitVolume]::Set([single]$level)
    }
    Emit @{ ok = $true; detail = $op }
  }
  "media" {
    $op = [string]$payload.op
    if ($op -eq "play_pause") { Tap 0xB3 }
    elseif ($op -eq "next") { Tap 0xB0 }
    elseif ($op -eq "previous") { Tap 0xB1 }
    else { throw "bad media op" }
    Emit @{ ok = $true; detail = $op }
  }
  "window" {
    $op = [string]$payload.op
    if ($op -eq "show_desktop") {
      [GitInput]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero)
      Tap 0x44
      [GitInput]::keybd_event(0x5B, 0, [GitInput]::KEYUP, [UIntPtr]::Zero)
    }
    elseif ($op -eq "switch") { [GitInput]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); Tap 0x09; [GitInput]::keybd_event(0x12, 0, [GitInput]::KEYUP, [UIntPtr]::Zero) }
    elseif ($op -eq "snap_left" -or $op -eq "snap_right") {
      $vk = $(if ($op -eq "snap_left") { 0x25 } else { 0x27 })
      [GitInput]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero)
      Tap ([byte]$vk)
      [GitInput]::keybd_event(0x5B, 0, [GitInput]::KEYUP, [UIntPtr]::Zero)
    }
    else {
      $hwnd = [GitInput]::GetForegroundWindow()
      $cmd = 6
      if ($op -eq "maximize") { $cmd = 3 }
      elseif ($op -eq "restore") { $cmd = 9 }
      elseif ($op -eq "minimize") { $cmd = 6 }
      else { throw "bad window op" }
      [GitInput]::ShowWindow($hwnd, $cmd) | Out-Null
    }
    Emit @{ ok = $true; detail = $op }
  }
  "mouse" {
    $op = [string]$payload.op
    $x = [int]$payload.x
    $y = [int]$payload.y
    if ($x -lt -8000 -or $x -gt 20000 -or $y -lt -8000 -or $y -gt 20000) { throw "bad point" }
    if ($op -eq "scroll") {
      $amount = [int]$payload.amount
      if ($amount -gt 20) { $amount = 20 }
      if ($amount -lt -20) { $amount = -20 }
      [GitText]::SendMouse($x, $y, [GitText]::MOUSEEVENTF_WHEEL, $amount * 120) | Out-Null
    } elseif ($op -eq "move") {
      [GitText]::SendMouse($x, $y, [GitText]::MOUSEEVENTF_MOVE, 0) | Out-Null
    } elseif ($op -eq "click" -or $op -eq "double" -or $op -eq "right") {
      $times = $(if ($op -eq "double") { 2 } else { 1 })
      $down = $(if ($op -eq "right") { [GitText]::MOUSEEVENTF_RIGHTDOWN } else { [GitText]::MOUSEEVENTF_LEFTDOWN })
      $up = $(if ($op -eq "right") { [GitText]::MOUSEEVENTF_RIGHTUP } else { [GitText]::MOUSEEVENTF_LEFTUP })
      [GitText]::SendMouse($x, $y, [GitText]::MOUSEEVENTF_MOVE, 0) | Out-Null
      Start-Sleep -Milliseconds 30
      for ($i = 0; $i -lt $times; $i++) {
        [GitText]::SendMouse($x, $y, ([uint32]$down -bor [GitText]::MOUSEEVENTF_MOVE), 0) | Out-Null
        [GitText]::SendMouse($x, $y, ([uint32]$up -bor [GitText]::MOUSEEVENTF_MOVE), 0) | Out-Null
      }
    } elseif ($op -eq "drag") {
      $x2 = [int]$payload.x2
      $y2 = [int]$payload.y2
      if ($x2 -lt -8000 -or $x2 -gt 20000 -or $y2 -lt -8000 -or $y2 -gt 20000) { throw "bad point" }
      [GitText]::SendMouse($x, $y, ([GitText]::MOUSEEVENTF_MOVE -bor [GitText]::MOUSEEVENTF_LEFTDOWN), 0) | Out-Null
      Start-Sleep -Milliseconds 30
      [GitText]::SendMouse($x2, $y2, ([GitText]::MOUSEEVENTF_MOVE -bor [GitText]::MOUSEEVENTF_LEFTUP), 0) | Out-Null
    } else { throw "bad mouse op" }
    Emit @{ ok = $true; detail = $op; sent = 1 }
  }
  "key" {
    $mods = @()
    $main = @()
    foreach ($name in @($payload.keys)) {
      $code = KeyCode ([string]$name)
      if ($null -eq $code) { throw "bad key" }
      if ($name -in @("ctrl", "alt", "shift", "win")) { $mods += $code } else { $main += $code }
    }
    foreach ($code in $mods) { [GitInput]::keybd_event($code, 0, 0, [UIntPtr]::Zero) }
    foreach ($code in $main) { Tap $code }
    [array]::Reverse($mods)
    foreach ($code in $mods) { [GitInput]::keybd_event($code, 0, [GitInput]::KEYUP, [UIntPtr]::Zero) }
    Emit @{ ok = $true }
  }
  "type" {
    $text = [string]$payload.text
    if ($text.Length -gt 2000) { throw "too long" }
    [GitText]::Type($text)
    Emit @{ ok = $true; detail = "unicode" }
  }
  "uia" {
    Add-Type -AssemblyName UIAutomationClient
    $name = [string]$payload.name
    if ($name.Length -lt 1 -or $name.Length -gt 80) { throw "bad name" }
    $root = [System.Windows.Automation.AutomationElement]::FocusedElement
    if (-not $root) { $root = [System.Windows.Automation.AutomationElement]::RootElement }
    $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $name)
    $el = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
    if (-not $el) { Emit @{ ok = $false; detail = "missing" }; break }
    $clicked = $false
    try {
      $pattern = $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
      $pattern.Invoke()
      $clicked = $true
    } catch { $clicked = $false }
    if (-not $clicked) {
      $rect = $el.Current.BoundingRectangle
      $x = [int]($rect.X + ($rect.Width / 2))
      $y = [int]($rect.Y + ($rect.Height / 2))
      [GitInput]::SetCursorPos($x, $y) | Out-Null
      [GitInput]::mouse_event([GitInput]::LEFTDOWN, 0, 0, 0, 0)
      [GitInput]::mouse_event([GitInput]::LEFTUP, 0, 0, 0, 0)
    }
    Emit @{ ok = $true; detail = $name }
  }
  "uitree" {
    Add-Type -AssemblyName UIAutomationClient
    $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
    if (-not $focused) { Emit @{ ok = $true; tree = "" }; break }
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $root = $focused
    while ($true) {
      $parent = $walker.GetParent($root)
      if (-not $parent) { break }
      if ($parent.Equals([System.Windows.Automation.AutomationElement]::RootElement)) { break }
      $root = $parent
    }
    $lines = New-Object System.Collections.Generic.List[string]
    function Walk($el, $depth) {
      if ($depth -gt 5 -or $script:lines.Count -ge 80) { return }
      $label = [string]$el.Current.Name
      if ($label) { $script:lines.Add(("  " * $depth) + $el.Current.ControlType.ProgrammaticName + " " + $label) }
      $child = $script:walker.GetFirstChild($el)
      while ($child) {
        Walk $child ($depth + 1)
        $child = $script:walker.GetNextSibling($child)
      }
    }
    Walk $root 0
    Emit @{ ok = $true; tree = ($lines -join "`n") }
  }
  "clipboard" {
    Add-Type -AssemblyName System.Windows.Forms
    if ([string]$payload.action -eq "write") {
      [System.Windows.Forms.Clipboard]::SetText([string]$payload.text)
      Emit @{ ok = $true; detail = "write" }
    } else {
      $text = ""
      try { $text = [System.Windows.Forms.Clipboard]::GetText() } catch {}
      Emit @{ ok = $true; detail = "read"; text = $text }
    }
  }
  "brightness" {
    $level = [math]::Max(0, [math]::Min(100, [int]$payload.level))
    $monitor = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $monitor) { throw "no brightness device" }
    $monitor.WmiSetBrightness(1, $level)
    Emit @{ ok = $true; detail = "$level" }
  }
  "notify" {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $n = New-Object System.Windows.Forms.NotifyIcon
    $n.Icon = [System.Drawing.SystemIcons]::Information
    $n.Visible = $true
    $n.ShowBalloonTip(4000, [string]$payload.title, [string]$payload.body, [System.Windows.Forms.ToolTipIcon]::Info)
    Start-Sleep -Seconds 2
    $n.Dispose()
    Emit @{ ok = $true }
  }
}
