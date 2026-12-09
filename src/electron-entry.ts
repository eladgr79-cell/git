import { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, screen } from "electron";
import fs from "node:fs";
import path from "node:path";
import { startGit, type Running } from "./main.js";
import { logDir, writeLog } from "./filelog.js";
import { consumeKeyHandoff } from "./key-seal.js";
import { defaultDataDir } from "./settings.js";
import type { IndicatorMode } from "./types.js";
import { visibleWindows, type ShellEvent } from "./window-policy.js";

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
if (process.env.GIT_SOFTWARE_GL === "1") {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("disable-gpu");
}

let running: Running | null = null;
let tray: Tray | null = null;
let overlay: BrowserWindow | null = null;
let mic: BrowserWindow | null = null;
let placed = false;
const allowed = new Set<BrowserWindow>();

function uiPack(marker: string, legacy: string): string {
  const built = path.join(process.cwd(), "ui-dist");
  if (fs.existsSync(path.join(built, marker))) return built;
  const packed = path.join(process.resourcesPath, legacy);
  if (fs.existsSync(path.join(packed, marker))) return packed;
  return path.join(process.cwd(), legacy);
}

function resource(...parts: string[]): string {
  const packed = path.join(process.resourcesPath, ...parts);
  if (fs.existsSync(packed)) return packed;
  return path.join(process.cwd(), ...parts);
}

function preloadFile(): string {
  const fromApp = path.join(app.getAppPath(), "dist", "preload.cjs");
  if (fs.existsSync(fromApp)) return fromApp;
  return path.join(process.cwd(), "build", "preload.cjs");
}

function track(win: BrowserWindow): BrowserWindow {
  allowed.add(win);
  win.setSkipTaskbar(true);
  win.setFocusable(false);
  win.on("closed", () => allowed.delete(win));
  return win;
}

function stopNow(): void {
  void running?.agent.stop("hotkey").then((result) => running?.agent.publish(result));
}

function wakeNow(): void {
  running?.agent.hearKeyword("hey git", 1);
}

function showOverlay(mode: IndicatorMode): void {
  if (!running) return;
  if (mode === "off") {
    void overlay?.webContents.executeJavaScript(`window.gitSetState && window.gitSetState("off")`).catch(() => undefined);
    setTimeout(() => {
      overlay?.hide();
      globalShortcut.unregister("Escape");
    }, 480);
    return;
  }
  const display = screen.getPrimaryDisplay();
  const width = 420;
  const height = 560;
  if (!overlay) {
    overlay = track(new BrowserWindow({
      title: "Git Overlay",
      width,
      height,
      show: false,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      resizable: false,
      fullscreenable: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false,
        preload: preloadFile(),
      },
    }));
    overlay.on("page-title-updated", (event) => event.preventDefault());
    overlay.setIgnoreMouseEvents(true, { forward: true });
    overlay.setAlwaysOnTop(true, "screen-saver");
    void overlay.loadURL(`${running.dashboardUrl}overlay.html`);
  }
  if (!placed) {
    overlay.setPosition(
      Math.round(display.bounds.x + (display.bounds.width - width) / 2),
      Math.round(display.bounds.y + display.bounds.height - height - 24),
    );
    placed = true;
  }
  overlay.showInactive();
  globalShortcut.register("Escape", stopNow);
  void overlay.webContents.executeJavaScript(`window.gitSetState && window.gitSetState(${JSON.stringify(mode)})`).catch(() => undefined);
}

function showPanel(panel: "settings" | "diagnose" | "key"): void {
  showOverlay("listening");
  const send = () => overlay?.webContents.executeJavaScript(`window.gitPanel && window.gitPanel(${JSON.stringify(panel)})`).catch(() => undefined);
  if (overlay?.webContents.isLoading()) overlay.webContents.once("did-finish-load", send);
  else send();
}

function refreshTray(): void {
  if (!running || !tray) return;
  const he = running.agent.settings.uiLanguage === "he";
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: he ? "הגדרות" : "Settings", click: () => showPanel("settings") },
    { label: he ? "אבחון" : "Diagnostics", click: () => showPanel("diagnose") },
    { label: he ? "האזן" : "Listen", click: wakeNow },
    {
      label: he ? "הפעלה עם Windows" : "Start with Windows",
      type: "checkbox",
      checked: running.agent.settings.openAtLogin,
      click: () => {
        const next = !running?.agent.settings.openAtLogin;
        running?.agent.updateSettings({ openAtLogin: next });
        app.setLoginItemSettings({ openAtLogin: next });
        refreshTray();
      },
    },
    { label: he ? "עצור" : "Stop", click: stopNow },
    { type: "separator" },
    { label: he ? "יציאה" : "Quit", click: () => app.quit() },
  ]));
}

function openFor(event: ShellEvent): void {
  const shown = visibleWindows(event);
  if (!shown.includes("overlay") || !running) return;
  if (event === "tray-settings") showPanel("settings");
  else if (event === "tray-diagnose") showPanel("diagnose");
  else if (event === "boot-needs-key") running.agent.askForKey();
  else wakeNow();
}

async function boot(): Promise<void> {
  const dataDir = defaultDataDir();
  consumeKeyHandoff(dataDir);
  running = await startGit({
    dataDir,
    dashboardDir: uiPack("dashboard.html", "dashboard"),
    nativeDir: resource("native"),
    modelsDir: fs.existsSync(path.join(process.resourcesPath, "models", "kws", "tokens.txt"))
      ? path.join(process.resourcesPath, "models", "kws")
      : path.join(process.cwd(), "assets", "kws"),
    onIndicator: showOverlay,
  });
  try {
    app.setLoginItemSettings({ openAtLogin: running.agent.settings.openAtLogin });
  } catch (error) {
    writeLog(`login item skipped: ${error instanceof Error ? error.message : error}`);
  }
  writeLog("tray ready");
  const iconPath = resource("assets", "icon.png");
  const image = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(image.isEmpty() ? nativeImage.createFromDataURL("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAA4AAAAOCAYAAAAfSC3RAAAAHElEQVQ4T2NkoBAwUqifYdQABhJgNGPEGl0DAIrkBBFHe0i1AAAAAElFTkSuQmCC") : image);
  tray.setToolTip("Git");
  refreshTray();
  tray.on("click", () => openFor("tray-click"));
  for (const binding of [
    ["CommandOrControl+Alt+G", stopNow],
    ["CommandOrControl+Space", wakeNow],
    ["Alt+Super+G", wakeNow],
  ] as const) {
    try {
      globalShortcut.register(binding[0], binding[1]);
    } catch (error) {
      writeLog(`shortcut ${binding[0]} skipped: ${error instanceof Error ? error.message : error}`);
    }
  }
  mic = track(new BrowserWindow({
    title: "Git Mic",
    show: false,
    width: 1,
    height: 1,
    skipTaskbar: true,
    focusable: false,
    frame: false,
    transparent: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, backgroundThrottling: false },
  }));
  mic.hide();
  void mic.loadURL(`${running.dashboardUrl}mic.html`);
  if (!running.agent.brain.hasKey()) openFor("boot-needs-key");
  else if (!running.agent.settings.welcomed) running.agent.welcomeOnce();
  if (process.env.GIT_SMOKE === "1") {
    const bounds = overlay?.getBounds() ?? null;
    fs.mkdirSync(logDir(), { recursive: true });
    fs.writeFileSync(path.join(logDir(), "smoke-boot.json"), JSON.stringify({
      tray: Boolean(tray),
      windows: BrowserWindow.getAllWindows().filter((win) => win.isVisible()).map((win) => win.getTitle()),
      bounds,
      pid: process.pid,
    }));
    setTimeout(() => app.quit(), 1200);
  }
}

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on("browser-window-created", (_event, win) => {
    setImmediate(() => {
      if (!allowed.has(win)) {
        win.hide();
        win.destroy();
      }
    });
  });
  ipcMain.on("git-interactive", (_event, on: boolean) => {
    overlay?.setIgnoreMouseEvents(!on, { forward: true });
  });
  app.whenReady().then(() => boot()).catch((error: unknown) => {
    const text = error instanceof Error ? error.stack || error.message : String(error);
    try {
      fs.mkdirSync(logDir(), { recursive: true });
      fs.writeFileSync(path.join(logDir(), "boot-error.txt"), text);
    } catch {
      /* the dialog below is the backup */
    }
    console.error(error);
    app.quit();
  });
  app.on("second-instance", () => openFor("second-instance"));
  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    void running?.stop();
  });
}
