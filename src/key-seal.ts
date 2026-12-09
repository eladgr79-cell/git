import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Settings } from "./types.js";
import { classifyGeminiKey } from "./secrets.js";
import { loadSettings, saveSettings } from "./settings.js";

/** Encrypt the Gemini key with Electron safeStorage (DPAPI on Windows). Returns null outside Electron. */
export function sealKey(key: string): string | null {
  const clean = key.trim();
  if (!classifyGeminiKey(clean) || !process.versions.electron) return null;
  try {
    const electron = require("electron") as { safeStorage?: { isEncryptionAvailable: () => boolean; encryptString: (value: string) => Buffer } };
    if (!electron.safeStorage?.isEncryptionAvailable()) return null;
    return electron.safeStorage.encryptString(clean).toString("base64");
  } catch {
    return null;
  }
}

export function openKey(sealed: string): string | null {
  if (!process.versions.electron) return null;
  try {
    const electron = require("electron") as { safeStorage?: { decryptString: (value: Buffer) => string } };
    const key = electron.safeStorage?.decryptString(Buffer.from(sealed, "base64")) ?? "";
    return classifyGeminiKey(key) ? key : null;
  } catch {
    return null;
  }
}

export function sealSettings(settings: Settings): Settings {
  const sealed = settings.geminiApiKey ? sealKey(settings.geminiApiKey) : null;
  if (!sealed) return settings;
  return { ...settings, geminiApiKey: "", geminiKeySealed: sealed };
}

export function unsealSettings(settings: Settings): Settings {
  if (settings.geminiApiKey || !settings.geminiKeySealed) return settings;
  const key = openKey(settings.geminiKeySealed);
  if (!key) return settings;
  return { ...settings, geminiApiKey: key };
}

/** Read the installer handoff, seal it into settings, then overwrite and delete the temp file. */
export function consumeKeyHandoff(dataDir: string): void {
  const temp = process.env.TEMP || os.tmpdir();
  const keyFile = path.join(temp, "git-pending-key");
  if (fs.existsSync(keyFile)) {
    const key = fs.readFileSync(keyFile, "utf8").replace(/\0/g, "").trim();
    wipe(keyFile);
    if (classifyGeminiKey(key)) {
      const current = loadSettings(dataDir);
      current.geminiApiKey = key;
      current.onboarded = true;
      saveSettings(dataDir, current);
    }
  }
  const autoFile = path.join(temp, "git-autostart");
  if (fs.existsSync(autoFile)) {
    const flag = fs.readFileSync(autoFile, "utf8").trim();
    wipe(autoFile);
    const current = loadSettings(dataDir);
    current.openAtLogin = flag !== "0";
    saveSettings(dataDir, current);
  }
}

function wipe(file: string): void {
  try {
    const size = fs.statSync(file).size;
    fs.writeFileSync(file, Buffer.alloc(Math.max(size, 128)));
    fs.rmSync(file, { force: true });
  } catch {
    /* the next launch must not keep the plaintext */
  }
}
