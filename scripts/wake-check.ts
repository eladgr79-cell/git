import fs from "node:fs";
import { tryCreateSherpa } from "../src/wake/sherpa.ts";

const heyPath = process.argv[2] || "artifacts/v4/hey-git.wav";
const randomPath = process.argv[3] || "artifacts/v4/random.wav";

function pcmOf(file: string): Int16Array {
  const buf = fs.readFileSync(file);
  const rate = buf.readUInt32LE(24);
  const data = buf.subarray(44);
  const pcm = new Int16Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 2));
  if (rate === 16000) return pcm;
  const ratio = rate / 16000;
  const out = new Int16Array(Math.floor(pcm.length / ratio));
  for (let i = 0; i < out.length; i++) out[i] = pcm[Math.min(pcm.length - 1, Math.floor(i * ratio))] ?? 0;
  return out;
}

async function spot(file: string): Promise<boolean> {
  const wake = await tryCreateSherpa("assets/kws", 80);
  if (!wake) return false;
  const pcm = pcmOf(file);
  let hit = false;
  for (let i = 0; i < pcm.length; i += 1600) {
    const keyword = wake.feed(pcm.subarray(i, Math.min(pcm.length, i + 1600)));
    if (keyword && /hey|git/i.test(keyword)) hit = true;
  }
  wake.close();
  return hit;
}

const hey = fs.existsSync(heyPath) ? await spot(heyPath) : false;
const random = fs.existsSync(randomPath) ? await spot(randomPath) : false;
console.log(JSON.stringify({ hey, random, heyPath, randomPath }));
