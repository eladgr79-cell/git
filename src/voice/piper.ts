import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Optional offline male voice. Returns null when Piper is not installed. Audio is a temp wav, deleted after read. */
export function piperWav(text: string, bin: string, model: string): Promise<Buffer | null> {
  if (!bin || !model || !fs.existsSync(bin) || !fs.existsSync(model)) return Promise.resolve(null);
  const out = path.join(os.tmpdir(), `git-piper-${Date.now()}.wav`);
  return new Promise((resolve) => {
    const child = spawn(bin, ["--model", model, "--output_file", out], { shell: false, windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
    const timer = setTimeout(() => child.kill(), 20000);
    child.on("error", () => { clearTimeout(timer); resolve(null); });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        if (code !== 0 || !fs.existsSync(out)) { resolve(null); return; }
        const wav = fs.readFileSync(out);
        fs.rmSync(out, { force: true });
        resolve(wav);
      } catch {
        resolve(null);
      }
    });
    child.stdin.end(text.slice(0, 800));
  });
}
