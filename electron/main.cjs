const { app, BrowserWindow, ipcMain, shell, clipboard, Tray, Menu, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile, spawn } = require('node:child_process');

const isDev = !app.isPackaged;
let mainWindow;
let tray;
let isQuitting = false;

function createWindow() {
  const startHidden = process.argv.includes('--hidden');
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 760,
    minHeight: 560,
    show: !startHidden,
    title: 'GIT',
    backgroundColor: '#090b10',
    vibrancy: 'under-window',
    titleBarStyle: 'hiddenInset',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  if (isDev) {
    mainWindow.loadURL('http://127.0.0.1:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
  mainWindow.on('close', event => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  if (tray) return;
  tray = new Tray(nativeImage.createEmpty());
  tray.setToolTip('GIT - Personal AI');
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: 'פתח את GIT',
      click: () => {
        if (!mainWindow) createWindow();
        mainWindow.show();
        mainWindow.focus();
      }
    },
    { type: 'separator' },
    {
      label: 'יציאה',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]));
  tray.on('double-click', () => {
    if (!mainWindow) createWindow();
    mainWindow.show();
    mainWindow.focus();
  });
}

app.whenReady().then(() => {
  createWindow();
  createTray();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) app.quit();
});
app.on('before-quit', () => { isQuitting = true; });

const safeDataPath = () => path.join(app.getPath('userData'), 'git-secure.json');
const memoryDataPath = () => path.join(app.getPath('userData'), 'git-memory.json');
const auditDataPath = () => path.join(app.getPath('userData'), 'git-audit.json');
const hasSecureKeyStorage = safeStorage => {
  if (!safeStorage.isEncryptionAvailable()) return false;
  if (process.platform !== 'linux') return true;
  return !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend());
};
const readStore = () => {
  try { return JSON.parse(fs.readFileSync(safeDataPath(), 'utf8')); } catch { return {}; }
};
const writeStore = data => fs.writeFileSync(safeDataPath(), JSON.stringify(data, null, 2), { mode: 0o600 });
const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
};
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
const appendAudit = entry => {
  const log = readJson(auditDataPath(), []);
  log.push({ at: new Date().toISOString(), ...entry });
  writeJson(auditDataPath(), log.slice(-500));
};

const audioVolumeSource = `
using System;
using System.Runtime.InteropServices;

namespace GIT {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
  class MMDeviceEnumeratorComObject {}

  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
  interface IMMDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
  }

  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("D666063F-1587-4E43-81F1-B948E807363F")]
  interface IMMDevice {
    [PreserveSig] int Activate(ref Guid interfaceId, int classContext, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object instance);
  }

  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
  interface IAudioEndpointVolume {
    [PreserveSig] int RegisterControlChangeNotify(IntPtr notification);
    [PreserveSig] int UnregisterControlChangeNotify(IntPtr notification);
    [PreserveSig] int GetChannelCount(out uint channelCount);
    [PreserveSig] int SetMasterVolumeLevel(float level, ref Guid eventContext);
    [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid eventContext);
    [PreserveSig] int GetMasterVolumeLevel(out float level);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
  }

  public static class AudioEndpointVolume {
    static IAudioEndpointVolume GetDefault() {
      var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
      IMMDevice endpoint;
      Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 0, out endpoint));
      var interfaceId = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
      object instance;
      Marshal.ThrowExceptionForHR(endpoint.Activate(ref interfaceId, 23, IntPtr.Zero, out instance));
      return (IAudioEndpointVolume)instance;
    }

    public static float Get() {
      float level;
      Marshal.ThrowExceptionForHR(GetDefault().GetMasterVolumeLevelScalar(out level));
      return level;
    }

    public static float Set(float level) {
      level = Math.Max(0, Math.Min(1, level));
      var eventContext = Guid.Empty;
      Marshal.ThrowExceptionForHR(GetDefault().SetMasterVolumeLevelScalar(level, ref eventContext));
      return level;
    }
  }
}
`;

const getAudioVolume = async (value) => {
  if (process.platform !== 'win32') return null;
  const command = value === undefined
    ? '[GIT.AudioEndpointVolume]::Get()'
    : `[GIT.AudioEndpointVolume]::Set(${value})`;
  const script = `$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition @'\n${audioVolumeSource}\n'@\n[Console]::Out.WriteLine(${command})`;
  const output = await new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 10000, windowsHide: true }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout.trim());
    });
  });
  const level = Number(output);
  if (!Number.isFinite(level)) throw new Error('Windows החזירה ערך עוצמת קול לא תקין.');
  return Math.round(Math.max(0, Math.min(1, level)) * 100);
};

ipcMain.handle('config:get', () => {
  const store = readStore();
  return {
    configured: Boolean(store.apiKeyEncrypted),
    onboardingComplete: Boolean(store.onboardingComplete),
    language: store.language || 'he-IL',
    runAtStartup: app.getLoginItemSettings().openAtLogin
  };
});

ipcMain.handle('config:finish-onboarding', () => {
  const store = readStore();
  store.onboardingComplete = true;
  writeStore(store);
  return true;
});

ipcMain.handle('config:set-key', (_event, key) => {
  const crypto = require('electron');
  if (!key || typeof key !== 'string') throw new Error('API key is required');
  if (!hasSecureKeyStorage(crypto.safeStorage)) {
    throw new Error('אחסון מוצפן אינו זמין. הגדר מחזיק מפתחות של מערכת ההפעלה (כמו GNOME Keyring או KWallet) ונסה שוב.');
  }
  const encrypted = crypto.safeStorage.encryptString(key).toString('base64');
  const store = readStore();
  store.apiKeyEncrypted = encrypted;
  writeStore(store);
  return true;
});

ipcMain.handle('config:get-key', () => {
  const store = readStore();
  if (!store.apiKeyEncrypted) return '';
  const crypto = require('electron');
  if (!hasSecureKeyStorage(crypto.safeStorage)) {
    throw new Error('אחסון מפתח ה־API אינו זמין כרגע. בדוק את מחזיק המפתחות של המערכת ונסה שוב.');
  }
  const buffer = Buffer.from(store.apiKeyEncrypted, 'base64');
  try {
    return crypto.safeStorage.decryptString(buffer);
  } catch (error) {
    throw new Error('לא ניתן לפענח את מפתח ה־API השמור. פתח את ההגדרות ושמור מפתח חדש.', { cause: error });
  }
});

ipcMain.handle('config:set-language', (_event, language) => {
  const store = readStore();
  store.language = String(language).slice(0, 20);
  writeStore(store);
  return true;
});

ipcMain.handle('config:set-startup', (_event, enabled) => {
  if (process.platform === 'win32') {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
      args: ['--hidden']
    });
  }
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.handle('system:list-recent', () => {
  const roots = [
    app.getPath('downloads'),
    app.getPath('documents'),
    app.getPath('desktop'),
    app.getPath('pictures'),
    app.getPath('music'),
    app.getPath('videos')
  ];
  const items = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root, { withFileTypes: true }).slice(0, 12)) {
      const full = path.join(root, entry.name);
      const stat = fs.statSync(full);
      items.push({ name: entry.name, path: full, isDir: entry.isDirectory(), modified: stat.mtimeMs });
    }
  }
  return items.sort((a, b) => b.modified - a.modified).slice(0, 8);
});

ipcMain.handle('system:open', async (_event, target) => {
  if (typeof target !== 'string' || !target.trim()) throw new Error('Target is required');
  const resolved = target.startsWith('~') ? path.join(os.homedir(), target.slice(1)) : target;
  return shell.openPath(resolved);
});

ipcMain.handle('system:launch-app', async (_event, name) => {
  const allowed = {
    chrome: ['Google Chrome', 'chrome.exe'],
    edge: ['Microsoft Edge', 'msedge.exe'],
    notepad: ['Notepad', 'notepad.exe'],
    explorer: ['File Explorer', 'explorer.exe'],
    terminal: ['Terminal', 'wt.exe']
  };
  const key = String(name).toLowerCase();
  if (!allowed[key]) throw new Error('Application is not in the allowlist');
  const executable = process.platform === 'win32' ? allowed[key][1] : key;
  return await new Promise((resolve, reject) => {
    const child = spawn(executable, [], { detached: true, stdio: 'ignore', windowsHide: true });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve(true);
    });
  });
});

ipcMain.handle('system:clipboard', (_event, text) => {
  if (typeof text !== 'string') throw new Error('Clipboard text is required');
  clipboard.writeText(text);
  return true;
});

ipcMain.handle('system:set-volume', async (_event, value) => {
  const requested = Number(value);
  if (!Number.isFinite(requested)) throw new Error('Invalid volume level');
  if (process.platform !== 'win32') throw new Error('Volume control is available on Windows');
  return getAudioVolume(Math.round(Math.max(0, Math.min(100, requested))) / 100);
});
ipcMain.handle('system:get-volume', () => getAudioVolume());

ipcMain.handle('system:run-approved', async (_event, command) => {
  if (typeof command !== 'string') throw new Error('Command is required');
  const denied = /(^|[;&|]\s*)(format|diskpart|bcdedit|shutdown|restart|remove-item|rm\s+-|del\s+)/i;
  if (denied.test(command)) throw new Error('Dangerous command blocked');
  if (process.platform !== 'win32') throw new Error('Approved commands are supported on Windows');
  return await new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { timeout: 20000 }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: stdout.slice(0, 12000), stderr: stderr.slice(0, 12000) });
    });
  });
});

ipcMain.handle('memory:list', () => readJson(memoryDataPath(), { shortTerm: [], longTerm: [], preferences: {}, tasks: [] }));
ipcMain.handle('memory:save', (_event, memory) => {
  writeJson(memoryDataPath(), memory);
  appendAudit({ action: 'memory.save', level: 'read' });
  return true;
});
ipcMain.handle('memory:clear', () => {
  writeJson(memoryDataPath(), { shortTerm: [], longTerm: [], preferences: {}, tasks: [] });
  appendAudit({ action: 'memory.clear', level: 'sensitive' });
  return true;
});
ipcMain.handle('audit:list', () => readJson(auditDataPath(), []));

ipcMain.handle('screen:list-sources', async () => {
  const { desktopCapturer } = require('electron');
  appendAudit({ action: 'screen.sources.listed', level: 'read' });
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 1, height: 1 },
    fetchWindowIcons: false
  });
  return sources.map(({ id, name }) => ({ id, name }));
});

ipcMain.handle('screen:capture-source', async (_event, id) => {
  if (typeof id !== 'string' || !id.trim()) throw new Error('Screen source is required');
  const { desktopCapturer } = require('electron');
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 960, height: 540 },
    fetchWindowIcons: false
  });
  const source = sources.find(item => item.id === id);
  if (!source) throw new Error('The selected screen or window is no longer available.');
  appendAudit({ action: 'screen.capture.requested', level: 'sensitive' });
  return source.thumbnail.toDataURL();
});

ipcMain.handle('system:info', async () => {
  if (process.platform !== 'win32') {
    return { platform: process.platform, arch: process.arch, hostname: os.hostname(), cpus: os.cpus().length, memory: os.totalmem() };
  }
  const command = "$o=Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,FreePhysicalMemory,TotalVisibleMemorySize; $c=Get-CimInstance Win32_Processor | Select-Object Name,LoadPercentage; $d=Get-CimInstance Win32_LogicalDisk -Filter \"DriveType=3\" | Select-Object DeviceID,FreeSpace,Size; @{os=$o;cpu=$c;disks=$d}|ConvertTo-Json -Depth 4 -Compress";
  return await new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-Command', command], { timeout: 20000, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr.trim() || error.message));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error('Windows returned invalid system information.'));
      }
    });
  });
});

ipcMain.handle('computer:mouse', async (_event, action) => {
  if (process.platform !== 'win32') throw new Error('Mouse automation is available on Windows');
  const x = Number(action.x);
  const y = Number(action.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) throw new Error('Invalid mouse coordinates');
  const type = action.type === 'right' ? 'right' : action.type === 'double' ? 'double' : action.type === 'move' ? 'move' : 'left';
  appendAudit({ action: `computer.mouse.${type}`, level: type === 'move' ? 'normal' : 'sensitive', x, y });
  const downUp = type === 'right'
    ? '6,10'
    : type === 'double'
      ? '2,4;20;2,4'
      : '2,4';
  const script = `
$signature='[DllImport("user32.dll")] public static extern void SetCursorPos(int X,int Y); [DllImport("user32.dll")] public static extern void mouse_event(int dwFlags,int dx,int dy,int dwData,int dwExtraInfo);'
Add-Type -MemberDefinition $signature -Name GITMouse -Namespace GIT
[GIT.GITMouse]::SetCursorPos(${Math.round(x)},${Math.round(y)})
${type === 'move' ? '' : downUp.split(';').map(part => {
    if (part === '20') return 'Start-Sleep -Milliseconds 70';
    const [down, up] = part.split(',');
    return `[GIT.GITMouse]::mouse_event(${down},0,0,0,0);[GIT.GITMouse]::mouse_event(${up},0,0,0,0)`;
  }).join('\n')}
`;
  return await new Promise(resolve => execFile('powershell.exe', ['-NoProfile', '-Command', script], { timeout: 5000 }, error => resolve(!error)));
});

ipcMain.handle('computer:keyboard', async (_event, payload) => {
  if (process.platform !== 'win32') throw new Error('Keyboard automation is available on Windows');
  if (typeof payload.text !== 'string') throw new Error('Text is required');
  appendAudit({ action: 'computer.keyboard.type', level: 'sensitive', length: payload.text.length });
  const encoded = payload.text.replace(/'/g, "''");
  const script = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${encoded}')`;
  return await new Promise(resolve => execFile('powershell.exe', ['-NoProfile', '-Command', script], { timeout: 15000 }, error => resolve(!error)));
});
