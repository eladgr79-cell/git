import type { IndicatorMode, MediaAction, PcStatus, ScreenBounds, VolumeAction, WindowAction } from "../types.js";

export interface ActionResult {
  ok: boolean;
  detail?: string;
  dryRun?: boolean;
}

export interface Shot {
  png: Buffer;
  bounds: ScreenBounds;
}

export interface Platform {
  readonly kind: "windows" | "dry-run";
  launch(file: string, args: string[]): Promise<ActionResult>;
  openProtocol(uri: string): Promise<ActionResult>;
  closeImage(image: string): Promise<ActionResult>;
  media(action: MediaAction): Promise<ActionResult>;
  volume(action: VolumeAction, level?: number): Promise<ActionResult>;
  window(action: WindowAction): Promise<ActionResult>;
  lock(): Promise<ActionResult>;
  power(action: "sleep" | "shutdown" | "restart" | "cancel"): Promise<ActionResult>;
  screenshot(): Promise<Shot>;
  status(): Promise<PcStatus>;
  bounds(): Promise<ScreenBounds>;
  pointer(action: { op: "move" | "click" | "double" | "right" | "scroll" | "drag"; x: number; y: number; x2?: number; y2?: number; amount?: number }): Promise<ActionResult>;
  hotkey(keys: string[]): Promise<ActionResult>;
  typeText(text: string): Promise<ActionResult>;
  notify(title: string, body: string): Promise<ActionResult>;
  clipboard(action: "read" | "write", text?: string): Promise<ActionResult & { text?: string }>;
  brightness(level: number): Promise<ActionResult>;
  uiClick(name: string): Promise<ActionResult>;
  uiTree(): Promise<string>;
  setIndicator(mode: IndicatorMode): void;
}
