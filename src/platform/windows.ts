import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IndicatorMode, MediaAction, PcStatus, ScreenBounds, VolumeAction, WindowAction } from "../types.js";
import { assertProtocol, planLock, planOpenUrl, planPower } from "../apps.js";
import { assertPublicHttpUrl } from "../safety.js";
import { runProcess, spawnDetached } from "./spawn.js";
import type { ActionResult, Platform, Shot } from "./types.js";

const PS_ACTIONS = new Set(["status", "screenshot", "volume", "media", "window", "mouse", "key", "type", "notify", "bounds", "clipboard", "brightness", "uia", "uitree"]);

export class WindowsPlatform implements Platform {
  readonly kind = "windows" as const;
  private cached: ScreenBounds | null = null;

  constructor(private readonly scriptPath: string) {}

  setIndicator(_mode: IndicatorMode): void {}

  async launch(file: string, args: string[]): Promise<ActionResult> {
    await spawnDetached(file, args);
    return { ok: true, detail: file };
  }

  async openProtocol(uri: string): Promise<ActionResult> {
    if (!assertProtocol(uri) && !assertPublicHttpUrl(uri)) return { ok: false, detail: "bad uri" };
    const plan = planOpenUrl(uri);
    await spawnDetached(plan.file, plan.args);
    return { ok: true, detail: uri };
  }

  async closeImage(image: string): Promise<ActionResult> {
    if (!/^[\w.-]+\.exe$/i.test(image)) return { ok: false, detail: "bad image" };
    const result = await runProcess("taskkill.exe", ["/IM", image, "/T"]);
    return { ok: result.code === 0, detail: result.stdout || result.stderr };
  }

  media(action: MediaAction): Promise<ActionResult> {
    return this.ps("media", { op: action });
  }
  volume(action: VolumeAction, level?: number): Promise<ActionResult> {
    return this.ps("volume", { op: action, level: level ?? -1 });
  }
  window(action: WindowAction): Promise<ActionResult> {
    return this.ps("window", { op: action });
  }
  async lock(): Promise<ActionResult> {
    const plan = planLock();
    const result = await runProcess(plan.file, plan.args);
    return { ok: result.code === 0, detail: "lock" };
  }
  async power(action: "sleep" | "shutdown" | "restart" | "cancel"): Promise<ActionResult> {
    const plan = planPower(action);
    const result = await runProcess(plan.file, plan.args);
    return { ok: result.code === 0, detail: result.stdout || action };
  }
  async screenshot(): Promise<Shot> {
    const result = await this.psRaw("screenshot", {});
    const info = JSON.parse(result) as { ok?: boolean; path?: string; left: number; top: number; width: number; height: number };
    if (!info.path) throw new Error("screenshot failed");
    const png = fs.readFileSync(info.path);
    fs.rmSync(info.path, { force: true });
    const bounds = { left: info.left, top: info.top, width: info.width, height: info.height };
    this.cached = bounds;
    return { png, bounds };
  }
  async status(): Promise<PcStatus> {
    const raw = await this.psRaw("status", {});
    return JSON.parse(raw) as PcStatus;
  }
  async bounds(): Promise<ScreenBounds> {
    if (this.cached) return this.cached;
    const raw = await this.psRaw("bounds", {});
    this.cached = JSON.parse(raw) as ScreenBounds;
    return this.cached;
  }
  pointer(action: { op: "move" | "click" | "double" | "right" | "scroll" | "drag"; x: number; y: number; x2?: number; y2?: number; amount?: number }): Promise<ActionResult> {
    return this.ps("mouse", action);
  }
  hotkey(keys: string[]): Promise<ActionResult> {
    return this.ps("key", { keys });
  }
  typeText(text: string): Promise<ActionResult> {
    return this.ps("type", { text });
  }
  notify(title: string, body: string): Promise<ActionResult> {
    return this.ps("notify", { title, body });
  }
  async clipboard(action: "read" | "write", text?: string): Promise<ActionResult & { text?: string }> {
    try {
      const raw = await this.psRaw("clipboard", { action, text: text ?? "" });
      const parsed = JSON.parse(raw) as { ok?: boolean; detail?: string; text?: string };
      return { ok: parsed.ok !== false, detail: parsed.detail, text: parsed.text };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : "clipboard failed" };
    }
  }
  brightness(level: number): Promise<ActionResult> {
    return this.ps("brightness", { level });
  }
  uiClick(name: string): Promise<ActionResult> {
    return this.ps("uia", { name: name.slice(0, 80) });
  }
  async uiTree(): Promise<string> {
    try {
      const raw = await this.psRaw("uitree", {});
      const parsed = JSON.parse(raw) as { tree?: string };
      return String(parsed.tree ?? "").slice(0, 4000);
    } catch {
      return "";
    }
  }

  private async ps(action: string, payload: unknown): Promise<ActionResult> {
    try {
      const stdout = await this.psRaw(action, payload);
      const parsed = JSON.parse(stdout) as { ok?: boolean; detail?: string };
      return { ok: parsed.ok !== false, detail: parsed.detail };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : "windows action failed" };
    }
  }

  private async psRaw(action: string, payload: unknown): Promise<string> {
    if (!PS_ACTIONS.has(action)) throw new Error("bad action");
    const result = await runProcess(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", this.scriptPath, "-Action", action],
      { input: JSON.stringify(payload ?? {}), timeoutMs: action === "screenshot" ? 30000 : 20000 },
    );
    if (result.code !== 0) throw new Error(result.stderr || result.stdout || "powershell failed");
    const line = result.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? "";
    return line;
  }
}

export function picturesDir(): string {
  return path.join(os.homedir(), "Pictures", "Git");
}
