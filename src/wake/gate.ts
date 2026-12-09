export type WakeKind = "hey_git" | "git" | "stop";

/** Map a spotter string to a wake class. Stop wins over wake. */
export function classifyKeyword(raw: string): WakeKind | null {
  const folded = raw.toLowerCase().replace(/[_/]+/g, " ").replace(/\s+/g, " ").trim();
  if (!folded) return null;
  if (/stop|עצור|תפסיק/.test(folded) && /git|גיט|hey|היי/.test(folded)) return "stop";
  if (folded === "stop" || folded === "תפסיק" || folded === "עצור") return "stop";
  const tight = folded.replace(/\s/g, "");
  if (tight.includes("heygit") || tight.includes("heygeet") || /hey git|hey geet/.test(folded)) return "hey_git";
  if (/היי גיט|הי גיט/.test(folded)) return "hey_git";
  if (folded === "git" || folded === "גיט") return "git";
  if (folded.includes("hey") && folded.includes("git")) return "hey_git";
  return null;
}

/**
 * Higher sensitivity is easier to trigger.
 * 0 → confidence 0.95, 100 → 0.35.
 */
export function wakeThreshold(sensitivity: number): number {
  const s = Math.max(0, Math.min(100, sensitivity));
  return 0.95 - (s / 100) * 0.6;
}

export class WakeGate {
  private lastWake = 0;

  constructor(private sensitivity: number, private readonly cooldownMs = 2500) {}

  setSensitivity(value: number): void {
    this.sensitivity = Math.max(0, Math.min(100, value));
  }

  onKeyword(raw: string, confidence: number, now: number, armed: boolean): "wake" | "stop" | "ignore" {
    const kind = classifyKeyword(raw);
    if (!kind) return "ignore";
    if (kind === "stop") {
      if (armed || confidence >= 0.45) return "stop";
      return "ignore";
    }
    if (now - this.lastWake < this.cooldownMs) return "ignore";
    const bar = wakeThreshold(this.sensitivity);
    if (kind === "git") {
      if (this.sensitivity < 50) return "ignore";
      if (confidence < Math.min(0.98, bar + 0.2)) return "ignore";
    } else if (confidence < bar) {
      return "ignore";
    }
    this.lastWake = now;
    return "wake";
  }
}
