import path from "node:path";
import type { Command, Macro } from "./types.js";
import { AppCatalog } from "./apps.js";

export const KEY_NAMES = new Set([
  "enter",
  "return",
  "escape",
  "tab",
  "space",
  "backspace",
  "delete",
  "up",
  "down",
  "left",
  "right",
  "home",
  "end",
  "pageup",
  "pagedown",
  "ctrl",
  "alt",
  "shift",
  "win",
  "volumeup",
  "volumedown",
  "volumemute",
  "mediaplay",
  "medianext",
  "mediaprev",
  "printscreen",
  ..."abcdefghijklmnopqrstuvwxyz".split(""),
  ..."0123456789".split(""),
  ..."f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12".split(","),
]);

export function assertPublicHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (!parsed.hostname || parsed.username || parsed.password) return false;
    if (/[\r\n\0"<>^|`]/.test(url)) return false;
    return true;
  } catch {
    return false;
  }
}

export function cleanQuery(query: string): string | null {
  const s = query.replace(/[\u0000-\u001F]/g, " ").trim().slice(0, 200);
  return s || null;
}

export function youtubeUrl(query: string): string | null {
  const q = cleanQuery(query);
  if (!q) return null;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}

export function googleUrl(query: string, lang: "he" | "en"): string | null {
  const q = cleanQuery(query);
  if (!q) return null;
  const hl = lang === "he" ? "he" : "en";
  return `https://www.google.com/search?q=${encodeURIComponent(q)}&hl=${hl}`;
}

export function spotifySearchUri(query: string): string | null {
  const q = cleanQuery(query);
  if (!q) return null;
  return `spotify:search:${encodeURIComponent(q)}`;
}

export function clampVolume(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function parseDurationSeconds(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return null;
  const s = Math.round(n);
  if (s < 1 || s > 24 * 60 * 60) return null;
  return s;
}

export function parseKeys(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 4) return null;
  const keys = value.map((key) => String(key).toLowerCase().trim());
  if (keys.some((key) => !KEY_NAMES.has(key))) return null;
  if (isBlockedCombo(keys)) return null;
  return keys;
}

export function isBlockedCombo(keys: string[]): boolean {
  const set = new Set(keys);
  if (set.has("ctrl") && set.has("alt") && set.has("delete")) return true;
  if (set.has("win") && (set.has("r") || set.has("x"))) return true;
  return false;
}

export function hotkeyNeedsConfirm(keys: string[]): boolean {
  const set = new Set(keys);
  if (set.has("enter") || set.has("return")) return true;
  if (set.has("delete") && set.has("shift")) return true;
  return false;
}

export function clampNorm(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(1000, Math.round(n)));
}

export function mapNorm(
  x: number,
  y: number,
  bounds: { left: number; top: number; width: number; height: number },
): { x: number; y: number } {
  const nx = Math.max(0, Math.min(1000, x));
  const ny = Math.max(0, Math.min(1000, y));
  return {
    x: Math.round(bounds.left + (nx / 1000) * bounds.width),
    y: Math.round(bounds.top + (ny / 1000) * bounds.height),
  };
}

export type GoalKind = "normal" | "send" | "purchase" | "delete" | "power";

export function classifyGoal(goal: string): GoalKind {
  const g = goal.toLowerCase();
  if (/shutdown|shut down|restart|כיבוי|לכבות|תכבה|הפעלה מחדש|אתחול/.test(g)) return "power";
  if (/purchase|checkout|buy this|place the order|שלם|תשלום|רכיש|לקנות|תקנה/.test(g)) return "purchase";
  if (/\bdelete\b|move to (the )?trash|מחק|תמחק|למחוק/.test(g)) return "delete";
  if (/send (a |the )?(message|email|text)|send it|שלח|תשלח|לשלוח/.test(g)) return "send";
  return "normal";
}

export interface ConfirmCopy {
  summaryHe: string;
  summaryEn: string;
}

export function confirmKind(command: Command): ConfirmCopy | null {
  switch (command.type) {
    case "power":
      if (command.action === "cancel") return null;
      if (command.action === "shutdown") return { summaryHe: "לכבות את המחשב", summaryEn: "shut down the PC" };
      if (command.action === "restart") return { summaryHe: "להפעיל מחדש את המחשב", summaryEn: "restart the PC" };
      return { summaryHe: "להרדים את המחשב", summaryEn: "put the PC to sleep" };
    case "file":
      if (command.action !== "delete") return null;
      return {
        summaryHe: `למחוק את ${path.basename(command.path)}`,
        summaryEn: `delete ${path.basename(command.path)}`,
      };
    case "send_message":
      return { summaryHe: "לשלוח הודעה", summaryEn: "send a message" };
    case "clipboard":
      if (command.action !== "read") return null;
      return { summaryHe: "לקרוא את הלוח, יכול להיות שם משהו רגיש", summaryEn: "read the clipboard, which may hold something sensitive" };
    case "hotkey":
      if (!hotkeyNeedsConfirm(command.keys)) return null;
      return { summaryHe: "ללחוץ Enter, וזה עלול לשלוח או לאשר משהו", summaryEn: "press Enter, which might send or confirm something" };
    case "computer_use": {
      const kind = classifyGoal(command.goal);
      if (kind === "normal") return null;
      if (kind === "power") return { summaryHe: "לבצע פעולת כיבוי מהמסך", summaryEn: "run a power action on screen" };
      if (kind === "purchase") return { summaryHe: "לבצע רכישה", summaryEn: "make a purchase" };
      if (kind === "delete") return { summaryHe: "למחוק משהו מהמסך", summaryEn: "delete something on screen" };
      return { summaryHe: "לשלוח הודעה מהמסך", summaryEn: "send a message on screen" };
    }
    default:
      return null;
  }
}

const BROAD = new Set(["/", "\\"]);

export function isBroadRoot(root: string): boolean {
  const resolved = path.resolve(root);
  const parsed = path.parse(resolved);
  if (resolved === parsed.root) return true;
  if (BROAD.has(resolved)) return true;
  return false;
}

export function resolveInside(roots: string[], target: string, dataDir?: string): string | null {
  if (!target || target.includes("\0")) return null;
  const resolved = path.resolve(target);
  if (path.parse(resolved).root === resolved) return null;
  if (dataDir) {
    const blocked = path.resolve(dataDir);
    if (resolved === blocked || resolved.startsWith(blocked + path.sep)) return null;
  }
  for (const root of roots) {
    const base = path.resolve(root);
    if (isBroadRoot(base)) continue;
    if (resolved === base || resolved.startsWith(base + path.sep)) return resolved;
  }
  return null;
}

export async function jailPath(
  roots: string[],
  target: string,
  opts: { mustExist: boolean; dataDir?: string },
): Promise<string | null> {
  const { realpath, stat } = await import("node:fs/promises");
  const lexical = resolveInside(roots, target, opts.dataDir);
  if (!lexical) return null;
  if (opts.mustExist) {
    try {
      const real = await realpath(lexical);
      return resolveInside(roots, real, opts.dataDir);
    } catch {
      return null;
    }
  }
  let parent = lexical;
  const missing: string[] = [];
  for (;;) {
    try {
      await stat(parent);
      break;
    } catch {
      missing.push(path.basename(parent));
      const next = path.dirname(parent);
      if (next === parent) return null;
      parent = next;
    }
  }
  let realParent: string;
  try {
    realParent = await realpath(parent);
  } catch {
    return null;
  }
  const rebuilt = path.resolve(realParent, ...missing.reverse());
  return resolveInside(roots, rebuilt, opts.dataDir);
}

export function defaultRoots(home: string, extra: string[]): string[] {
  const bases = [
    home,
    path.join(home, "Desktop"),
    path.join(home, "Documents"),
    path.join(home, "Downloads"),
    path.join(home, "Pictures"),
    path.join(home, "Music"),
    path.join(home, "Videos"),
    ...extra,
  ];
  return bases.map((root) => path.resolve(root)).filter((root) => !isBroadRoot(root));
}

export function cleanSpeech(text: string): string {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, 800);
}

export function validateMacro(macro: Macro, apps: AppCatalog): string | null {
  if (!macro.name.trim() || macro.name.length > 40) return "name";
  if (!macro.phrases.length || macro.phrases.length > 8) return "phrases";
  if (!macro.steps.length || macro.steps.length > 8) return "steps";
  for (const step of macro.steps) {
    if (confirmKind(step)) return "destructive";
    if (step.type === "computer_use" || step.type === "send_message" || step.type === "power") return "destructive";
    if (step.type === "hotkey" && hotkeyNeedsConfirm(step.keys)) return "destructive";
    if (step.type === "file" && step.action === "delete") return "destructive";
    if (step.type === "open_app" && !apps.resolve(step.appId) && !apps.resolve(step.label)) return "app";
    if (step.type === "open_url" && !assertPublicHttpUrl(step.url)) return "url";
  }
  return null;
}

export interface UiAction {
  op: "move" | "click" | "double_click" | "right_click" | "scroll" | "drag" | "type" | "key" | "click_name" | "wait" | "done";
  name?: string;
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  amount?: number;
  text?: string;
  keys?: string[];
  note: string;
}

export function parseUiAction(args: Record<string, unknown>): { ok: true; action: UiAction } | { ok: false; error: string } {
  const op = String(args.op ?? "");
  const allowed = ["move", "click", "double_click", "right_click", "scroll", "drag", "type", "key", "click_name", "wait", "done"];
  if (!allowed.includes(op)) return { ok: false, error: "bad op" };
  const note = cleanSpeech(typeof args.note === "string" ? args.note : "");
  const action: UiAction = { op: op as UiAction["op"], note };
  if (op === "move" || op === "click" || op === "double_click" || op === "right_click" || op === "drag") {
    const x = clampNorm(args.x);
    const y = clampNorm(args.y);
    if (x === null || y === null) return { ok: false, error: "coordinates" };
    action.x = x;
    action.y = y;
    if (op === "drag") {
      const x2 = clampNorm(args.x2);
      const y2 = clampNorm(args.y2);
      if (x2 === null || y2 === null) return { ok: false, error: "coordinates" };
      action.x2 = x2;
      action.y2 = y2;
    }
  }
  if (op === "scroll") {
    const amount = clampVolume(args.amount);
    action.amount = amount === null ? -3 : Math.max(-20, Math.min(20, Math.round((args.amount as number) || -3)));
  }
  if (op === "type") {
    const text = typeof args.text === "string" ? args.text.slice(0, 500) : "";
    if (!text) return { ok: false, error: "empty text" };
    action.text = text;
  }
  if (op === "click_name") {
    const name = typeof args.name === "string" ? args.name.trim().slice(0, 80) : "";
    if (!name || /[\r\n]/.test(name)) return { ok: false, error: "name" };
    action.name = name;
  }
  if (op === "key") {
    const keys = parseKeys(args.keys);
    if (!keys) return { ok: false, error: "bad keys" };
    action.keys = keys;
  }
  return { ok: true, action };
}
