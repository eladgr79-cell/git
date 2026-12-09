import type { Settings } from "../types.js";
import { pcm16ToWav } from "../wav.js";
import { assertModelId, classifyGeminiKey, redact } from "../secrets.js";
import { TOOLS, UI_TOOL, systemPrompt } from "./tools.js";
import { geminiErrorMessage, parseGenerateResponse } from "./parse.js";
import type { Brain, UnderstandRequest, UnderstandResult, VisionRequest } from "./types.js";

const HOST = "https://generativelanguage.googleapis.com/v1beta/models";

export class GeminiBrain implements Brain {
  readonly id = "gemini";

  constructor(
    private readonly getSettings: () => Settings,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  hasKey(): boolean {
    return classifyGeminiKey(this.getSettings().geminiApiKey) !== null;
  }

  async understand(req: UnderstandRequest): Promise<UnderstandResult> {
    const settings = this.getSettings();
    const prompt = systemPrompt({
      memory: req.memory,
      appList: req.appList,
      macroList: req.macroList,
      pending: req.pending,
    });
    const parts: Record<string, unknown>[] = [];
    if (req.audioBase64) {
      parts.push({ inlineData: { mimeType: req.mimeType || "audio/wav", data: req.audioBase64 } });
      parts.push({
        text: "The audio is the user's request. Transcribe it mentally and call one tool. The transcript should be the user's words.",
      });
    } else {
      parts.push({ text: req.text || "" });
    }
    const contents = [
      ...req.history.slice(-8).map((turn) => ({ role: turn.role === "model" ? "model" : "user", parts: [{ text: turn.text }] })),
      { role: "user", parts },
    ];
    const body = await this.generate(settings.geminiModel, {
      systemInstruction: { parts: [{ text: prompt }] },
      contents,
      tools: [{ functionDeclarations: TOOLS }],
      toolConfig: { functionCallingConfig: { mode: "ANY" } },
    });
    const parsed = parseGenerateResponse(body);
    const transcript = req.text?.trim() || guessTranscript(parsed.text);
    return { calls: parsed.calls, transcript, rawText: parsed.text };
  }

  async see(req: VisionRequest): Promise<UnderstandResult> {
    const settings = this.getSettings();
    const text = [
      `Goal: ${req.goal}`,
      `Step ${req.step}. Return exactly one computer_action.`,
      "Coordinates are 0-1000 on this screenshot. When the goal is finished, op=done.",
      "Do not request a shell. Enter is only for submitting if the goal explicitly sends or confirms.",
      "Prefer op=click_name with the control's visible name when the UI tree lists it. Use pixels when it does not.",
      "After each step, look at the new screenshot and the UI tree and confirm the last action worked before continuing.",
      req.uiTree ? `UI tree:\n${req.uiTree}` : "",
      req.feedback ? `Last step: ${req.feedback}` : "",
    ].filter(Boolean).join("\n");
    const body = await this.generate(settings.geminiModel, {
      contents: [
        {
          role: "user",
          parts: [{ inlineData: { mimeType: "image/png", data: req.pngBase64 } }, { text }],
        },
      ],
      tools: [{ functionDeclarations: [UI_TOOL] }],
      toolConfig: { functionCallingConfig: { mode: "ANY" } },
    });
    const parsed = parseGenerateResponse(body);
    return { calls: parsed.calls, transcript: "", rawText: parsed.text };
  }

  async speak(text: string, _lang: string): Promise<{ wav: Buffer } | null> {
    const settings = this.getSettings();
    if (!this.hasKey() || !text.trim()) return null;
    try {
      const body = await this.generate(settings.geminiTtsModel, {
        contents: [{ role: "user", parts: [{ text }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: settings.ttsVoice || "Charon" } } },
        },
      });
      const audio = extractAudio(body);
      if (!audio) return null;
      const pcm = Buffer.from(audio.data, "base64");
      const rate = /rate=(\d+)/.exec(audio.mimeType)?.[1];
      return { wav: pcm16ToWav(pcm, rate ? Number(rate) : 24000) };
    } catch {
      return null;
    }
  }

  async test(): Promise<{ ok: boolean; message: string }> {
    if (!this.hasKey()) return { ok: false, message: "missing key" };
    try {
      const body = await this.generate(this.getSettings().geminiModel, {
        contents: [{ role: "user", parts: [{ text: "Reply with the single word pong." }] }],
      });
      const parsed = parseGenerateResponse(body);
      return { ok: true, message: parsed.text.slice(0, 120) || "ok" };
    } catch (error) {
      return { ok: false, message: redact(error instanceof Error ? error.message : "request failed", this.getSettings().geminiApiKey) };
    }
  }

  private async generate(model: string, payload: unknown): Promise<unknown> {
    const settings = this.getSettings();
    const key = settings.geminiApiKey.trim();
    if (!classifyGeminiKey(key)) throw new Error("missing key");
    const id = assertModelId(model);
    const url = `${HOST}/${encodeURIComponent(id)}:generateContent`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": key,
        },
        body: JSON.stringify(payload),
      });
    } catch (error) {
      throw new Error(redact(error instanceof Error ? error.message : "network", key));
    }
    const text = await response.text();
    let json: unknown = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = {};
    }
    if (!response.ok) {
      throw new Error(redact(geminiErrorMessage(json, response.status), key));
    }
    return json;
  }
}

function guessTranscript(text: string): string {
  return text.split("\n")[0]?.slice(0, 400) ?? "";
}

function extractAudio(body: unknown): { data: string; mimeType: string } | null {
  const parsed = body as { candidates?: { content?: { parts?: Record<string, unknown>[] } }[] };
  const parts = parsed.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    const inline = (part.inlineData ?? part.inline_data) as { data?: string; mimeType?: string; mime_type?: string } | undefined;
    if (inline?.data) return { data: inline.data, mimeType: inline.mimeType ?? inline.mime_type ?? "audio/pcm;rate=24000" };
  }
  return null;
}
