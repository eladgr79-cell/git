import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { assessLiveness, cosine, faceTemplate, voiceprint, type Point } from "../src/biometric/signals.js";
import { BioVault, isSensitive } from "../src/biometric/vault.js";
import { DEFAULT_SETTINGS } from "../src/settings.js";

function face(yaw: number, blink: number): Point[] {
  const points = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  points[33] = { x: 0.35, y: 0.4, z: 0 };
  points[263] = { x: 0.65, y: 0.4, z: 0 };
  points[1] = { x: 0.5 + yaw, y: 0.5, z: 0.1 };
  const open = 0.04 * blink;
  for (const index of [160, 158, 153, 144, 385, 387, 373, 380]) points[index] = { x: 0.5, y: 0.4 + (index % 2 ? open : -open), z: 0 };
  points[133] = { x: 0.42, y: 0.4, z: 0 };
  points[362] = { x: 0.58, y: 0.4, z: 0 };
  return points;
}

function tone(freq: number): Int16Array {
  const pcm = new Int16Array(16000);
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(Math.sin((2 * Math.PI * freq * i) / 16000) * 12000);
  return pcm;
}

test("face template and liveness stay numeric, and voiceprints separate tones", () => {
  const template = faceTemplate(face(0, 1));
  assert.ok(template && template.length >= 8);
  assert.ok(cosine(template!, faceTemplate(face(0, 1))!) > 0.99);
  const live = assessLiveness([face(0, 1), face(0, 0.2), face(0.12, 1), face(-0.08, 1)]);
  assert.equal(live.ok, true);
  const low = voiceprint(tone(110));
  const high = voiceprint(tone(240));
  assert.ok(cosine(low, voiceprint(tone(110))) > 0.95);
  assert.ok(cosine(low, high) < cosine(low, low));
});

test("vault stores only sealed templates and gates sensitive commands", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "git-bio-"));
  const vault = new BioVault(dir);
  const secret = [0.424242, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
  vault.enrollPin("2468");
  vault.enrollFace(secret);
  const pcm = tone(180);
  vault.enrollVoice(pcm);
  assert.ok(pcm.every((sample) => sample === 0));
  const raw = fs.readFileSync(path.join(dir, "biometric.json"), "utf8");
  assert.equal(raw.includes("0.424242"), false);
  assert.equal(/"pcm"\s*:/.test(raw), false);
  const shutdown = { type: "power" as const, action: "shutdown" as const };
  assert.equal(isSensitive(shutdown, DEFAULT_SETTINGS), true);
  assert.equal(isSensitive({ type: "datetime" }, DEFAULT_SETTINGS), false);
  assert.equal(vault.required(shutdown, DEFAULT_SETTINGS, Date.now()), true);
  assert.equal(vault.verifyPin("0000"), false);
  assert.equal(vault.verifyPin("2468"), true);
  assert.equal(vault.required(shutdown, DEFAULT_SETTINGS, Date.now()), false);
  assert.equal(vault.verifyFace(secret), true);
  fs.rmSync(dir, { recursive: true, force: true });
});
