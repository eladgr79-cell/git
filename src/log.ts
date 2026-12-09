import fs from "node:fs";
import path from "node:path";
import type { LogRow } from "./types.js";
import { redact } from "./secrets.js";

export class ActionLog {
  private rows: LogRow[] = [];

  constructor(private readonly file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  }

  add(row: Omit<LogRow, "at"> & { at?: string }): void {
    const safe: LogRow = {
      at: row.at ?? new Date().toISOString(),
      type: row.type,
      ok: row.ok,
      summary: redact(row.summary).slice(0, 300),
      confirmed: row.confirmed,
    };
    this.rows.push(safe);
    if (this.rows.length > 200) this.rows.shift();
    try {
      fs.appendFileSync(this.file, `${JSON.stringify(safe)}\n`, { mode: 0o600 });
    } catch {
      /* the dashboard still has the in-memory rows */
    }
  }

  recent(limit = 40): LogRow[] {
    return this.rows.slice(-limit);
  }
}
