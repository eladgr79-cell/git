import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

export interface MemoryHit {
  at: string;
  role: string;
  text: string;
}

/**
 * Conversation history. The words are AES-256-GCM ciphertext.
 * Node keeps them in SQLite. Electron has no node:sqlite, so it uses the same
 * file name with a JSON fallback. The key file sits beside it, mode 0600.
 * Nothing here is sent to Google.
 */
export class ConversationJournal {
  private readonly db: Store;
  private readonly key: Buffer;

  constructor(private readonly dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.key = loadKey(path.join(dataDir, "conversations.key"));
    this.db = openStore(path.join(dataDir, "conversations.sqlite"));
  }

  add(role: "user" | "model" | "fact", text: string): void {
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 2000);
    if (!clean) return;
    const sealed = seal(clean, this.key);
    this.db.insert({
      at: new Date().toISOString(),
      role,
      iv: sealed.iv,
      tag: sealed.tag,
      data: sealed.data,
    });
  }

  recent(limit = 12): { role: "user" | "model"; text: string }[] {
    return this.db.recent(limit).reverse().flatMap((row) => {
      const text = unseal(row, this.key);
      if (!text || (row.role !== "user" && row.role !== "model")) return [];
      return [{ role: row.role, text }];
    });
  }

  search(query?: string, limit = 20): MemoryHit[] {
    const needle = query?.trim().toLowerCase() ?? "";
    const hits: MemoryHit[] = [];
    for (const row of this.db.latest(400)) {
      const text = unseal(row, this.key);
      if (!text) continue;
      if (needle && !text.toLowerCase().includes(needle) && !row.role.includes(needle)) continue;
      hits.push({ at: row.at, role: row.role, text });
      if (hits.length >= limit) break;
    }
    return hits;
  }

  clear(): void {
    this.db.clear();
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

interface Store {
  insert(row: Row): void;
  recent(limit: number): Row[];
  latest(limit: number): Row[];
  clear(): void;
  close(): void;
}

function openStore(file: string): Store {
  try {
    return openSqlite(file);
  } catch {
    return openJsonStore(file);
  }
}

function openSqlite(file: string): Store {
  const req = createRequire(path.join(process.cwd(), "package.json"));
  const sqlite = req("node:sqlite") as {
    DatabaseSync: new (filename: string) => SqliteDb;
  };
  const db = new sqlite.DatabaseSync(file);
  db.exec(`
    CREATE TABLE IF NOT EXISTS turns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      role TEXT NOT NULL,
      iv TEXT NOT NULL,
      tag TEXT NOT NULL,
      data TEXT NOT NULL
    )
  `);
  const insert = db.prepare("INSERT INTO turns (at, role, iv, tag, data) VALUES (?, ?, ?, ?, ?)");
  const recent = db.prepare("SELECT at, role, iv, tag, data FROM turns WHERE role != 'fact' ORDER BY id DESC LIMIT ?");
  const latest = db.prepare("SELECT at, role, iv, tag, data FROM turns ORDER BY id DESC LIMIT ?");
  return {
    insert(row) {
      insert.run(row.at, row.role, row.iv, row.tag, row.data);
    },
    recent(limit) {
      return recent.all(limit) as Row[];
    },
    latest(limit) {
      return latest.all(limit) as Row[];
    },
    clear() {
      db.exec("DELETE FROM turns");
    },
    close() {
      db.close();
    },
  };
}

interface SqliteDb {
  exec(sql: string): void;
  prepare(sql: string): { run(...args: unknown[]): void; all(...args: unknown[]): unknown[] };
  close(): void;
}

function openJsonStore(file: string): Store {
  let rows: Row[] = [];
  if (fs.existsSync(file) && !isSqliteFile(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Row[];
      if (Array.isArray(parsed)) rows = parsed;
    } catch {
      rows = [];
    }
  }
  const save = () => fs.writeFileSync(file, JSON.stringify(rows), { mode: 0o600 });
  return {
    insert(row) {
      rows.push(row);
      save();
    },
    recent(limit) {
      return rows.filter((row) => row.role !== "fact").slice(-limit).reverse();
    },
    latest(limit) {
      return rows.slice(-limit).reverse();
    },
    clear() {
      rows = [];
      save();
    },
    close() {
      save();
    },
  };
}

function isSqliteFile(file: string): boolean {
  const fd = fs.openSync(file, "r");
  try {
    const header = Buffer.alloc(16);
    fs.readSync(fd, header, 0, 16, 0);
    return header.toString("utf8", 0, 6) === "SQLite";
  } finally {
    fs.closeSync(fd);
  }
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
