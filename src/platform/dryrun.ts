import type { IndicatorMode, MediaAction, PcStatus, ScreenBounds, VolumeAction, WindowAction } from "../types.js";
import type { ActionResult, Platform, Shot } from "./types.js";

export const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export class DryRunPlatform implements Platform {
  readonly kind = "dry-run" as const;
  events: Record<string, unknown>[] = [];
  indicator: IndicatorMode = "off";
  readonly boundsValue: ScreenBounds = { left: 0, top: 0, width: 1920, height: 1080 };

  private note(op: string, extra: Record<string, unknown> = {}): ActionResult {
    const action = extra.op;
    const rest = { ...extra };
    delete rest.op;
    this.events.push({ op, ...(action === undefined ? {} : { action }), ...rest });
    return { ok: true, dryRun: true, detail: op };
  }

  launch(file: string, args: string[]): Promise<ActionResult> {
    return Promise.resolve(this.note("launch", { file, args }));
  }
  openProtocol(uri: string): Promise<ActionResult> {
    return Promise.resolve(this.note("protocol", { uri }));
  }
  closeImage(image: string): Promise<ActionResult> {
    return Promise.resolve(this.note("close", { image }));
  }
  media(action: MediaAction): Promise<ActionResult> {
    return Promise.resolve(this.note("media", { action }));
  }
  volume(action: VolumeAction, level?: number): Promise<ActionResult> {
    return Promise.resolve(this.note("volume", { action, level }));
  }
  window(action: WindowAction): Promise<ActionResult> {
    return Promise.resolve(this.note("window", { action }));
  }
  lock(): Promise<ActionResult> {
    return Promise.resolve(this.note("lock"));
  }
  power(action: "sleep" | "shutdown" | "restart" | "cancel"): Promise<ActionResult> {
    return Promise.resolve(this.note("power", { action }));
  }
  screenshot(): Promise<Shot> {
    this.events.push({ op: "screenshot" });
    return Promise.resolve({ png: TINY_PNG, bounds: this.boundsValue });
  }
  status(): Promise<PcStatus> {
    return Promise.resolve({
      cpu: 12,
      ramUsedPct: 40,
      ramTotalMb: 16384,
      batteryPct: 76,
      charging: true,
      disks: [{ name: "C", freeGb: 120, totalGb: 512 }],
    });
  }
  bounds(): Promise<ScreenBounds> {
    return Promise.resolve(this.boundsValue);
  }
  pointer(action: { op: "move" | "click" | "double" | "right" | "scroll" | "drag"; x: number; y: number; x2?: number; y2?: number; amount?: number }): Promise<ActionResult> {
    return Promise.resolve(this.note("pointer", action));
  }
  hotkey(keys: string[]): Promise<ActionResult> {
    return Promise.resolve(this.note("hotkey", { keys }));
  }
  typeText(text: string): Promise<ActionResult> {
    return Promise.resolve(this.note("type", { text }));
  }
  notify(title: string, body: string): Promise<ActionResult> {
    return Promise.resolve(this.note("notify", { title, body }));
  }
  clipboard(action: "read" | "write", text?: string): Promise<ActionResult & { text?: string }> {
    this.note("clipboard", { action, text });
    return Promise.resolve({ ok: true, dryRun: true, text: action === "read" ? "" : text });
  }
  brightness(level: number): Promise<ActionResult> {
    return Promise.resolve(this.note("brightness", { level }));
  }
  uiClick(name: string): Promise<ActionResult> {
    return Promise.resolve(this.note("uia", { name }));
  }
  uiTree(): Promise<string> {
    this.note("uitree", {});
    return Promise.resolve("Button שמור\nEdit שדה");
  }
  setIndicator(mode: IndicatorMode): void {
    this.indicator = mode;
    this.events.push({ op: "indicator", mode });
  }
}
