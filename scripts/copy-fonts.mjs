import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dest = path.join(root, "ui", "public", "fonts");
fs.mkdirSync(dest, { recursive: true });
const wanted = [
  ["@fontsource/outfit/files", /outfit-latin-500-normal\.woff$/],
  ["@fontsource/outfit/files", /outfit-latin-700-normal\.woff$/],
  ["@fontsource/noto-sans-hebrew/files", /noto-sans-hebrew-hebrew-400-normal\.woff$/],
  ["@fontsource/noto-sans-hebrew/files", /noto-sans-hebrew-hebrew-700-normal\.woff$/],
];
for (const [dir, pattern] of wanted) {
  const full = path.join(root, "node_modules", dir);
  if (!fs.existsSync(full)) continue;
  const file = fs.readdirSync(full).find((name) => pattern.test(name));
  if (!file) continue;
  fs.copyFileSync(path.join(full, file), path.join(dest, file));
  console.log(file);
}
