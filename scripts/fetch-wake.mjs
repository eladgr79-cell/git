import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dest = path.join(root, "models", "kws");
fs.mkdirSync(dest, { recursive: true });
const url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2";
const archive = path.join(dest, "kws.tar.bz2");
if (!fs.existsSync(path.join(dest, "tokens.txt"))) {
  execFileSync("curl", ["-L", "--fail", "-o", archive, url], { stdio: "inherit" });
  execFileSync("tar", ["-xjf", archive, "-C", dest, "--strip-components=1"], { stdio: "inherit" });
}
const keywords = [
  "▁HE Y ▁G IT :1.6 #0.22 @hey_git",
  "▁HE Y ▁GI T :1.6 #0.22 @hey_git",
  "▁G IT :1.2 #0.45 @git",
  "▁GI T :1.2 #0.45 @git",
].join("\n") + "\n";
fs.writeFileSync(path.join(dest, "keywords.txt"), keywords);
console.log("wake model ready in models/kws");
console.log("optional: npm install sherpa-onnx");
