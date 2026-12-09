import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function bmp(width, height, paint) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const pixels = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y, width, height);
      const offset = (height - 1 - y) * row + x * 3;
      pixels[offset] = b;
      pixels[offset + 1] = g;
      pixels[offset + 2] = r;
    }
  }
  const header = Buffer.alloc(54);
  header.write("BM");
  header.writeUInt32LE(54 + pixels.length, 2);
  header.writeUInt32LE(54, 10);
  header.writeUInt32LE(40, 14);
  header.writeInt32LE(width, 18);
  header.writeInt32LE(height, 22);
  header.writeUInt16LE(1, 26);
  header.writeUInt16LE(24, 28);
  header.writeUInt32LE(pixels.length, 34);
  return Buffer.concat([header, pixels]);
}

function orb(x, y, width, height) {
  const cx = width * 0.5;
  const cy = height * 0.42;
  const radius = Math.min(width, height) * 0.28;
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.sqrt(dx * dx + dy * dy) / radius;
  if (dist < 1) {
    const glow = 1 - dist;
    return [Math.round(40 + 190 * glow), Math.round(36 + 170 * glow), Math.round(30 + 150 * glow)];
  }
  return [20, 17, 14];
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "build");
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(path.join(root, "installerHeader.bmp"), bmp(150, 57, orb));
fs.writeFileSync(path.join(root, "installerSidebar.bmp"), bmp(164, 314, orb));
console.log("installer art written");
