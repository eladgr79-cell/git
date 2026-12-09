import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GitAgent } from "./agent.js";
import { PairingService } from "./pairing.js";
import { DryRunPlatform } from "./platform/dryrun.js";
import type { Platform } from "./platform/types.js";
import { WindowsPlatform } from "./platform/windows.js";
import { listenServers } from "./server.js";
import { DEFAULT_SETTINGS, defaultDataDir, loadSettings, sanitizeSettings } from "./settings.js";
import { writeLog } from "./filelog.js";
import type { Settings } from "./types.js";
import type { Brain } from "./brain/types.js";
import { GeminiBrain } from "./brain/gemini.js";
import type { IndicatorMode } from "./types.js";
import type { WakeBackend } from "./wake/sherpa.js";
import { tryCreateSherpa } from "./wake/sherpa.js";
import { startWindowsWake } from "./wake/windows-speech.js";

export interface StartOptions {
  dataDir?: string;
  homeDir?: string;
  settings?: Settings;
  platform?: Platform;
  brain?: Brain;
  wake?: WakeBackend | null;
  now?: () => Date;
  fetchImpl?: typeof fetch;
  dashboardDir?: string;
  nativeDir?: string;
  modelsDir?: string;
  onIndicator?: (mode: IndicatorMode) => void;
}

export interface Running {
  stop: () => Promise<void>;
  agent: GitAgent;
  pairing: PairingService;
  platform: Platform;
  dashboardPort: number;
  dashboardUrl: string;
  code: string;
}

function packageRoot(): string {
  const url = import.meta.url;
  if (url) {
    try {
      return path.resolve(path.dirname(fileURLToPath(url)), "..");
    } catch {
      /* the Electron bundle has no import.meta */
    }
  }
  return process.cwd();
}

export async function startGit(opts: StartOptions = {}): Promise<Running> {
  const root = packageRoot();
  const dataDir = opts.dataDir ?? defaultDataDir();
  const homeDir = opts.homeDir ?? os.homedir();
  const holder = { settings: sanitizeSettings(opts.settings ?? loadSettings(dataDir)) };
  const fetchImpl = opts.fetchImpl ?? fetch;
  const brain = opts.brain ?? new GeminiBrain(() => holder.settings, fetchImpl);
  const basePlatform = opts.platform ?? (process.platform === "win32"
    ? new WindowsPlatform(path.join(opts.nativeDir ?? path.join(root, "native"), "git-win.ps1"))
    : new DryRunPlatform());
  const platform = tapIndicator(basePlatform, opts.onIndicator);
  const modelsDir = opts.modelsDir ?? bundledModels(root);
  process.env.GIT_MODELS_DIR = modelsDir;
  const wake = opts.wake === undefined ? await tryCreateSherpa(modelsDir, holder.settings.wakeSensitivity) : opts.wake;
  const agent = new GitAgent({
    dataDir,
    homeDir,
    settings: holder.settings,
    platform,
    brain,
    wake,
    now: opts.now ?? (() => new Date()),
    fetchImpl,
  });
  const originalUpdate = agent.updateSettings.bind(agent);
  agent.updateSettings = (patch) => {
    const saved = originalUpdate(patch);
    if (saved.ok) holder.settings = agent.settings;
    return saved;
  };
  const pairing = new PairingService({ file: path.join(dataDir, "pairing.json") });
  const localToken = pairing.mintLocal();
  const servers = await listenServers({
    agent,
    pairing,
    localToken,
    dashboardDir: opts.dashboardDir ?? uiDir(root, "dashboard.html", "dashboard"),
    dashboardPort: holder.settings.dashboardPort,
    modelsDir,
  });
  writeLog("git started");
  const windowsWake = wake ? null : startWindowsWake((phrase, confidence) => agent.hearKeyword(phrase, confidence));
  const dashboardUrl = `http://127.0.0.1:${servers.dashboardPort}/`;
  const lang = holder.settings.uiLanguage;
  console.log(lang === "he" ? `גיט ישן במגש.\nהגדרות: ${dashboardUrl}` : `Git is asleep in the tray.\nSettings: ${dashboardUrl}`);
  if (!brain.hasKey()) {
    console.log(lang === "he" ? "עדיין אין מפתח Gemini. מוסיפים אותו מהמגש." : "No Gemini key yet. Add it from the tray.");
  }
  if (wake) {
    console.log(lang === "he" ? "מילת ההתעוררות היי גיט / גיט טעונה." : "Wake word hey git / git is loaded.");
  } else if (process.platform === "win32") {
    console.log(lang === "he" ? "המודל לא נטען. Windows Speech מאזין ל-Hey Git באנגלית." : "Wake model missing. Windows Speech is listening for Hey Git.");
  }
  return {
    stop: async () => {
      windowsWake?.close();
      wake?.close();
      await agent.stop("shutdown");
      await servers.close();
    },
    agent,
    pairing,
    platform,
    dashboardPort: servers.dashboardPort,
    dashboardUrl,
    code: pairing.code,
  };
}

function bundledModels(root: string): string {
  const packed = path.join(process.resourcesPath ?? "", "models", "kws");
  if (fs.existsSync(path.join(packed, "tokens.txt"))) return packed;
  return path.join(root, "assets", "kws");
}

function uiDir(root: string, marker: string, legacy: string): string {
  const built = path.join(root, "ui-dist");
  return fs.existsSync(path.join(built, marker)) ? built : path.join(root, legacy);
}

function tapIndicator(platform: Platform, onIndicator?: (mode: IndicatorMode) => void): Platform {
  if (!onIndicator) return platform;
  return new Proxy(platform, {
    get(target, prop, receiver) {
      if (prop === "setIndicator") {
        return (mode: IndicatorMode) => {
          target.setIndicator(mode);
          onIndicator(mode);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

export { DEFAULT_SETTINGS };
