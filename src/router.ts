import type { Command, Lang, Macro, PendingAction } from "./types.js";
import { AppCatalog } from "./apps.js";
import { confirmSpeech, isConfirmUtterance, langOf, norm } from "./i18n.js";
import { redact } from "./secrets.js";
import {
  assertPublicHttpUrl,
  clampNorm,
  clampVolume,
  classifyGoal,
  cleanQuery,
  cleanSpeech,
  confirmKind,
  parseDurationSeconds,
  parseKeys,
  validateMacro,
} from "./safety.js";

export interface FnCall {
  name: string;
  args: Record<string, unknown>;
  id?: string;
}

export interface RouteInput {
  calls: FnCall[];
  utterance: string;
  pending?: PendingAction;
  explicitConfirm?: boolean;
  langFallback: Lang;
  apps: AppCatalog;
  macros: Macro[];
  confirmBeforeEnter: boolean;
}

export interface RouteResult {
  commands: Command[];
  pending?: PendingAction;
  speech: string;
  lang: Lang;
  stop: boolean;
  confirmed: boolean;
}

function argsOf(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}

function str(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function speechOf(args: Record<string, unknown>, fallback: string): string {
  const reply = cleanSpeech(str(args, "reply"));
  return redact(reply || fallback);
}

export function routeCalls(input: RouteInput): RouteResult {
  const lang = langOf(input.utterance, input.langFallback);
  const call = input.calls[0];
  if (!call) {
    return { commands: [], speech: speechOf({}, ""), lang, stop: false, confirmed: false };
  }
  const args = argsOf(call.args);
  const name = call.name.trim();

  if (name === "stop") {
    return { commands: [], speech: speechOf(args, lang === "he" ? "עצרתי." : "Stopped."), lang, stop: true, confirmed: false };
  }
  if (name === "confirm" && input.pending && (input.explicitConfirm || isConfirmUtterance(input.utterance))) {
    return { commands: [input.pending.command], speech: input.pending.speech, lang: input.pending.lang, stop: false, confirmed: true };
  }
  if (name === "cancel" && input.pending) {
    return { commands: [], speech: lang === "he" ? "בטלתי." : "Cancelled.", lang, stop: false, confirmed: false };
  }

  const built = buildCommand(name, args, input, lang);
  if (!built) {
    const fallback = speechOf(args, lang === "he" ? "אני כאן." : "I'm here.");
    if (name === "chat" || !name) {
      return { commands: [{ type: "chat", text: fallback }], speech: fallback, lang, stop: false, confirmed: false };
    }
    return {
      commands: [],
      speech: fallback || (lang === "he" ? "לא הבנתי את הבקשה." : "I didn't understand that."),
      lang,
      stop: false,
      confirmed: false,
    };
  }

  const kind = confirmKind(built.command);
  const skipEnterConfirm = built.command.type === "hotkey" && !input.confirmBeforeEnter;
  if (kind && !skipEnterConfirm) {
    const speech = confirmSpeech(lang, kind.summaryHe, kind.summaryEn);
    const pending: PendingAction = { command: built.command, speech, summary: lang === "he" ? kind.summaryHe : kind.summaryEn, lang };
    return { commands: [], pending, speech, lang, stop: false, confirmed: false };
  }
  return { commands: [built.command], speech: built.speech, lang, stop: false, confirmed: false };
}

interface Built {
  command: Command;
  speech: string;
}

function buildCommand(name: string, args: Record<string, unknown>, input: RouteInput, lang: Lang): Built | null {
  const he = lang === "he";
  switch (name) {
    case "open_app": {
      const app = input.apps.resolve(str(args, "app"));
      if (!app) return { command: { type: "chat", text: "" }, speech: he ? "לא מצאתי את האפליקציה. אפשר להוסיף אותה בהגדרות." : "I don't know that app. You can add it in settings." };
      return { command: { type: "open_app", appId: app.id, label: app.names[0] ?? app.id }, speech: speechOf(args, he ? `פותח את ${app.names[0]}` : `Opening ${app.id}.`) };
    }
    case "close_app": {
      const app = input.apps.resolve(str(args, "app"));
      if (!app) return { command: { type: "chat", text: "" }, speech: he ? "לא מצאתי את האפליקציה." : "I don't know that app." };
      return { command: { type: "close_app", appId: app.id, label: app.names[0] ?? app.id }, speech: speechOf(args, he ? `סוגר את ${app.names[0]}` : `Closing ${app.id}.`) };
    }
    case "open_website": {
      const url = str(args, "url").trim();
      if (!assertPublicHttpUrl(url)) return { command: { type: "chat", text: "" }, speech: he ? "הכתובת הזו לא נראית בטוחה לפתיחה." : "That address is not safe to open." };
      return { command: { type: "open_url", url }, speech: speechOf(args, he ? "פותח את האתר." : "Opening the site.") };
    }
    case "web_search": {
      const query = cleanQuery(str(args, "query"));
      if (!query) return null;
      const openBrowser = args.openBrowser === true || args.openBrowser === "true";
      return { command: { type: "web_search", query, openBrowser }, speech: speechOf(args, he ? `מחפש ${query}.` : `Searching for ${query}.`) };
    }
    case "youtube": {
      const query = cleanQuery(str(args, "query"));
      if (!query) return null;
      const play = args.play === true || args.play === "true";
      return { command: { type: "youtube", query, play }, speech: speechOf(args, he ? `פותח חיפוש ביוטיוב עבור ${query}.` : `Opening YouTube search for ${query}.`) };
    }
    case "media": {
      const action = str(args, "action");
      if (action === "play" && str(args, "query")) {
        const query = cleanQuery(str(args, "query"));
        if (!query) return null;
        return { command: { type: "spotify", query }, speech: speechOf(args, he ? `מחפש בספוטיפיי ${query}.` : `Searching Spotify for ${query}.`) };
      }
      if (action !== "play_pause" && action !== "next" && action !== "previous") return null;
      return { command: { type: "media", action }, speech: speechOf(args, he ? "בסדר." : "Okay.") };
    }
    case "volume": {
      const action = str(args, "action");
      if (!["up", "down", "mute", "unmute", "set"].includes(action)) return null;
      if (action === "set") {
        const level = clampVolume(args.level);
        if (level === null) return null;
        return { command: { type: "volume", action: "set", level }, speech: speechOf(args, he ? `עוצמה ${level}.` : `Volume ${level}.`) };
      }
      return { command: { type: "volume", action: action as "up" | "down" | "mute" | "unmute" }, speech: speechOf(args, he ? "שיניתי את העוצמה." : "Volume changed.") };
    }
    case "window": {
      const action = str(args, "action");
      if (!["minimize", "maximize", "restore", "switch", "show_desktop", "snap_left", "snap_right"].includes(action)) return null;
      return { command: { type: "window", action: action as "minimize" }, speech: speechOf(args, he ? "בסדר." : "Okay.") };
    }
    case "lock_pc":
      return { command: { type: "lock" }, speech: speechOf(args, he ? "נועל את המחשב." : "Locking the PC.") };
    case "screenshot":
      return { command: { type: "screenshot", describe: args.describe === true }, speech: speechOf(args, he ? "מצלם את המסך." : "Taking a screenshot.") };
    case "pc_status":
      return { command: { type: "status" }, speech: "" };
    case "datetime":
      return { command: { type: "datetime" }, speech: "" };
    case "timer":
    case "reminder": {
      const seconds = parseDurationSeconds(args.seconds);
      if (seconds === null) return null;
      const label = cleanSpeech(str(args, "label") || str(args, "text")).slice(0, 120);
      return { command: { type: "timer", seconds, label }, speech: "" };
    }
    case "weather": {
      const place = cleanQuery(str(args, "place")) ?? undefined;
      return { command: { type: "weather", place }, speech: "" };
    }
    case "remember": {
      const fact = cleanSpeech(str(args, "fact")).slice(0, 240);
      if (!fact) return null;
      return { command: { type: "remember", fact }, speech: speechOf(args, he ? "אזכור את זה." : "I'll remember that.") };
    }
    case "recall":
      return { command: { type: "recall", topic: cleanQuery(str(args, "topic")) ?? undefined }, speech: "" };
    case "run_macro": {
      const key = norm(str(args, "name"));
      const macro = input.macros.find((item) => norm(item.name) === key || item.phrases.some((phrase) => norm(phrase) === key));
      if (!macro) return { command: { type: "chat", text: "" }, speech: he ? "אין מאקרו בשם הזה." : "I don't have a macro with that name." };
      if (validateMacro(macro, input.apps)) return { command: { type: "chat", text: "" }, speech: he ? "המאקרו הזה חסום." : "That macro is blocked." };
      return { command: { type: "macro", name: macro.name }, speech: speechOf(args, he ? `מריץ ${macro.name}.` : `Running ${macro.name}.`) };
    }
    case "file": {
      const action = str(args, "action");
      if (!["list", "open", "copy", "move", "mkdir", "delete"].includes(action)) return null;
      const filePath = str(args, "path").trim();
      if (!filePath || filePath.includes("\0")) return null;
      const dest = str(args, "dest").trim() || undefined;
      return { command: { type: "file", action: action as "list", path: filePath, dest }, speech: speechOf(args, he ? "בסדר." : "Okay.") };
    }
    case "type_text": {
      const text = str(args, "text").slice(0, 2000);
      if (!text) return null;
      return { command: { type: "type_text", text }, speech: speechOf(args, he ? "מקליד." : "Typing.") };
    }
    case "hotkey": {
      const keys = parseKeys(args.keys);
      if (!keys) return { command: { type: "chat", text: "" }, speech: he ? "את קיצור המקלדת הזה אני לא מריץ." : "I won't press that shortcut." };
      return { command: { type: "hotkey", keys }, speech: speechOf(args, he ? "לוחץ." : "Pressing the keys.") };
    }
    case "click_element": {
      const name = cleanSpeech(str(args, "name")).slice(0, 80);
      if (!name) return null;
      return { command: { type: "ui_click", name }, speech: speechOf(args, he ? `לוחץ על ${name}.` : `Clicking ${name}.`) };
    }
    case "mouse": {
      const action = str(args, "action");
      if (!["move", "click", "double", "right", "scroll"].includes(action)) return null;
      const x = clampNorm(args.x);
      const y = clampNorm(args.y);
      if (action !== "scroll" && (x === null || y === null)) return null;
      const amount = action === "scroll" ? Math.max(-20, Math.min(20, Math.round(Number(args.amount) || -3))) : undefined;
      return { command: { type: "mouse", action: action as "click", x: x ?? undefined, y: y ?? undefined, amount }, speech: speechOf(args, he ? "לוחץ." : "Clicking.") };
    }
    case "computer_use": {
      const goal = cleanSpeech(str(args, "goal")).slice(0, 400);
      if (!goal) return null;
      const destructive = classifyGoal(goal) !== "normal";
      return {
        command: { type: "computer_use", goal, allowSubmit: destructive },
        speech: speechOf(args, he ? "אני מסתכל על המסך." : "Looking at the screen."),
      };
    }
    case "send_message": {
      const body = cleanSpeech(str(args, "body")).slice(0, 1000);
      if (!body) return null;
      const to = cleanSpeech(str(args, "to")).slice(0, 120) || undefined;
      return { command: { type: "send_message", to, body }, speech: "" };
    }
    case "power": {
      const action = str(args, "action");
      if (!["sleep", "shutdown", "restart", "cancel"].includes(action)) return null;
      return { command: { type: "power", action: action as "shutdown" }, speech: "" };
    }
    case "clipboard": {
      const action = str(args, "action") === "write" ? "write" : "read";
      const text = str(args, "text").slice(0, 4000);
      if (action === "write" && !text) return null;
      return { command: { type: "clipboard", action, text }, speech: speechOf(args, he ? "הלוח." : "Clipboard.") };
    }
    case "file_search": {
      const query = cleanQuery(str(args, "query"));
      if (!query) return null;
      return { command: { type: "file_search", query }, speech: speechOf(args, he ? `מחפש ${query}.` : `Searching files for ${query}.`) };
    }
    case "translate": {
      const text = cleanSpeech(str(args, "text")).slice(0, 2000);
      const to = cleanSpeech(str(args, "to")).slice(0, 40) || (he ? "עברית" : "English");
      if (!text) return null;
      return { command: { type: "translate", text, to }, speech: speechOf(args, text) };
    }
    case "brightness": {
      const level = clampVolume(args.level);
      if (level === null) return null;
      return { command: { type: "brightness", level }, speech: speechOf(args, he ? `בהירות ${level}.` : `Brightness ${level}.`) };
    }
    case "smart_home": {
      const device = cleanSpeech(str(args, "device")).slice(0, 40);
      if (!device) return null;
      const on = args.on !== false && args.on !== "false";
      return { command: { type: "smart_home", device, on }, speech: speechOf(args, he ? "שולח לבית." : "Sending that to the house.") };
    }
    case "summarize_screen":
      return { command: { type: "summarize_screen" }, speech: speechOf(args, he ? "מסתכל על המסך." : "Looking at the screen.") };
    case "dictate": {
      const text = str(args, "text").slice(0, 2000);
      if (!text) return null;
      return { command: { type: "type_text", text }, speech: speechOf(args, he ? "מקליד." : "Typing.") };
    }
    case "chat": {
      const text = speechOf(args, he ? "אני כאן." : "I'm here.");
      return { command: { type: "chat", text }, speech: text };
    }
    default:
      return null;
  }
}

export function macroSteps(macros: Macro[], name: string, apps: AppCatalog): Command[] | null {
  const key = norm(name);
  const macro = macros.find((item) => norm(item.name) === key);
  if (!macro) return null;
  if (validateMacro(macro, apps)) return null;
  return macro.steps;
}
