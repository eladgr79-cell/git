import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Rotating text log. On Windows this is %APPDATA%\\Git\\logs. */
export function logDir(): string {
  if (process.env.GIT_LOG_DIR) return process.env.GIT_LOG_DIR;
  if (process.platform === "win32") return path.join(process.env.APPDATA || os.homedir(), "Git", "logs");
  return path.join(os.homedir(), ".config", "git-assistant", "logs");
}

export function writeLog(line: string): void {
  const dir = logDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "git.log");
  const stamp = new Date().toISOString();
  fs.appendFileSync(file, `${stamp} ${line.replace(/\s+/g, " ").slice(0, 500)}\n`);
  try {
    if (fs.statSync(file).size > 512 * 1024) {
      const older = path.join(dir, "git.2.log");
      const previous = path.join(dir, "git.1.log");
      if (fs.existsSync(older)) fs.rmSync(older);
      if (fs.existsSync(previous)) fs.renameSync(previous, older);
      fs.renameSync(file, previous);
    }
  } catch {
    /* a full disk should not crash the assistant */
  }
}
