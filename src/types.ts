export type Lang = "he" | "en";

export type IndicatorMode = "off" | "listening" | "speaking" | "controlling";

export interface PcStatus {
  cpu: number;
  ramUsedPct: number;
  ramTotalMb: number;
  batteryPct: number | null;
  charging: boolean | null;
  disks: { name: string; freeGb: number; totalGb: number }[];
}

export interface ScreenBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type MediaAction = "play_pause" | "next" | "previous";
export type VolumeAction = "up" | "down" | "mute" | "unmute" | "set";
export type WindowAction = "minimize" | "maximize" | "restore" | "switch" | "show_desktop" | "snap_left" | "snap_right";
export type PowerAction = "sleep" | "shutdown" | "restart" | "cancel";
export type FileAction = "list" | "open" | "copy" | "move" | "mkdir" | "delete";
export type MouseAction = "move" | "click" | "double" | "right" | "scroll";

export type Command =
  | { type: "open_app"; appId: string; label: string }
  | { type: "close_app"; appId: string; label: string }
  | { type: "open_url"; url: string }
  | { type: "web_search"; query: string; openBrowser: boolean }
  | { type: "youtube"; query: string; play: boolean }
  | { type: "spotify"; query: string }
  | { type: "media"; action: MediaAction }
  | { type: "volume"; action: VolumeAction; level?: number }
  | { type: "window"; action: WindowAction }
  | { type: "lock" }
  | { type: "screenshot"; describe: boolean }
  | { type: "status" }
  | { type: "datetime" }
  | { type: "timer"; seconds: number; label: string }
  | { type: "weather"; place?: string }
  | { type: "remember"; fact: string }
  | { type: "recall"; topic?: string }
  | { type: "macro"; name: string }
  | { type: "file"; action: FileAction; path: string; dest?: string }
  | { type: "type_text"; text: string }
  | { type: "hotkey"; keys: string[] }
  | { type: "mouse"; action: MouseAction; x?: number; y?: number; amount?: number }
  | { type: "ui_click"; name: string }
  | { type: "computer_use"; goal: string; allowSubmit: boolean }
  | { type: "send_message"; to?: string; body: string }
  | { type: "power"; action: PowerAction }
  | { type: "clipboard"; action: "read" | "write"; text?: string }
  | { type: "file_search"; query: string }
  | { type: "translate"; text: string; to: string }
  | { type: "brightness"; level: number }
  | { type: "smart_home"; device: string; on: boolean }
  | { type: "summarize_screen" }
  | { type: "chat"; text: string };

export interface PendingAction {
  command: Command;
  speech: string;
  summary: string;
  lang: Lang;
  stage?: "confirm" | "bio";
}

export interface SmartHook {
  name: string;
  url: string;
}

export interface Macro {
  name: string;
  phrases: string[];
  steps: Command[];
}

export interface CustomApp {
  id: string;
  exe: string;
  names: string[];
}

export interface Settings {
  geminiApiKey: string;
  geminiKeySealed: string;
  geminiModel: string;
  geminiLiveModel: string;
  geminiLiveFallback: string;
  geminiTtsModel: string;
  ttsVoice: string;
  useLive: boolean;
  uiLanguage: Lang;
  ownerName: string;
  city: string;
  timeZone: string;
  wakeSensitivity: number;
  wakeEnabled: boolean;
  httpsPort: number;
  dashboardPort: number;
  caPort: number;
  confirmBeforeEnter: boolean;
  openAtLogin: boolean;
  onboarded: boolean;
  welcomed: boolean;
  visual: string;
  customApps: CustomApp[];
  extraRoots: string[];
  macros: Macro[];
  allowGuests: boolean;
  voiceStrictness: number;
  sensitiveFolders: string[];
  smartHooks: SmartHook[];
  piperBin: string;
  piperModel: string;
}

export interface TurnResult {
  ok: boolean;
  speech: string;
  lang: Lang;
  transcript: string;
  pending: boolean;
  audioWav?: Buffer | null;
  state: "idle" | "thinking" | "speaking" | "confirm" | "controlling" | "error";
  sleep?: boolean;
}

export interface LogRow {
  at: string;
  type: string;
  ok: boolean;
  summary: string;
  confirmed?: boolean;
}
