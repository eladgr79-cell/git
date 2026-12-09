import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface PairResult {
  ok: true;
  token: string;
}

export interface PairFailure {
  ok: false;
  error: "bad_code" | "locked";
  retryInMs?: number;
}

interface SessionFile {
  code: string;
  qrSecret: string;
  hashes: string[];
  failures: Record<string, { count: number; lockedUntil: number }>;
}

function sha(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function randomCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

function randomSecret(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export class PairingService {
  code: string;
  qrSecret: string;
  private hashes = new Set<string>();
  private failures = new Map<string, { count: number; lockedUntil: number }>();

  constructor(
    private readonly opts: {
      now?: () => number;
      maxFailures?: number;
      lockMs?: number;
      file?: string;
    } = {},
  ) {
    this.code = randomCode();
    this.qrSecret = randomSecret();
    if (opts.file) this.load(opts.file);
  }

  private now(): number {
    return this.opts.now?.() ?? Date.now();
  }

  private max(): number {
    return this.opts.maxFailures ?? 8;
  }

  private lockMs(): number {
    return this.opts.lockMs ?? 5 * 60 * 1000;
  }

  attempt(ip: string, secret: string): PairResult | PairFailure {
    const slot = this.failures.get(ip) ?? { count: 0, lockedUntil: 0 };
    const now = this.now();
    if (slot.lockedUntil > now) {
      return { ok: false, error: "locked", retryInMs: slot.lockedUntil - now };
    }
    const presented = secret.trim();
    const codeOk = presented.length === this.code.length && safeEqual(presented, this.code);
    const qrOk = presented.length === this.qrSecret.length && safeEqual(presented, this.qrSecret);
    if (!codeOk && !qrOk) {
      slot.count += 1;
      if (slot.count >= this.max()) {
        slot.lockedUntil = now + this.lockMs();
        slot.count = 0;
        this.failures.set(ip, slot);
        this.save();
        return { ok: false, error: "locked", retryInMs: this.lockMs() };
      }
      this.failures.set(ip, slot);
      this.save();
      return { ok: false, error: "bad_code" };
    }
    this.failures.delete(ip);
    const token = `gt_${crypto.randomBytes(24).toString("hex")}`;
    this.hashes.add(sha(token));
    this.save();
    return { ok: true, token };
  }

  /** Dashboard session. Only the process on this PC can call this. */
  mintLocal(): string {
    const token = `gt_${crypto.randomBytes(24).toString("hex")}`;
    this.hashes.add(sha(token));
    this.save();
    return token;
  }

  verify(token: string): boolean {
    if (!token.startsWith("gt_")) return false;
    const digest = sha(token);
    for (const saved of this.hashes) {
      if (safeEqual(saved, digest)) return true;
    }
    return false;
  }

  rotate(): void {
    this.code = randomCode();
    this.qrSecret = randomSecret();
    this.save();
  }

  unpairAll(): void {
    this.hashes.clear();
    this.rotate();
  }

  qrUrl(origin: string): string {
    const url = new URL(origin);
    url.searchParams.set("pair", this.qrSecret);
    return url.toString();
  }

  private load(file: string): void {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8")) as SessionFile;
      if (typeof raw.code === "string" && /^\d{6}$/.test(raw.code)) this.code = raw.code;
      if (typeof raw.qrSecret === "string" && raw.qrSecret.length > 16) this.qrSecret = raw.qrSecret;
      if (Array.isArray(raw.hashes)) this.hashes = new Set(raw.hashes.filter((h) => typeof h === "string"));
    } catch {
      /* fresh pairing */
    }
  }

  private save(): void {
    if (!this.opts.file) return;
    const body: SessionFile = {
      code: this.code,
      qrSecret: this.qrSecret,
      hashes: [...this.hashes],
      failures: Object.fromEntries(this.failures),
    };
    fs.mkdirSync(path.dirname(this.opts.file), { recursive: true, mode: 0o700 });
    const tmp = `${this.opts.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(body), { mode: 0o600 });
    fs.renameSync(tmp, this.opts.file);
  }
}
