/** Accept both current Google AI Studio key formats. Never log the raw value. */

export type GeminiKeyKind = "aiza" | "aq";

export function classifyGeminiKey(raw: string): GeminiKeyKind | null {
  const key = raw.trim();
  if (!key || /\s/.test(key)) return null;
  if (/^AIza[0-9A-Za-z\-_]{20,}$/.test(key)) return "aiza";
  if (/^AQ\.[A-Za-z0-9._\-]{20,}$/.test(key)) return "aq";
  return null;
}

export function keyHint(raw: string): string {
  const key = raw.trim();
  if (!key) return "";
  const kind = classifyGeminiKey(key);
  const tail = key.slice(-4);
  if (kind === "aq") return `AQ.…${tail}`;
  if (kind === "aiza") return `AIza…${tail}`;
  return "…";
}

export function redact(text: string, secret?: string): string {
  let out = text.replace(/AIza[0-9A-Za-z\-_]{10,}/g, "AIza…");
  out = out.replace(/AQ\.[A-Za-z0-9._\-]{8,}/g, "AQ.…");
  out = out.replace(/([?&]key=)[^&\s]+/gi, "$1[redacted]");
  if (secret && secret.length > 8) out = out.split(secret).join("[key]");
  return out;
}

export function assertModelId(model: string): string {
  const id = model.trim();
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(id)) {
    throw new Error("bad model id");
  }
  return id;
}
