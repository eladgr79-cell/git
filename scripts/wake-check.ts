import fs from "node:fs";
import path from "node:path";
import { tryCreateSherpa } from "../src/wake/sherpa.ts";

const heyDir = "artifacts/v4";
const heyFiles = fs.existsSync(heyDir)
  ? fs.readdirSync(heyDir).filter((name) => /^hey.*\.wav$/i.test(name)).map((name) => path.join(heyDir, name))
  : [];
let heyPath = heyFiles[0] || process.argv[2] || "artifacts/v4/hey-git.wav";
const randomPath = process.argv[3] || "artifacts/v4/random.wav";

function pcmOf(file: string): Int16Array {
  const buf = fs.readFileSync(file);
  if (buf.toString("ascii", 0, 4) !== "RIFF") throw new Error("not a wav");
  let offset = 12;
  let rate = 16000;
  let channels = 1;
  let bits = 16;
  let data: Buffer | null = null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === "fmt ") {
      channels = buf.readUInt16LE(start + 2);
      rate = buf.readUInt32LE(start + 4);
      bits = buf.readUInt16LE(start + 14);
    } else if (id === "data") {
      data = buf.subarray(start, Math.min(buf.length, start + size));
      break;
    }
    offset = start + size + (size % 2);
  }
  if (!data) throw new Error("wav has no data chunk");
  if (bits !== 16) throw new Error(`wav bits ${bits}`);
  const count = Math.floor(data.length / 2);
  const interleaved = new Int16Array(count);
  for (let i = 0; i < count; i++) interleaved[i] = data.readInt16LE(i * 2);
  const frames = Math.floor(count / Math.max(1, channels));
  const mono = new Int16Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) sum += interleaved[i * channels + channel] ?? 0;
    mono[i] = Math.max(-32768, Math.min(32767, Math.round(sum / channels)));
  }
  let samples = mono;
  if (rate !== 16000 && rate > 0) {
    const ratio = rate / 16000;
    const out = new Int16Array(Math.floor(mono.length / ratio));
    for (let i = 0; i < out.length; i++) {
      const src = i * ratio;
      const index = Math.floor(src);
      const frac = src - index;
      const a = mono[index] ?? 0;
      const b = mono[Math.min(mono.length - 1, index + 1)] ?? a;
      out[i] = Math.round(a + (b - a) * frac);
    }
    samples = out;
  }
  const silence = new Int16Array(6400);
  const joined = new Int16Array(samples.length + silence.length);
  joined.set(samples, 0);
  joined.set(silence, samples.length);
  return joined;
}

function keywordsAt(bar: number): string {
  return [
    `▁HE Y ▁G IT :4 #${bar} @hey_git`,
    `▁HE Y ▁GET :4 #${bar} @hey_git`,
    `▁HE Y ▁G I T :4 #${bar} @hey_git`,
    `▁G IT :3 #${bar} @git`,
  ].join("\n");
}

function describe(pcm: Int16Array): string {
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i] ?? 0));
  return `n=${pcm.length} peak=${peak}`;
}

async function spot(file: string, bar: number): Promise<{ hit: boolean; raw: string; audio: string }> {
  const wake = await tryCreateSherpa("assets/kws", 100, bar, keywordsAt(bar));
  if (!wake) throw new Error("wake model did not load");
  const pcm = pcmOf(file);
  const audio = describe(pcm);
  let hit = false;
  try {
    const keyword = wake.feed(pcm);
    if (keyword && /hey|git/i.test(keyword)) hit = true;
    const flushed = wake.flush();
    if (flushed && /hey|git/i.test(flushed)) hit = true;
    return { hit, raw: wake.raw(), audio };
  } finally {
    wake.close();
  }
}

const bars = [0.2, 0.1, 0.05, 0.02];
let hey = false;
let random = false;
let threshold = 0;
let raw = "";
let audio = "";
let error = "";
try {
  const files = heyFiles.length ? heyFiles : [heyPath];
  if (!files.some((file) => fs.existsSync(file))) throw new Error(`missing ${heyPath}`);
  let matched = "";
  for (const file of files) {
    for (const bar of bars) {
      const heard = await spot(file, bar);
      raw = heard.raw;
      audio = heard.audio;
      if (!heard.hit) continue;
      const other = fs.existsSync(randomPath) ? await spot(randomPath, bar) : { hit: false, raw: "", audio: "" };
      if (!other.hit) {
        hey = true;
        threshold = bar;
        matched = file;
        break;
      }
    }
    if (hey) break;
  }
  if (matched) heyPath = matched;
} catch (caught) {
  error = caught instanceof Error ? caught.message : "wake check failed";
}
console.log(JSON.stringify({ hey, random, threshold, error, raw, audio, heyPath, randomPath }));
