import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { GitAgent, type ClientEvent } from "./agent.js";
import { bearer, clientIp, readBody, sendJson, sendText } from "./httputil.js";
import { keyHint } from "./secrets.js";
import { PairingService } from "./pairing.js";
import { bufferToPcm } from "./wav.js";
import { assessLiveness, faceTemplate, type Point } from "./biometric/signals.js";
import { exportDiagnostics, runDiagnostics } from "./diagnose.js";

function bodyContainsMedia(body: object): boolean {
  const keys = Object.keys(body).map((key) => key.toLowerCase());
  return keys.some((key) => /image|photo|jpeg|png|audio|wav|pcm/.test(key));
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".crt": "application/x-x509-ca-cert",
};

export interface Servers {
  dashboardPort: number;
  close: () => Promise<void>;
}

export async function listenServers(opts: {
  agent: GitAgent;
  pairing: PairingService;
  localToken: string;
  dashboardDir: string;
  dashboardPort: number;
  modelsDir: string;
}): Promise<Servers> {
  const wssClients = new Set<WebSocket>();

  const broadcast = (event: ClientEvent) => {
    const data = JSON.stringify(event);
    for (const socket of wssClients) {
      if (socket.readyState === socket.OPEN) socket.send(data);
    }
  };
  const unsubscribe = opts.agent.subscribe(broadcast);

  async function control(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
    if (req.method === "GET" && url.pathname === "/api/health") {
      sendJson(res, 200, { ok: true, name: "Git" });
      return true;
    }
    if (req.method === "POST" && url.pathname === "/api/pair") {
      const body = JSON.parse((await readBody(req, 4096)).toString("utf8") || "{}") as { code?: string };
      const result = opts.pairing.attempt(clientIp(req), String(body.code ?? ""));
      if (!result.ok) {
        sendJson(res, result.error === "locked" ? 429 : 401, result);
        return true;
      }
      sendJson(res, 200, { token: result.token, uiLanguage: opts.agent.settings.uiLanguage });
      return true;
    }
    const owned = url.pathname === "/api/text" || url.pathname === "/api/utterance" || url.pathname === "/api/confirm" || url.pathname === "/api/cancel" || url.pathname === "/api/stop";
    if (!owned) return false;
    if (!opts.pairing.verify(bearer(req))) {
      sendJson(res, 401, { error: "unauthorized" });
      return true;
    }
    if (req.method === "POST" && url.pathname === "/api/text") {
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}") as { text?: string };
      const result = await opts.agent.handleText(String(body.text ?? ""));
      opts.agent.publish(result);
      sendJson(res, 200, publicTurn(result));
      return true;
    }
    if (req.method === "POST" && url.pathname === "/api/utterance") {
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}") as { audioBase64?: string; mimeType?: string };
      const audio = Buffer.from(String(body.audioBase64 ?? ""), "base64");
      const mime = String(body.mimeType || "audio/webm");
      if (!audio.length || !/^audio\/[a-z0-9.+-]+$/i.test(mime)) {
        sendJson(res, 400, { error: "bad_audio" });
        return true;
      }
      const result = await opts.agent.handleAudio(audio, mime);
      opts.agent.publish(result);
      sendJson(res, 200, publicTurn(result));
      return true;
    }
    if (req.method === "POST" && url.pathname === "/api/confirm") {
      const result = await opts.agent.confirm();
      opts.agent.publish(result);
      sendJson(res, 200, publicTurn(result));
      return true;
    }
    if (req.method === "POST" && url.pathname === "/api/cancel") {
      const result = await opts.agent.cancel();
      opts.agent.publish(result);
      sendJson(res, 200, publicTurn(result));
      return true;
    }
    if (req.method === "POST" && url.pathname === "/api/stop") {
      const result = await opts.agent.stop("button");
      opts.agent.publish(result);
      sendJson(res, 200, publicTurn(result));
      return true;
    }
    if (req.method === "POST" && (url.pathname === "/api/biometric/pin" || url.pathname === "/api/biometric/face")) {
      const body = JSON.parse((await readBody(req, 256 * 1024)).toString("utf8") || "{}") as { pin?: string; embedding?: number[] };
      if (bodyContainsMedia(body)) {
        sendJson(res, 400, { error: "media_not_accepted" });
        return true;
      }
      const result = url.pathname.endsWith("pin")
        ? await opts.agent.unlockWithPin(String(body.pin ?? ""))
        : await opts.agent.unlockWithFace(Array.isArray(body.embedding) ? body.embedding.map(Number) : []);
      opts.agent.publish(result);
      sendJson(res, 200, publicTurn(result));
      return true;
    }
    sendJson(res, 404, { error: "not_found" });
    return true;
  }

  const dashboard = http.createServer((req, res) => {
    void handleDash(req, res).catch((error) => {
      if (!res.headersSent) sendJson(res, 500, { error: "internal" });
    });
  });

  async function handleDash(req: http.IncomingMessage, res: http.ServerResponse) {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html" || url.pathname === "/dashboard.html" || url.pathname === "/overlay.html" || url.pathname === "/mic.html")) {
      const name = url.pathname === "/overlay.html" ? "overlay.html" : url.pathname === "/mic.html" ? "mic.html" : fs.existsSync(path.join(opts.dashboardDir, "dashboard.html")) ? "dashboard.html" : "index.html";
      const file = path.join(opts.dashboardDir, name);
      if (!fs.existsSync(file)) {
        sendJson(res, 404, { error: "not_found" });
        return;
      }
      const html = fs.readFileSync(file, "utf8").replaceAll("__GIT_TOKEN__", opts.localToken).replaceAll("__SURFACE__", url.pathname === "/overlay.html" ? "overlay" : "dash");
      sendText(res, 200, html, "text/html; charset=utf-8");
      return;
    }
    if (req.method === "GET" && (url.pathname === "/dashboard.js" || url.pathname === "/dashboard.css")) {
      serveStatic(opts.dashboardDir, url.pathname, res);
      return;
    }
    if (req.method === "GET" && !url.pathname.startsWith("/api/")) {
      const rel = decodeURIComponent(url.pathname);
      const file = path.resolve(opts.dashboardDir, rel.replace(/^\/+/, ""));
      if (file.startsWith(path.resolve(opts.dashboardDir)) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        serveStatic(opts.dashboardDir, url.pathname, res);
        return;
      }
    }
    if (await control(req, res, url)) return;
    if (!opts.pairing.verify(bearer(req))) {
      sendJson(res, 401, { error: "unauthorized" });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/local/status") {
      sendJson(res, 200, {
        code: opts.pairing.code,
        hasKey: opts.agent.brain.hasKey(),
        keyHint: keyHint(opts.agent.settings.geminiApiKey),
        uiLanguage: opts.agent.settings.uiLanguage,
        ownerName: opts.agent.settings.ownerName,
        city: opts.agent.settings.city,
        timeZone: opts.agent.settings.timeZone,
        wakeSensitivity: opts.agent.settings.wakeSensitivity,
        wakeEnabled: opts.agent.settings.wakeEnabled,
        openAtLogin: opts.agent.settings.openAtLogin,
        onboarded: opts.agent.settings.onboarded,
        wakeAvailable: opts.agent.wakeAvailable,
        useLive: opts.agent.settings.useLive,
        ttsVoice: opts.agent.settings.ttsVoice,
        visual: opts.agent.settings.visual,
        confirmBeforeEnter: opts.agent.settings.confirmBeforeEnter,
        geminiModel: opts.agent.settings.geminiModel,
        geminiLiveModel: opts.agent.settings.geminiLiveModel,
        platform: opts.agent.platform.kind,
        customApps: opts.agent.settings.customApps,
        macros: opts.agent.settings.macros,
        log: opts.agent.recentLog(),
        biometric: opts.agent.biometricStatus(),
        allowGuests: opts.agent.settings.allowGuests,
        voiceStrictness: opts.agent.settings.voiceStrictness,
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/local/biometric/pin") {
      const body = JSON.parse((await readBody(req, 4096)).toString("utf8") || "{}") as { pin?: string };
      try {
        opts.agent.enrollPin(String(body.pin ?? ""));
        sendJson(res, 200, { ok: true });
      } catch {
        sendJson(res, 400, { error: "bad_pin" });
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/local/biometric/face") {
      const body = JSON.parse((await readBody(req, 2 * 1024 * 1024)).toString("utf8") || "{}") as { embedding?: number[]; frames?: Point[][] };
      if (bodyContainsMedia(body)) {
        sendJson(res, 400, { error: "media_not_accepted" });
        return;
      }
      try {
        let embedding = Array.isArray(body.embedding) ? body.embedding.map(Number) : [];
        if (Array.isArray(body.frames)) {
          const live = assessLiveness(body.frames);
          if (!live.ok) {
            sendJson(res, 400, { error: "liveness" });
            return;
          }
          embedding = faceTemplate(body.frames.at(-1) ?? []) ?? [];
        }
        opts.agent.enrollFace(embedding);
        sendJson(res, 200, { ok: true });
      } catch (error) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : "bad_face" });
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/local/biometric/voice") {
      const body = JSON.parse((await readBody(req, 2 * 1024 * 1024)).toString("utf8") || "{}") as { pcmBase64?: string };
      const pcm = bufferToPcm(Buffer.from(String(body.pcmBase64 ?? ""), "base64"));
      if (pcm.length < 1600 || pcm.length > 16000 * 12) {
        sendJson(res, 400, { error: "bad_audio" });
        return;
      }
      try {
        opts.agent.enrollVoice(pcm);
        sendJson(res, 200, { ok: true });
      } catch (error) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : "bad_voice" });
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/local/settings") {
      const patch = JSON.parse((await readBody(req, 1024 * 1024)).toString("utf8") || "{}") as Record<string, unknown>;
      if (opts.agent.settingsLocked()) {
        const pin = String(patch.pin ?? "");
        delete patch.pin;
        const unlocked = pin ? await opts.agent.unlockWithPin(pin) : { ok: false };
        if (!unlocked.ok) {
          sendJson(res, 403, { error: "biometric" });
          return;
        }
      }
      const saved = opts.agent.updateSettings(patch);
      if (!saved.ok) {
        sendJson(res, 400, saved);
        return;
      }
      sendJson(res, 200, { ok: true, hasKey: opts.agent.brain.hasKey(), keyHint: keyHint(opts.agent.settings.geminiApiKey) });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/local/diagnose") {
      sendJson(res, 200, { checks: await runDiagnostics(opts.agent, opts.modelsDir) });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/local/diagnose/export") {
      const file = await exportDiagnostics(opts.agent, opts.modelsDir);
      sendJson(res, 200, { ok: true, file });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/local/memory") {
      sendJson(res, 200, { hits: opts.agent.searchMemory(url.searchParams.get("q") ?? undefined) });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/local/memory/clear") {
      if (opts.agent.settingsLocked()) {
        sendJson(res, 403, { error: "biometric" });
        return;
      }
      opts.agent.clearMemory();
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/local/test") {
      sendJson(res, 200, await opts.agent.brain.test());
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/local/rotate") {
      opts.pairing.rotate();
      sendJson(res, 200, { ok: true, code: opts.pairing.code });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/local/unpair") {
      opts.pairing.unpairAll();
      sendJson(res, 200, { ok: true, code: opts.pairing.code });
      return;
    }
    sendJson(res, 404, { error: "not_found" });
  }

  const wss = new WebSocketServer({ server: dashboard, path: "/ws" });
  wss.on("connection", (socket) => {
    let authed = false;
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const timer = setTimeout(() => {
      if (!authed) socket.close();
    }, 8000);
    socket.on("message", (data, isBinary) => {
      if (!authed) {
        try {
          const msg = JSON.parse(data.toString()) as { type?: string; token?: string };
          if (msg.type === "auth" && opts.pairing.verify(String(msg.token ?? ""))) {
            authed = true;
            clearTimeout(timer);
            wssClients.add(socket);
            opts.agent.openEar(id);
            socket.send(JSON.stringify({ type: "ready", wakeAvailable: opts.agent.wakeAvailable }));
          } else socket.close();
        } catch {
          socket.close();
        }
        return;
      }
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        opts.agent.notePcm(id, bufferToPcm(buf));
        return;
      }
      try {
        const msg = JSON.parse(data.toString()) as { type?: string; active?: boolean; text?: string; value?: number };
        if (msg.type === "ptt") opts.agent.setPtt(id, Boolean(msg.active));
        if (msg.type === "stop") void opts.agent.stop("socket").then((result) => opts.agent.publish(result));
        if (msg.type === "confirm") void opts.agent.confirm().then((result) => opts.agent.publish(result));
        if (msg.type === "cancel") void opts.agent.cancel().then((result) => opts.agent.publish(result));
        if (msg.type === "text" && msg.text) void opts.agent.handleText(msg.text).then((result) => opts.agent.publish(result));
        if (msg.type === "sensitivity") opts.agent.updateSettings({ wakeSensitivity: Number(msg.value) });
      } catch {
        socket.send(JSON.stringify({ type: "error", message: "bad message" }));
      }
    });
    socket.on("close", () => {
      clearTimeout(timer);
      wssClients.delete(socket);
      if (authed) opts.agent.closeEar(id);
    });
  });

  const dashboardPort = await listen(dashboard, "127.0.0.1", opts.dashboardPort);

  return {
    dashboardPort,
    close: async () => {
      unsubscribe();
      for (const socket of wssClients) socket.close();
      wss.close();
      await closeServer(dashboard);
    },
  };
}

function publicTurn(result: { ok: boolean; speech: string; lang: string; transcript: string; pending: boolean; state: string; audioWav?: Buffer | null }) {
  return {
    ok: result.ok,
    speech: result.speech,
    lang: result.lang,
    transcript: result.transcript,
    pending: result.pending,
    state: result.state,
    audioBase64: result.audioWav ? result.audioWav.toString("base64") : undefined,
  };
}

function serveStatic(root: string, pathname: string, res: http.ServerResponse): void {
  const rel = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
  const file = path.resolve(root, rel);
  const base = path.resolve(root);
  if (file !== base && !file.startsWith(base + path.sep)) {
    sendJson(res, 403, { error: "forbidden" });
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    sendJson(res, 404, { error: "not_found" });
    return;
  }
  const ext = path.extname(file);
  const body = fs.readFileSync(file);
  res.writeHead(200, {
    "content-type": MIME[ext] ?? "application/octet-stream",
    "content-length": body.length,
    "cache-control": "no-cache",
    "content-security-policy": "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; manifest-src 'self'",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  });
  res.end(body);
}

function listen(server: http.Server, host: string, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE" && port !== 0) {
        server.listen(0, host);
        return;
      }
      reject(error);
    };
    server.once("error", onError);
    server.listen(port, host, () => {
      server.off("error", onError);
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : port);
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

export function here(...parts: string[]): string {
  const url = import.meta.url;
  if (url) {
    try {
      return path.resolve(path.dirname(fileURLToPath(url)), ...parts);
    } catch {
      /* the Electron bundle has no import.meta */
    }
  }
  return path.resolve(process.cwd(), ...parts);
}
