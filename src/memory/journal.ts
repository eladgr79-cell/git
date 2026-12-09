import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface MemoryHit {
  at: string;
  role: string;
  text: string;
}

/**
 * Conversation history in SQLite. The words are AES-256-GCM ciphertext.
 * The key file sits next to the database with mode 0600. Nothing here is sent to Google.
 */
export class ConversationJournal {
  private readonly db: DatabaseSync;
  private readonly key: Buffer;

  constructor(private readonly dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.key = loadKey(path.join(dataDir, "conversations.key"));
    this.db = new DatabaseSync(path.join(dataDir, "conversations.sqlite"));
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS turns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        role TEXT NOT NULL,
        iv TEXT NOT NULL,
        tag TEXT NOT NULL,
        data TEXT NOT NULL
      )
    `);
  }

  add(role: "user" | "model" | "fact", text: string): void {
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 2000);
    if (!clean) return;
    const sealed = seal(clean, this.key);
    this.db.prepare("INSERT INTO turns (at, role, iv, tag, data) VALUES (?, ?, ?, ?, ?)").run(
      new Date().toISOString(),
      role,
      sealed.iv,
      sealed.tag,
      sealed.data,
    );
  }

  recent(limit = 12): { role: "user" | "model"; text: string }[] {
    const rows = this.db.prepare(
      "SELECT at, role, iv, tag, data FROM turns WHERE role != 'fact' ORDER BY id DESC LIMIT ?",
    ).all(limit) as unknown as Row[];
    return rows.reverse().flatMap((row) => {
      const text = unseal(row, this.key);
      if (!text || (row.role !== "user" && row.role !== "model")) return [];
      return [{ role: row.role, text }];
    });
  }

  search(query?: string, limit = 20): MemoryHit[] {
    const rows = this.db.prepare(
      "SELECT at, role, iv, tag, data FROM turns ORDER BY id DESC LIMIT 400",
    ).all() as unknown as Row[];
    const needle = query?.trim().toLowerCase() ?? "";
    const hits: MemoryHit[] = [];
    for (const row of rows) {
      const text = unseal(row, this.key);
      if (!text) continue;
      if (needle && !text.toLowerCase().includes(needle) && !row.role.includes(needle)) continue;
      hits.push({ at: row.at, role: row.role, text });
      if (hits.length >= limit) break;
    }
    return hits;
  }

  clear(): void {
    this.db.exec("DELETE FROM turns");
  }

  close(): void {
    this.db.close();
  }
}

interface Row {
  at: string;
  role: string;
  iv: string;
  tag: string;
  data: string;
}

function loadKey(file: string): Buffer {
  try {
    const existing = fs.readFileSync(file);
    if (existing.length === 32) return existing;
  } catch {
    /* create one */
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(file, key, { mode: 0o600 });
  return key;
}

function seal(plain: string, key: Buffer): { iv: string; tag: string; data: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}

function unseal(row: Row, key: Buffer): string | null {
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(row.iv, "base64"));
    decipher.setAuthTag(Buffer.from(row.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(row.data, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
