import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Command, Settings } from "../types.js";
import { classifyGoal } from "../safety.js";
import { dpapiProtect, dpapiUnprotect } from "./dpapi.js";
import { cosine, voiceprint } from "./signals.js";

interface Sealed {
  iv: string;
  tag: string;
  data: string;
}

interface VaultFile {
  pinHash?: string;
  pinSalt?: string;
  wrappedKey?: Sealed;
  dpapi?: string;
  face?: Sealed;
  voice?: Sealed;
}

const SESSION_MS = 5 * 60 * 1000;

export function isSensitive(command: Command, settings: Settings): boolean {
  if (command.type === "power" && command.action !== "cancel") return true;
  if (command.type === "send_message") return true;
  if (command.type === "clipboard" && command.action === "read") return true;
  if (command.type === "file" && command.action === "delete") return true;
  if (command.type === "file" && touchesSensitive(command.path, settings)) return true;
  if (command.type === "file_search" && settings.sensitiveFolders.some((folder) => command.query.includes(folder))) return true;
  if (command.type === "computer_use" && classifyGoal(command.goal) !== "normal") return true;
  return false;
}

function touchesSensitive(filePath: string, settings: Settings): boolean {
  const folded = filePath.toLowerCase();
  if (/password|secret|credential|סיסמ/.test(folded)) return true;
  return settings.sensitiveFolders.some((folder) => folder && folded.includes(folder.toLowerCase()));
}

export class BioVault {
  private key: Buffer | null = null;
  private sessionUntil = 0;
  private file: VaultFile = {};

  constructor(private readonly dataDir: string) {
    this.file = read(path.join(dataDir, "biometric.json"));
  }

  status() {
    return {
      pin: Boolean(this.file.pinHash),
      face: Boolean(this.file.face),
      voice: Boolean(this.file.voice),
      unlocked: this.key !== null,
      session: this.sessionOpen(Date.now()),
    };
  }

  enrollPin(pin: string): void {
    if (!/^\d{4,8}$/.test(pin)) throw new Error("bad_pin");
    const salt = crypto.randomBytes(16);
    this.file.pinSalt = salt.toString("base64");
    this.file.pinHash = crypto.scryptSync(pin, salt, 32).toString("base64");
    this.key = crypto.randomBytes(32);
    this.file.wrappedKey = seal(this.key, crypto.scryptSync(pin, salt, 32));
    this.save();
    const key = this.key;
    void dpapiProtect(key).then((blob) => {
      if (!blob || this.key !== key) return;
      this.file.dpapi = blob.toString("base64");
      this.save();
    });
  }

  /** Restores the template key from Windows DPAPI after a restart. The PIN is still required to authorize a sensitive action. */
  async restoreFromDpapi(): Promise<boolean> {
    if (this.key || !this.file.dpapi) return false;
    const plain = await dpapiUnprotect(Buffer.from(this.file.dpapi, "base64"));
    if (!plain || plain.length !== 32) return false;
    this.key = plain;
    return true;
  }

  enrollFace(embedding: number[]): void {
    this.requireKey();
    if (embedding.length < 8 || embedding.length > 256) throw new Error("bad_face");
    this.file.face = seal(Buffer.from(JSON.stringify(embedding)), this.key as Buffer);
    this.save();
  }

  /** Computes a voiceprint and drops the samples. Nothing is written except the sealed vector. */
  enrollVoice(pcm: Int16Array): number[] {
    this.requireKey();
    const print = voiceprint(pcm);
    pcm.fill(0);
    this.file.voice = seal(Buffer.from(JSON.stringify(print)), this.key as Buffer);
    this.save();
    return print;
  }

  verifyPin(pin: string, now = Date.now()): boolean {
    if (!this.file.pinHash || !this.file.pinSalt || !this.file.wrappedKey) return false;
    const salt = Buffer.from(this.file.pinSalt, "base64");
    const hash = crypto.scryptSync(pin, salt, 32);
    const expected = Buffer.from(this.file.pinHash, "base64");
    if (hash.length !== expected.length || !crypto.timingSafeEqual(hash, expected)) return false;
    this.key = open(this.file.wrappedKey, hash);
    this.sessionUntil = now + SESSION_MS;
    return true;
  }

  verifyFace(embedding: number[], now = Date.now()): boolean {
    const stored = this.readVector(this.file.face);
    if (!stored) return false;
    if (cosine(stored, embedding) < 0.9) return false;
    this.sessionUntil = now + SESSION_MS;
    return true;
  }

  verifyVoice(pcm: Int16Array, strictness = 60): boolean {
    const stored = this.readVector(this.file.voice);
    if (!stored) return true;
    const score = cosine(stored, voiceprint(pcm));
    const bar = 0.55 + (Math.max(0, Math.min(100, strictness)) / 100) * 0.4;
    return score >= bar;
  }

  sessionOpen(now: number): boolean {
    return now < this.sessionUntil;
  }

  required(command: Command, settings: Settings, now: number): boolean {
    if (!isSensitive(command, settings)) return false;
    if (!this.file.pinHash && !this.file.face) return false;
    return !this.sessionOpen(now);
  }

  private requireKey(): void {
    if (!this.key) throw new Error("locked");
  }

  private readVector(sealed?: Sealed): number[] | null {
    if (!sealed || !this.key) return null;
    try {
      return JSON.parse(open(sealed, this.key).toString("utf8")) as number[];
    } catch {
      return null;
    }
  }

  private save(): void {
    const file = path.join(this.dataDir, "biometric.json");
    fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.file), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
}

function seal(plain: Buffer, key: Buffer): Sealed {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}

function open(sealed: Sealed, key: Buffer): Buffer {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.iv, "base64"));
  decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(sealed.data, "base64")), decipher.final()]);
}

function read(file: string): VaultFile {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as VaultFile;
  } catch {
    return {};
  }
}
