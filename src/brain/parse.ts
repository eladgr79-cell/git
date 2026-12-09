import type { FnCall } from "./types.js";

export interface ParsedGenerate {
  calls: FnCall[];
  text: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asArgs(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return asRecord(parsed) ?? {};
    } catch {
      return {};
    }
  }
  return asRecord(value) ?? {};
}

export function parseGenerateResponse(body: unknown): ParsedGenerate {
  const root = asRecord(body) ?? {};
  const candidates = Array.isArray(root.candidates) ? root.candidates : [];
  const first = asRecord(candidates[0]) ?? {};
  const content = asRecord(first.content) ?? {};
  const parts = Array.isArray(content.parts) ? content.parts : [];
  const calls: FnCall[] = [];
  const texts: string[] = [];
  for (const part of parts) {
    const rec = asRecord(part);
    if (!rec) continue;
    if (typeof rec.text === "string") texts.push(rec.text);
    const call = asRecord(rec.functionCall) ?? asRecord(rec.function_call);
    if (call && typeof call.name === "string") {
      calls.push({ name: call.name, args: asArgs(call.args), id: typeof call.id === "string" ? call.id : undefined });
    }
  }
  return { calls, text: texts.join("\n").trim() };
}

export type LiveEvent =
  | { type: "setupComplete" }
  | { type: "audio"; mimeType: string; data: string }
  | { type: "inputTranscript"; text: string; finished: boolean }
  | { type: "outputTranscript"; text: string; finished: boolean }
  | { type: "toolCall"; calls: FnCall[] }
  | { type: "turnComplete" }
  | { type: "interrupted" }
  | { type: "error"; message: string };

export function parseLiveServerMessage(body: unknown): LiveEvent[] {
  const root = asRecord(body) ?? {};
  const events: LiveEvent[] = [];
  if (root.setupComplete || root.setup_complete) events.push({ type: "setupComplete" });
  const error = asRecord(root.error);
  if (error) events.push({ type: "error", message: String(error.message ?? error.status ?? "live error") });

  const tool = asRecord(root.toolCall) ?? asRecord(root.tool_call);
  if (tool) {
    const list = (tool.functionCalls ?? tool.function_calls) as unknown;
    const calls: FnCall[] = [];
    if (Array.isArray(list)) {
      for (const item of list) {
        const rec = asRecord(item);
        if (!rec || typeof rec.name !== "string") continue;
        calls.push({ name: rec.name, args: asArgs(rec.args), id: typeof rec.id === "string" ? rec.id : undefined });
      }
    }
    if (calls.length) events.push({ type: "toolCall", calls });
  }

  const server = asRecord(root.serverContent) ?? asRecord(root.server_content);
  if (server) {
    if (server.interrupted) events.push({ type: "interrupted" });
    const input = asRecord(server.inputTranscription) ?? asRecord(server.input_transcription);
    if (input && typeof input.text === "string") {
      events.push({ type: "inputTranscript", text: input.text, finished: Boolean(input.finished) });
    }
    const output = asRecord(server.outputTranscription) ?? asRecord(server.output_transcription);
    if (output && typeof output.text === "string") {
      events.push({ type: "outputTranscript", text: output.text, finished: Boolean(output.finished) });
    }
    const turn = asRecord(server.modelTurn) ?? asRecord(server.model_turn);
    const parts = turn && Array.isArray(turn.parts) ? turn.parts : [];
    for (const part of parts) {
      const rec = asRecord(part);
      if (!rec) continue;
      const inline = asRecord(rec.inlineData) ?? asRecord(rec.inline_data);
      if (inline && typeof inline.data === "string") {
        events.push({ type: "audio", mimeType: String(inline.mimeType ?? inline.mime_type ?? "audio/pcm;rate=24000"), data: inline.data });
      }
    }
    if (server.turnComplete || server.turn_complete) events.push({ type: "turnComplete" });
  }
  return events;
}

export function geminiErrorMessage(body: unknown, status: number): string {
  const root = asRecord(body);
  const error = root ? asRecord(root.error) : null;
  const message = error && typeof error.message === "string" ? error.message : `HTTP ${status}`;
  return message.slice(0, 300);
}
