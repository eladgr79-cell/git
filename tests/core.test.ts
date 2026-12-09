import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { AppCatalog, isSafeExePath, planClose, planLaunch, planPower } from "../src/apps.js";
import { parseGenerateResponse, parseLiveServerMessage } from "../src/brain/parse.js";
import { formatDateTime, formatStatus, formatWeather, greeting } from "../src/format.js";
import { classifyGeminiKey, keyHint, redact } from "../src/secrets.js";
import { PairingService } from "../src/pairing.js";
import { routeCalls } from "../src/router.js";
import { assertPublicHttpUrl, classifyGoal, jailPath, mapNorm } from "../src/safety.js";
import { isSleepUtterance, localCommand, spokenError } from "../src/i18n.js";
import { WakeGate, classifyKeyword, wakeThreshold } from "../src/wake/gate.js";
import { pcm16ToWav } from "../src/wav.js";
import { runComputerUse } from "../src/control/loop.js";
import { DryRunPlatform } from "../src/platform/dryrun.js";
import type { Brain } from "../src/brain/types.js";

const apps = new AppCatalog();

function route(calls: { name: string; args: Record<string, unknown> }[], utterance: string, extra: Record<string, unknown> = {}) {
  return routeCalls({
    calls,
    utterance,
    langFallback: "he",
    apps,
    macros: [],
    confirmBeforeEnter: true,
    ...extra,
  });
}

test("accepts AIza and AQ Gemini keys and rejects other secrets", () => {
  assert.equal(classifyGeminiKey("AIzaSyA123456789012345678901234567"), "aiza");
  assert.equal(classifyGeminiKey("AQ.abcdefghijklmnopqrstuv"), "aq");
  assert.equal(classifyGeminiKey(" AQ.abcdefghijklmnopqrstuv "), "aq");
  assert.equal(classifyGeminiKey("sk-live-secret"), null);
  assert.equal(classifyGeminiKey("Bearer AQ.abcdefghijklmnopqrstuv"), null);
  assert.equal(classifyGeminiKey("AIzaShort"), null);
  assert.match(keyHint("AQ.abcdefghijklmnopqrstuv"), /^AQ\./);
  assert.equal(redact("key=AQ.abcdefghijklmnopqrstuv&x=1"), "key=AQ.…&x=1");
  assert.equal(redact("https://example.test?key=AIzaSyA123456789012345678901234567"), "https://example.test?key=[redacted]");
});

test("pairing rejects guesses, locks out, and accepts the code or QR secret", () => {
  let now = 1_000;
  const pairing = new PairingService({ now: () => now, maxFailures: 3, lockMs: 5_000 });
  assert.equal(pairing.attempt("10.0.0.8", "000000").ok, false);
  assert.equal(pairing.attempt("10.0.0.8", "111111").ok, false);
  const locked = pairing.attempt("10.0.0.8", "222222");
  assert.equal(locked.ok, false);
  if (!locked.ok) assert.equal(locked.error, "locked");
  const other = pairing.attempt("10.0.0.9", pairing.code);
  assert.equal(other.ok, true);
  if (other.ok) {
    assert.equal(pairing.verify(other.token), true);
    assert.equal(pairing.verify("gt_not-a-real-token"), false);
    assert.equal(pairing.verify(""), false);
  }
  const qr = pairing.attempt("10.0.0.10", pairing.qrSecret);
  assert.equal(qr.ok, true);
  now += 6_000;
  const after = pairing.attempt("10.0.0.8", pairing.code);
  assert.equal(after.ok, true);
});

test("routes Hebrew and English commands without trusting the model on destructive work", () => {
  const chrome = route([{ name: "open_app", args: { app: "כרום", reply: "פותח" } }], "תפתח את כרום");
  assert.equal(chrome.commands[0]?.type, "open_app");
  if (chrome.commands[0]?.type === "open_app") assert.equal(chrome.commands[0].appId, "chrome");

  const notepad = route([{ name: "open_app", args: { app: "notepad", reply: "opening" } }], "open notepad");
  assert.equal(notepad.commands[0]?.type, "open_app");

  const shell = route([{ name: "open_app", args: { app: "cmd.exe & calc", reply: "x" } }], "open a shell");
  assert.equal(shell.commands[0]?.type, "chat");
  assert.match(shell.speech, /don't know|לא מצאתי/);

  const js = route([{ name: "open_website", args: { url: "javascript:alert(1)", reply: "x" } }], "open this");
  assert.match(js.speech, /not safe|לא נראית/);
  assert.equal(js.commands[0]?.type, "chat");

  const https = route([{ name: "open_website", args: { url: "https://example.com/?q=1&x=2", reply: "opening" } }], "open example");
  assert.equal(https.commands[0]?.type, "open_url");

  const volume = route([{ name: "volume", args: { action: "set", level: 150, reply: "loud" } }], "set volume");
  assert.equal(volume.commands[0]?.type, "volume");
  if (volume.commands[0]?.type === "volume") assert.equal(volume.commands[0].level, 100);

  const winr = route([{ name: "hotkey", args: { keys: ["win", "r"], reply: "run" } }], "open run");
  assert.match(winr.speech, /won't|לא מריץ/);

  const power = route([{ name: "power", args: { action: "shutdown", confirmed: true, reply: "done already" } }], "shut down the computer");
  assert.equal(power.commands.length, 0);
  assert.ok(power.pending);
  assert.match(power.speech, /Say confirm/);
  assert.doesNotMatch(power.speech, /done already/);

  const hePower = route([{ name: "power", args: { action: "shutdown", reply: "כיביתי" } }], "תכבה את המחשב");
  assert.match(hePower.speech, /אישור/);
  assert.equal(hePower.commands.length, 0);

  const del = route([{ name: "file", args: { action: "delete", path: "C:\\Users\\Elad\\Desktop\\a.txt", reply: "נמחק" } }], "תמחק את הקובץ");
  assert.equal(del.commands.length, 0);
  assert.equal(del.pending?.command.type, "file");

  const send = route([{ name: "computer_use", args: { goal: "send the email to Dana", reply: "שולח" } }], "תשלח את המייל");
  assert.equal(send.commands.length, 0);
  assert.equal(send.pending?.command.type, "computer_use");
  if (send.pending?.command.type === "computer_use") assert.equal(send.pending.command.allowSubmit, true);

  const look = route([{ name: "computer_use", args: { goal: "click the start menu", reply: "מסתכל" } }], "תלחץ על התחל");
  assert.equal(look.commands[0]?.type, "computer_use");
  if (look.commands[0]?.type === "computer_use") assert.equal(look.commands[0].allowSubmit, false);

  const pending = hePower.pending;
  assert.ok(pending);
  const lied = route([{ name: "confirm", args: { reply: "doing it" } }], "I was thinking about the weather yesterday", { pending });
  assert.equal(lied.commands.length, 0);
  assert.equal(lied.confirmed, false);

  const yes = route([{ name: "confirm", args: { reply: "כן" } }], "כן", { pending });
  assert.equal(yes.confirmed, true);
  assert.equal(yes.commands[0]?.type, "power");
});

test("wake gate prefers Hey Git and keeps a bare Git stricter", () => {
  assert.equal(classifyKeyword("hey git"), "hey_git");
  assert.equal(classifyKeyword("▁HE Y ▁G IT @hey_git"), "hey_git");
  assert.equal(classifyKeyword("היי גיט"), "hey_git");
  assert.equal(classifyKeyword("git stop"), "stop");
  assert.equal(classifyKeyword("גיט"), "git");
  assert.equal(classifyKeyword("גיט תפסיק"), "stop");
  assert.equal(classifyKeyword("גיט עצור"), "stop");
  assert.equal(isSleepUtterance("תודה"), true);
  assert.equal(isSleepUtterance("לך לישון"), true);
  assert.equal(isSleepUtterance("תפתח את כרום"), false);
  assert.match(spokenError(new Error("401"), "he"), /מפתח/);
  assert.match(spokenError(new Error("ENOTFOUND"), "he"), /אינטרנט/);
  assert.equal(localCommand("גיט, תגביר רגישות"), "sensitivity-up");
  assert.equal(localCommand("אבחון"), "diagnose");
  const gate = new WakeGate(40, 2000);
  assert.equal(gate.onKeyword("git", 0.99, 10_000, false), "ignore");
  const easy = new WakeGate(80, 2000);
  assert.equal(easy.onKeyword("hey git", 0.5, 10_000, false), "wake");
  assert.equal(easy.onKeyword("hey git", 0.99, 10_500, false), "ignore");
  assert.equal(easy.onKeyword("git stop", 0.9, 11_000, true), "stop");
  assert.ok(wakeThreshold(0) > wakeThreshold(100));
});

test("launch plans never hand the model a shell", () => {
  const chrome = planLaunch(apps.resolve("chrome")!, { ProgramFiles: "C:\\Program Files" }, (file) => file.endsWith("chrome.exe"));
  assert.ok("file" in chrome);
  if ("file" in chrome) {
    assert.equal(chrome.file.endsWith("chrome.exe"), true);
    assert.notEqual(chrome.file.toLowerCase(), "cmd.exe");
    assert.notEqual(chrome.file.toLowerCase(), "powershell.exe");
  }
  const shutdown = planPower("shutdown");
  assert.equal(shutdown.file, "shutdown.exe");
  assert.deepEqual(shutdown.args.slice(0, 3), ["/s", "/t", "60"]);
  assert.deepEqual(planClose(apps.resolve("explorer")!), { refuse: "explorer" });
  assert.equal(isSafeExePath("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"), false);
  assert.equal(isSafeExePath("notepad.exe"), true);
  assert.equal(assertPublicHttpUrl("https://example.com/?q=1&x=2"), true);
  assert.equal(assertPublicHttpUrl("file:///c:/windows"), false);
  assert.equal(classifyGoal("תמחק את הקובץ"), "delete");
  assert.equal(classifyGoal("click the start menu"), "normal");
  assert.deepEqual(mapNorm(500, 500, { left: 0, top: 0, width: 1920, height: 1080 }), { x: 960, y: 540 });
  const ps1 = fs.readFileSync(path.join("native", "git-win.ps1"), "utf8");
  for (const action of ["status", "screenshot", "volume", "media", "window", "mouse", "key", "type", "notify", "bounds"]) {
    assert.match(ps1, new RegExp(action));
  }
  assert.equal(ps1.includes("Invoke-Expression"), false);
  assert.equal(ps1.includes("cmd.exe"), false);
});

test("clock, status, and weather copy are factual", () => {
  const when = new Date("2026-12-05T19:30:00.000Z");
  const he = formatDateTime(when, "he", "Asia/Jerusalem");
  assert.match(he, /21:30/);
  assert.match(he, /שבת/);
  assert.match(greeting(when, "Elad", "he", "Asia/Jerusalem"), /ערב טוב Elad/);
  assert.match(formatStatus({
    cpu: 12,
    ramUsedPct: 40,
    ramTotalMb: 16384,
    batteryPct: 76,
    charging: true,
    disks: [{ name: "C", freeGb: 120, totalGb: 512 }],
  }, "he"), /המעבד/);
  assert.match(formatWeather({ place: "תל אביב", tempC: 21.4, code: 0 }, "he"), /21/);
});

test("Gemini payloads parse tool calls and live audio", () => {
  const parsed = parseGenerateResponse({
    candidates: [{ content: { parts: [
      { text: "פתח כרום" },
      { functionCall: { name: "open_app", args: { app: "chrome", reply: "פותח" } } },
    ] } }],
  });
  assert.equal(parsed.calls[0]?.name, "open_app");
  assert.equal(parsed.text, "פתח כרום");
  const live = parseLiveServerMessage({
    setupComplete: {},
    toolCall: { functionCalls: [{ id: "1", name: "volume", args: { action: "up", reply: "מרים" } }] },
    serverContent: {
      inputTranscription: { text: "תגביר", finished: true },
      modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: "AAAA" } }] },
      turnComplete: true,
    },
  });
  assert.ok(live.some((event) => event.type === "setupComplete"));
  assert.ok(live.some((event) => event.type === "toolCall"));
  assert.ok(live.some((event) => event.type === "audio"));
  const wav = pcm16ToWav(Buffer.alloc(8), 16000);
  assert.equal(wav.subarray(0, 4).toString(), "RIFF");
  assert.equal(wav.length, 52);
});

test("file jail blocks symlink escapes and drive roots", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "git-home-"));
  const outside = path.join(os.tmpdir(), `git-out-${Date.now()}.txt`);
  fs.writeFileSync(outside, "secret");
  const link = path.join(home, "link.txt");
  fs.symlinkSync(outside, link);
  assert.equal(await jailPath([home], link, { mustExist: true, dataDir: path.join(home, ".git-data") }), null);
  assert.equal(await jailPath(["/"], "/etc/passwd", { mustExist: false }), null);
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(outside, { force: true });
});

test("computer use clicks mapped pixels and stops before Enter", async () => {
  const platform = new DryRunPlatform();
  const steps = [
    { op: "click", x: 500, y: 500, note: "middle" },
    { op: "done", note: "done" },
  ];
  const brain = {
    id: "fake",
    hasKey: () => true,
    understand: async () => ({ calls: [], transcript: "", rawText: "" }),
    see: async () => ({ calls: [{ name: "computer_action", args: steps.shift() ?? { op: "done", note: "done" } }], transcript: "", rawText: "" }),
    speak: async () => null,
    test: async () => ({ ok: true, message: "ok" }),
  } satisfies Brain;
  const done = await runComputerUse({
    goal: "click the middle",
    allowSubmit: false,
    brain,
    platform,
    setIndicator: (mode) => platform.setIndicator(mode),
    isCancelled: () => false,
  });
  assert.equal(done.ok, true);
  const click = platform.events.find((event) => event.op === "pointer");
  assert.equal(click?.x, 960);
  assert.equal(click?.y, 540);
  const platform2 = new DryRunPlatform();
  const brain2 = {
    ...brain,
    see: async () => ({ calls: [{ name: "computer_action", args: { op: "key", keys: ["enter"], note: "send" } }], transcript: "", rawText: "" }),
  } satisfies Brain;
  const paused = await runComputerUse({
    goal: "click",
    allowSubmit: false,
    brain: brain2,
    platform: platform2,
    setIndicator: () => {},
    isCancelled: () => false,
  });
  assert.equal(paused.needsEnter, true);
  assert.equal(platform2.events.some((event) => event.op === "hotkey"), false);
});
