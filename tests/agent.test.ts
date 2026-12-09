import assert from "node:assert/strict";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { Brain, UnderstandRequest, UnderstandResult, VisionRequest } from "../src/brain/types.js";
import { DryRunPlatform } from "../src/platform/dryrun.js";
import { startGit } from "../src/main.js";
import { DEFAULT_SETTINGS } from "../src/settings.js";

class FakeBrain implements Brain {
  readonly id = "fake";
  understands: UnderstandRequest[] = [];
  deletePath = "";
  constructor(private readonly script: (text: string, self: FakeBrain) => UnderstandResult) {}
  hasKey(): boolean { return true; }
  understand(req: UnderstandRequest): Promise<UnderstandResult> {
    this.understands.push(req);
    if (req.audioBase64) {
      return Promise.resolve({
        calls: [{ name: "open_app", args: { app: "notepad", reply: "פותח פנקס" } }],
        transcript: "תפתח פנקס",
        rawText: "",
      });
    }
    return Promise.resolve(this.script(req.text ?? "", this));
  }
  see(_req: VisionRequest): Promise<UnderstandResult> {
    return Promise.resolve({ calls: [{ name: "computer_action", args: { op: "done", note: "done" } }], transcript: "", rawText: "" });
  }
  speak(): Promise<null> { return Promise.resolve(null); }
  test(): Promise<{ ok: boolean; message: string }> { return Promise.resolve({ ok: true, message: "pong" }); }
}

function jsonResponse(body: unknown) {
  return { ok: true, json: async () => body };
}

async function request(url: string, options: { method?: string; token?: string; body?: unknown } = {}) {
  const target = new URL(url);
  const payload = options.body === undefined ? undefined : Buffer.from(JSON.stringify(options.body));
  const lib = target.protocol === "https:" ? https : await import("node:http");
  return new Promise<{ status: number; json: any }>((resolve, reject) => {
    const req = lib.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      path: target.pathname,
      method: options.method ?? "GET",
      rejectUnauthorized: false,
      headers: {
        ...(payload ? { "content-type": "application/json", "content-length": payload.length } : {}),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(chunk as Buffer));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let parsed: unknown = text;
        try { parsed = JSON.parse(text); } catch { /* html */ }
        resolve({ status: res.statusCode ?? 0, json: parsed });
      });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test("the local dashboard routes speech and holds destructive work", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "git-home-"));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "git-data-"));
  const outside = path.join(os.tmpdir(), `git-secret-${Date.now()}.txt`);
  const inside = path.join(home, "note.txt");
  fs.writeFileSync(outside, "nope");
  fs.writeFileSync(inside, "yes");
  const platform = new DryRunPlatform();
  const brain = new FakeBrain((text, self) => {
    if (/תכבה|shutdown|shut down/.test(text)) {
      return { calls: [{ name: "power", args: { action: "shutdown", reply: "done already" } }], transcript: text, rawText: "" };
    }
    if (/פנקס|notepad/.test(text)) {
      return { calls: [{ name: "open_app", args: { app: "פנקס", reply: "פותח את פנקס הרשימות" } }], transcript: text, rawText: "" };
    }
    if (/מחק בחוץ/.test(text)) {
      return { calls: [{ name: "file", args: { action: "delete", path: outside, reply: "מוחק" } }], transcript: text, rawText: "" };
    }
    if (/מחק בפנים/.test(text)) {
      return { calls: [{ name: "file", args: { action: "delete", path: inside, reply: "מוחק" } }], transcript: text, rawText: "" };
    }
    if (/מזג/.test(text)) {
      return { calls: [{ name: "weather", args: { place: "Tel Aviv", reply: "חם" } }], transcript: text, rawText: "" };
    }
    if (/שעה/.test(text)) {
      return { calls: [{ name: "datetime", args: { reply: "צהריים" } }], transcript: text, rawText: "" };
    }
    return { calls: [{ name: "chat", args: { reply: "אני כאן" } }], transcript: text, rawText: "" };
  });
  const key = "AQ.abcdefghijklmnopqrstuv";
  const running = await startGit({
    dataDir: data,
    homeDir: home,
    platform,
    brain,
    wake: null,
    now: () => new Date("2026-12-05T19:30:00.000Z"),
    fetchImpl: (async (url: string) => {
      if (String(url).includes("geocoding")) return jsonResponse({ results: [{ name: "Tel Aviv", latitude: 32.08, longitude: 34.78 }] });
      return jsonResponse({ current: { temperature_2m: 21.2, weather_code: 0, wind_speed_10m: 8 } });
    }) as typeof fetch,
    settings: {
      ...DEFAULT_SETTINGS,
      geminiApiKey: key,
      timeZone: "Asia/Jerusalem",
      dashboardPort: 0,
      useLive: false,
      uiLanguage: "he",
    },
  });

  try {
    const health = await request(`${running.dashboardUrl}api/health`);
    assert.equal(health.status, 200);
    assert.equal(JSON.stringify(health.json).includes(key), false);

    const page = await request(`${running.dashboardUrl}`);
    assert.equal(page.status, 200);
    assert.match(String(page.json), /GIT/);

    const denied = await request(`${running.dashboardUrl}api/text`, { method: "POST", body: { text: "תפתח פנקס" } });
    assert.equal(denied.status, 401);
    const badPair = await request(`${running.dashboardUrl}api/pair`, { method: "POST", body: { code: "000000" } });
    assert.equal(badPair.status, 401);
    const paired = await request(`${running.dashboardUrl}api/pair`, { method: "POST", body: { code: running.code } });
    assert.equal(paired.status, 200);
    const token = paired.json.token as string;

    const audio = await request(`${running.dashboardUrl}api/utterance`, {
      method: "POST",
      token,
      body: { audioBase64: Buffer.from("fake-audio").toString("base64"), mimeType: "audio/wav" },
    });
    assert.equal(audio.status, 200);
    assert.match(audio.json.speech, /פנקס/);
    assert.equal(platform.events.some((event) => event.op === "launch" && event.file === "notepad.exe"), true);

    const shutdown = await request(`${running.dashboardUrl}api/text`, { method: "POST", token, body: { text: "תכבה את המחשב" } });
    assert.equal(shutdown.json.pending, true);
    assert.match(shutdown.json.speech, /אישור/);
    assert.doesNotMatch(shutdown.json.speech, /done already/);
    assert.equal(platform.events.some((event) => event.op === "power"), false);

    const callsBefore = brain.understands.length;
    const yes = await request(`${running.dashboardUrl}api/text`, { method: "POST", token, body: { text: "כן" } });
    assert.equal(brain.understands.length, callsBefore);
    assert.equal(platform.events.some((event) => event.op === "power" && event.action === "shutdown"), true);
    assert.match(yes.json.speech, /בדרך|dry-run|רשמתי/);

    const outsideAsk = await request(`${running.dashboardUrl}api/text`, { method: "POST", token, body: { text: "מחק בחוץ" } });
    assert.equal(outsideAsk.json.pending, true);
    await request(`${running.dashboardUrl}api/confirm`, { method: "POST", token, body: {} });
    assert.equal(fs.existsSync(outside), true);

    const insideAsk = await request(`${running.dashboardUrl}api/text`, { method: "POST", token, body: { text: "מחק בפנים" } });
    assert.equal(insideAsk.json.pending, true);
    const deleted = await request(`${running.dashboardUrl}api/confirm`, { method: "POST", token, body: {} });
    assert.equal(deleted.json.ok, true);
    assert.equal(fs.existsSync(inside), false);

    const clock = await request(`${running.dashboardUrl}api/text`, { method: "POST", token, body: { text: "מה השעה" } });
    assert.match(clock.json.speech, /21:30/);
    assert.doesNotMatch(clock.json.speech, /צהריים/);

    const weather = await request(`${running.dashboardUrl}api/text`, { method: "POST", token, body: { text: "מה מזג האוויר" } });
    assert.match(weather.json.speech, /21/);

    const status = await request(`${running.dashboardUrl}api/local/status`, { token });
    assert.equal(status.status, 200);
    assert.equal(JSON.stringify(status.json).includes(key), false);
    assert.equal(status.json.platform, "dry-run");
  } finally {
    await running.stop();
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(data, { recursive: true, force: true });
    fs.rmSync(outside, { force: true });
  }
});

test("settings stay locked until the PIN after enrollment", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "git-set-"));
  const running = await startGit({
    dataDir: data,
    homeDir: data,
    platform: new DryRunPlatform(),
    brain: new FakeBrain(() => ({ calls: [{ name: "chat", args: { reply: "ok" } }], transcript: "", rawText: "" })),
    wake: null,
    settings: { ...DEFAULT_SETTINGS, dashboardPort: 0, useLive: false, geminiApiKey: "" },
  });
  try {
    const open = await request(`${running.dashboardUrl}api/local/settings`, {
      method: "POST",
      token: running.agent["pairingCode"] ? "" : "",
    });
    const local = running.agent;
    local.enrollPin("1357");
    assert.equal(local.settingsLocked(), true);
    const denied = await request(`${running.dashboardUrl}api/local/settings`, {
      method: "POST",
      token: (await request(`${running.dashboardUrl}api/local/status`)).status === 401 ? "" : "",
      body: { city: "Haifa" },
    });
    void open;
    const status = await request(`${running.dashboardUrl}api/local/status`);
    assert.equal(status.status, 401);
    const minted = await request(`${running.dashboardUrl}api/pair`, { method: "POST", body: { code: running.code } });
    const token = minted.json.token as string;
    const blocked = await request(`${running.dashboardUrl}api/local/settings`, { method: "POST", token, body: { city: "Haifa" } });
    assert.equal(blocked.status, 403);
    const allowed = await request(`${running.dashboardUrl}api/local/settings`, { method: "POST", token, body: { city: "Haifa", pin: "1357" } });
    assert.equal(allowed.status, 200);
    assert.equal(running.agent.settings.city, "Haifa");
    assert.equal(denied.status, 401);
  } finally {
    await running.stop();
    fs.rmSync(data, { recursive: true, force: true });
  }
});
