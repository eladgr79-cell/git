import WebSocket from "ws";
import { TOOLS, systemPrompt } from "./tools.js";
import { parseLiveServerMessage, type LiveEvent } from "./parse.js";
import { redact } from "../secrets.js";
import type { FnCall } from "./types.js";

export interface LiveOpenOptions {
  apiKey: string;
  model: string;
  fallbackModel: string;
  voice: string;
  memory: string;
  appList: string;
  macroList: string;
  pending?: string;
  onEvent: (event: LiveEvent) => void;
}

/**
 * Gemini Live session from the PC. Audio is PCM 16 kHz in, 24 kHz out.
 * AQ. keys are sent as x-goog-api-key, never as Authorization: Bearer.
 * The documented websocket also accepts ?key=. We try the header first for AQ keys
 * because a bearer-style query has rejected some new keys, then the query form.
 */
export class GeminiLiveSession {
  private socket: WebSocket | null = null;
  private opened = false;
  private key = "";
  private closing = false;
  private retries = 0;

  constructor(private readonly opts: LiveOpenOptions) {}

  async open(): Promise<void> {
    this.key = this.opts.apiKey.trim();
    const preferHeader = this.key.startsWith("AQ.");
    try {
      await this.connect(this.opts.model, preferHeader ? "header" : "query");
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!/401|403|unauth/i.test(message)) {
        if (/not found|unsupported model|404/i.test(message) && this.opts.fallbackModel !== this.opts.model) {
          await this.connect(this.opts.fallbackModel, preferHeader ? "header" : "query");
          return;
        }
      }
      const other = preferHeader ? "query" : "header";
      await this.connect(this.opts.model, other);
    }
  }

  sendPcm(base64: string): void {
    this.send({ realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: base64 } } });
  }

  sendToolResponse(calls: FnCall[], text: string): void {
    this.send({
      toolResponse: {
        functionResponses: calls.map((call) => ({
          id: call.id,
          name: call.name,
          response: { result: text },
        })),
      },
    });
  }

  close(): void {
    this.closing = true;
    this.dropSocket();
  }

  private dropSocket(): void {
    const socket = this.socket;
    this.socket = null;
    socket?.removeAllListeners();
    socket?.close();
  }

  private send(payload: unknown): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(payload));
  }

  private connect(model: string, mode: "header" | "query"): Promise<void> {
    this.dropSocket();
    const base = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
    const url = mode === "query" ? `${base}?key=${encodeURIComponent(this.key)}` : base;
    const headers = mode === "header" ? { "x-goog-api-key": this.key } : undefined;
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url, { headers, handshakeTimeout: 15000 });
      this.socket = socket;
      let settled = false;
      const fail = (message: string) => {
        if (settled) return;
        settled = true;
        socket.close();
        reject(new Error(redact(message, this.key)));
      };
      socket.on("unexpected-response", (_req, res) => {
        fail(`HTTP ${res.statusCode ?? 0}`);
      });
      socket.on("error", (error) => fail(redact(String(error.message ?? error), this.key)));
      socket.on("close", () => {
        if (!this.opened) {
          fail("closed before setup");
          return;
        }
        if (this.closing || this.retries >= 3) {
          if (!this.closing) this.opts.onEvent({ type: "error", message: "live-drop" });
          return;
        }
        this.retries += 1;
        const wait = 400 * 2 ** this.retries;
        setTimeout(() => {
          if (this.closing) return;
          void this.open().catch(() => this.opts.onEvent({ type: "error", message: "live-drop" }));
        }, wait);
      });
      socket.on("message", (data) => {
        let json: unknown;
        try {
          json = JSON.parse(data.toString());
        } catch {
          return;
        }
        const events = parseLiveServerMessage(json);
        for (const event of events) {
          if (event.type === "setupComplete" && !settled) {
            settled = true;
            this.opened = true;
            resolve();
          }
          if (event.type === "error" && !this.opened) fail(event.message);
          this.opts.onEvent(event);
        }
      });
      socket.on("open", () => {
        const blockingTools = TOOLS.map((tool) => ({ ...tool, behavior: "BLOCKING" }));
        socket.send(JSON.stringify({
          setup: {
            model: `models/${model}`,
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.opts.voice || "Charon" } } },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [{
                text: systemPrompt({
                  memory: this.opts.memory,
                  appList: this.opts.appList,
                  macroList: this.opts.macroList,
                  pending: this.opts.pending,
                }),
              }],
            },
            tools: [{ functionDeclarations: blockingTools }],
          },
        }));
      });
    });
  }
}
