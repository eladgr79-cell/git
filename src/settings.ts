import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { CustomApp, Macro, Settings } from "./types.js";
import { classifyGeminiKey } from "./secrets.js";
import { AppCatalog, customFromUnknown } from "./apps.js";
import { validateMacro } from "./safety.js";
import { writeJson, readJson } from "./store.js";
import { sealSettings, unsealSettings } from "./key-seal.js";

export const DEFAULT_SETTINGS: Settings = {
  geminiApiKey: "",
  geminiKeySealed: "",
  geminiModel: "gemini-3.8-flash",
  geminiLiveModel: "gemini-4-live",
  geminiLiveFallback: "gemini-3.8-live",
  geminiTtsModel: "gemini-2.5-flash-preview-tts",
  ttsVoice: "Charon",
  useLive: true,
  uiLanguage: "he",
  ownerName: "Elad",
  city: "Tel Aviv",
  timeZone: "",
  wakeSensitivity: 55,
  wakeEnabled: true,
  httpsPort: 8443,
  dashboardPort: 8787,
  caPort: 8088,
  confirmBeforeEnter: true,
  openAtLogin: true,
  onboarded: false,
  welcomed: false,
  visual: "orb",
  customApps: [],
  extraRoots: [],
  macros: [],
  allowGuests: true,
  voiceStrictness: 60,
  sensitiveFolders: [],
  smartHooks: [],
  piperBin: "",
  piperModel: "",
};

export function defaultDataDir(): string {
  if (process.env.GIT_DATA_DIR) return process.env.GIT_DATA_DIR;
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA || os.homedir(), "GitAssistant");
  }
  return path.join(os.homedir(), ".config", "git-assistant");
}

export function settingsPath(dataDir: string): string {
  return path.join(dataDir, "settings.json");
}

export function loadSettings(dataDir: string): Settings {
  const file = settingsPath(dataDir);
  const raw = readJson<Partial<Settings>>(file, {});
  return unsealSettings(sanitizeSettings({ ...DEFAULT_SETTINGS, ...raw }));
}

export function saveSettings(dataDir: string, settings: Settings): void {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  writeJson(settingsPath(dataDir), sealSettings(sanitizeSettings(settings)));
}

export function sanitizeSettings(input: Settings): Settings {
  const key = input.geminiApiKey?.trim() ?? "";
  const customApps = customFromUnknown(input.customApps);
  const apps = new AppCatalog(customApps);
  const macros = sanitizeMacros(input.macros, apps);
  const sensitivity = Math.max(0, Math.min(100, Math.round(Number(input.wakeSensitivity) || 0)));
  return {
    ...DEFAULT_SETTINGS,
    ...input,
    geminiApiKey: key && classifyGeminiKey(key) ? key : key === "" ? "" : "",
    uiLanguage: input.uiLanguage === "en" ? "en" : "he",
    ownerName: String(input.ownerName || "Elad").slice(0, 40),
    city: String(input.city || "Tel Aviv").slice(0, 80),
    timeZone: String(input.timeZone || "").slice(0, 80),
    ttsVoice: String(input.ttsVoice || "Charon").slice(0, 40),
    geminiModel: String(input.geminiModel || DEFAULT_SETTINGS.geminiModel).slice(0, 80),
    geminiLiveModel: String(input.geminiLiveModel || DEFAULT_SETTINGS.geminiLiveModel).slice(0, 80),
    geminiLiveFallback: String(input.geminiLiveFallback || DEFAULT_SETTINGS.geminiLiveFallback).slice(0, 80),
    geminiTtsModel: String(input.geminiTtsModel || DEFAULT_SETTINGS.geminiTtsModel).slice(0, 80),
    visual: input.visual === "visage" ? "visage" : "orb",
    wakeSensitivity: sensitivity,
    wakeEnabled: input.wakeEnabled !== false,
    useLive: input.useLive !== false,
    confirmBeforeEnter: input.confirmBeforeEnter !== false,
    openAtLogin: Boolean(input.openAtLogin),
    onboarded: Boolean(input.onboarded),
    welcomed: Boolean(input.welcomed),
    geminiKeySealed: String(input.geminiKeySealed || ""),
    httpsPort: port(input.httpsPort, 8443),
    dashboardPort: port(input.dashboardPort, 8787),
    caPort: port(input.caPort, 8088),
    customApps,
    extraRoots: Array.isArray(input.extraRoots) ? input.extraRoots.map((r) => String(r)).slice(0, 10) : [],
    macros,
    allowGuests: input.allowGuests !== false,
    voiceStrictness: Math.max(0, Math.min(100, Math.round(Number(input.voiceStrictness ?? 60)))),
    sensitiveFolders: Array.isArray(input.sensitiveFolders) ? input.sensitiveFolders.map((folder) => String(folder)).slice(0, 20) : [],
    smartHooks: sanitizeHooks(input.smartHooks),
    piperBin: String(input.piperBin || "").slice(0, 260),
    piperModel: String(input.piperModel || "").slice(0, 260),
  };
}

function sanitizeHooks(value: Settings["smartHooks"]): Settings["smartHooks"] {
  if (!Array.isArray(value)) return [];
  const hooks = [];
  for (const hook of value.slice(0, 20)) {
    const name = String(hook?.name ?? "").trim().slice(0, 40);
    const url = String(hook?.url ?? "").trim();
    if (!name || !/^https?:\/\//.test(url)) continue;
    hooks.push({ name, url });
  }
  return hooks;
}

function port(value: number, fallback: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 0 || n > 65535) return fallback;
  return n;
}

function sanitizeMacros(value: unknown, apps: AppCatalog): Macro[] {
  if (!Array.isArray(value)) return [];
  const out: Macro[] = [];
  for (const row of value.slice(0, 30)) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Macro;
    const macro: Macro = {
      name: String(rec.name ?? "").trim().slice(0, 40),
      phrases: Array.isArray(rec.phrases) ? rec.phrases.map((p) => String(p).trim()).filter(Boolean).slice(0, 8) : [],
      steps: Array.isArray(rec.steps) ? (rec.steps as Macro["steps"]).slice(0, 8) : [],
    };
    if (validateMacro(macro, apps)) continue;
    out.push(macro);
  }
  return out;
}

export function applySettingsPatch(current: Settings, patch: Record<string, unknown>): { ok: true; settings: Settings } | { ok: false; error: string } {
  const next: Settings = { ...current, customApps: [...current.customApps], macros: [...current.macros], extraRoots: [...current.extraRoots] };
  if ("geminiApiKey" in patch) {
    const incoming = String(patch.geminiApiKey ?? "");
    if (incoming === "__unchanged__") {
      /* keep */
    } else if (incoming.trim() === "") {
      next.geminiApiKey = "";
    } else if (!classifyGeminiKey(incoming)) {
      return { ok: false, error: "bad_key" };
    } else {
      next.geminiApiKey = incoming.trim();
    }
  }
  const fields = ["geminiModel", "geminiLiveModel", "geminiTtsModel", "ttsVoice", "ownerName", "city", "timeZone", "visual", "uiLanguage"] as const;
  for (const field of fields) {
    if (field in patch) (next as unknown as Record<string, unknown>)[field] = patch[field];
  }
  if ("useLive" in patch) next.useLive = Boolean(patch.useLive);
  if ("wakeEnabled" in patch) next.wakeEnabled = Boolean(patch.wakeEnabled);
  if ("confirmBeforeEnter" in patch) next.confirmBeforeEnter = Boolean(patch.confirmBeforeEnter);
  if ("openAtLogin" in patch) next.openAtLogin = Boolean(patch.openAtLogin);
  if ("onboarded" in patch) next.onboarded = Boolean(patch.onboarded);
  if ("welcomed" in patch) next.welcomed = Boolean(patch.welcomed);
  if ("wakeSensitivity" in patch) next.wakeSensitivity = Number(patch.wakeSensitivity);
  if ("customApps" in patch) next.customApps = customFromUnknown(patch.customApps) as CustomApp[];
  if ("extraRoots" in patch && Array.isArray(patch.extraRoots)) next.extraRoots = patch.extraRoots.map((r) => String(r));
  if ("macros" in patch) {
    const apps = new AppCatalog(next.customApps);
    const macros = Array.isArray(patch.macros) ? (patch.macros as Macro[]) : [];
    for (const macro of macros) {
      const error = validateMacro(macro, apps);
      if (error) return { ok: false, error: `macro_${error}` };
    }
    next.macros = macros;
  }
  return { ok: true, settings: sanitizeSettings(next) };
}
