import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AppCatalog, planClose, planLaunch } from "./apps.js";
import type { Brain } from "./brain/types.js";
import { runComputerUse } from "./control/loop.js";
import { formatDateTime, formatStatus, formatTimer, formatWeather, systemTimeZone } from "./format.js";
import { phrase } from "./i18n.js";
import { ActionLog } from "./log.js";
import { MemoryStore } from "./memory.js";
import type { Platform } from "./platform/types.js";
import { confirmKind, defaultRoots, googleUrl, jailPath, mapNorm, spotifySearchUri, youtubeUrl } from "./safety.js";
import type { Command, Lang, Macro, PendingAction, Settings } from "./types.js";
import { fetchWeather } from "./weather.js";
import { macroSteps } from "./router.js";

export interface ExecCtx {
  confirmed: boolean;
  lang: Lang;
  dryNote: boolean;
}

export interface ExecResult {
  ok: boolean;
  speech?: string;
  summary: string;
  pending?: PendingAction;
  control?: { kind: "volume" | "brightness" | "media"; value: number };
  files?: string[];
}

export class Executor {
  generation = 0;

  constructor(
    private readonly deps: {
      platform: Platform;
      brain: Brain;
      memory: MemoryStore;
      log: ActionLog;
      settings: () => Settings;
      macros: () => Macro[];
      apps: () => AppCatalog;
      homeDir: string;
      dataDir: string;
      now: () => Date;
      fetchImpl: typeof fetch;
      onTimer: (text: string, lang: Lang) => void;
      onPlan?: (text: string) => void;
    },
  ) {}

  private zone(): string {
    return this.deps.settings().timeZone || systemTimeZone();
  }

  async run(command: Command, ctx: ExecCtx): Promise<ExecResult> {
    const blocked = confirmKind(command);
    if (blocked && !ctx.confirmed) {
      const speech = ctx.lang === "he" ? `${blocked.summaryHe}? אמור אישור כדי להמשיך, או ביטול.` : `${blocked.summaryEn}? Say confirm to continue, or cancel.`;
      return {
        ok: false,
        speech,
        summary: blocked.summaryEn,
        pending: { command, speech, summary: ctx.lang === "he" ? blocked.summaryHe : blocked.summaryEn, lang: ctx.lang },
      };
    }
    const result = await this.dispatch(command, ctx);
    this.deps.log.add({
      type: command.type,
      ok: result.ok,
      summary: result.summary,
      confirmed: ctx.confirmed,
    });
    if (result.ok && this.deps.platform.kind === "dry-run" && ctx.dryNote && affectsPc(command)) {
      result.speech = [result.speech, phrase("dryRun", ctx.lang)].filter(Boolean).join(" ");
    }
    return result;
  }

  private async dispatch(command: Command, ctx: ExecCtx): Promise<ExecResult> {
    const lang = ctx.lang;
    switch (command.type) {
      case "chat":
        return { ok: true, speech: command.text, summary: "chat" };
      case "open_app":
        return this.openApp(command.appId, lang);
      case "close_app":
        return this.closeApp(command.appId, lang);
      case "open_url":
        return this.openUrl(command.url, lang);
      case "web_search": {
        const url = googleUrl(command.query, lang);
        if (command.openBrowser && url) await this.deps.platform.openProtocol(url);
        return { ok: true, summary: `search ${command.query}` };
      }
      case "youtube": {
        const url = youtubeUrl(command.query);
        if (!url) return { ok: false, speech: phrase("badUrl", lang), summary: "bad youtube" };
        await this.deps.platform.openProtocol(url);
        return { ok: true, summary: `youtube ${command.query}` };
      }
      case "spotify": {
        const uri = spotifySearchUri(command.query);
        if (!uri) return { ok: false, summary: "bad spotify" };
        await this.deps.platform.openProtocol(uri);
        return { ok: true, summary: `spotify ${command.query}` };
      }
      case "media": {
        const result = await this.deps.platform.media(command.action);
        return { ok: result.ok, summary: `media ${command.action}`, speech: result.ok ? undefined : phrase("failed", lang) };
      }
      case "volume": {
        const result = await this.deps.platform.volume(command.action, command.level);
        const value = command.action === "set" ? command.level ?? 50 : command.action === "mute" ? 0 : 50;
        return {
          ok: result.ok,
          summary: `volume ${command.action} ${command.level ?? ""}`.trim(),
          speech: result.ok ? undefined : phrase("failed", lang),
          control: { kind: "volume", value },
        };
      }
      case "window": {
        const result = await this.deps.platform.window(command.action);
        return { ok: result.ok, summary: `window ${command.action}` };
      }
      case "lock": {
        const result = await this.deps.platform.lock();
        return { ok: result.ok, summary: "lock" };
      }
      case "power": {
        const result = await this.deps.platform.power(command.action);
        const speech = result.ok
          ? command.action === "cancel"
            ? lang === "he" ? "ביטלתי את הכיבוי." : "Cancelled the shutdown."
            : lang === "he" ? "בסדר, זה בדרך." : "Okay, that's in motion."
          : phrase("failed", lang);
        return { ok: result.ok, summary: `power ${command.action}`, speech };
      }
      case "status": {
        const status = await this.deps.platform.status();
        return { ok: true, speech: formatStatus(status, lang), summary: "status" };
      }
      case "datetime":
        return { ok: true, speech: formatDateTime(this.deps.now(), lang, this.zone()), summary: "datetime" };
      case "timer": {
        const handle = setTimeout(() => {
          const text = command.label
            ? lang === "he" ? `הטיימר נגמר. ${command.label}` : `Timer done. ${command.label}`
            : lang === "he" ? "הטיימר נגמר." : "Timer done.";
          this.deps.onTimer(text, lang);
        }, command.seconds * 1000);
        handle.unref?.();
        return { ok: true, speech: formatTimer(command.seconds, command.label, lang), summary: `timer ${command.seconds}` };
      }
      case "weather": {
        const place = command.place || this.deps.settings().city;
        try {
          const weather = await fetchWeather(place, this.deps.fetchImpl);
          return { ok: true, speech: formatWeather(weather, lang), summary: `weather ${weather.place}` };
        } catch {
          return { ok: false, speech: lang === "he" ? "לא הצלחתי להביא מזג אוויר." : "I couldn't get the weather.", summary: "weather failed" };
        }
      }
      case "remember":
        this.deps.memory.remember(command.fact);
        return { ok: true, summary: "remember" };
      case "recall": {
        const text = this.deps.memory.recall(command.topic);
        const speech = text
          ? text
          : lang === "he" ? "עדיין אין לי זיכרונות שמורים." : "I don't have anything saved yet.";
        return { ok: true, speech, summary: "recall" };
      }
      case "macro": {
        const steps = macroSteps(this.deps.macros(), command.name, this.deps.apps());
        if (!steps) return { ok: false, speech: phrase("macroMissing", lang), summary: "macro missing" };
        const speeches: string[] = [];
        for (const step of steps) {
          const part = await this.run(step, { ...ctx, dryNote: false });
          if (part.speech) speeches.push(part.speech);
          if (part.pending) return part;
          if (!part.ok) return { ok: false, speech: speeches.join(" ") || phrase("failed", lang), summary: "macro failed" };
        }
        return { ok: true, speech: speeches.join(" ") || undefined, summary: `macro ${command.name}` };
      }
      case "file":
        return this.file(command, lang);
      case "type_text": {
        this.deps.platform.setIndicator("controlling");
        const result = await this.deps.platform.typeText(command.text);
        this.deps.platform.setIndicator("off");
        return { ok: result.ok, summary: `typed ${command.text.length} chars` };
      }
      case "hotkey": {
        this.deps.platform.setIndicator("controlling");
        const result = await this.deps.platform.hotkey(command.keys);
        this.deps.platform.setIndicator("off");
        return { ok: result.ok, summary: `hotkey ${command.keys.join("+")}` };
      }
      case "mouse":
        return this.mouse(command, lang);
      case "ui_click": {
        this.deps.platform.setIndicator("controlling");
        const result = await this.deps.platform.uiClick(command.name);
        this.deps.platform.setIndicator("off");
        return { ok: result.ok, summary: `click ${command.name}`, speech: result.ok ? undefined : phrase("failed", lang) };
      }
      case "screenshot":
        return this.screenshot(command.describe, lang);
      case "send_message": {
        const goal = `Send this message${command.to ? ` to ${command.to}` : ""}: ${command.body}`;
        return this.control({ type: "computer_use", goal, allowSubmit: true }, ctx);
      }
      case "computer_use":
        return this.control(command, ctx);
      case "clipboard":
        return this.clipboard(command, lang);
      case "file_search":
        return this.search(command.query, lang);
      case "translate":
        return { ok: true, summary: `translate ${command.to}`, speech: command.text };
      case "brightness": {
        const result = await this.deps.platform.brightness(command.level);
        return { ok: result.ok, summary: `brightness ${command.level}`, control: { kind: "brightness", value: command.level } };
      }
      case "smart_home":
        return this.home(command, lang);
      case "summarize_screen":
        return this.screenshot(true, lang);
      default:
        return { ok: false, speech: phrase("failed", lang), summary: "unhandled" };
    }
  }

  private async clipboard(command: Extract<Command, { type: "clipboard" }>, lang: Lang): Promise<ExecResult> {
    const result = await this.deps.platform.clipboard(command.action, command.text);
    const speech = command.action === "read"
      ? (result.text ? (lang === "he" ? `בלוח כתוב: ${result.text.slice(0, 180)}` : `Clipboard: ${result.text.slice(0, 180)}`) : (lang === "he" ? "הלוח ריק." : "The clipboard is empty."))
      : undefined;
    return { ok: result.ok, speech, summary: `clipboard ${command.action}` };
  }

  private async search(query: string, lang: Lang): Promise<ExecResult> {
    const hits: string[] = [];
    const walk = async (dir: string, depth: number) => {
      if (depth > 3 || hits.length >= 24) return;
      let names: string[] = [];
      try { names = await fs.readdir(dir); } catch { return; }
      for (const name of names) {
        if (hits.length >= 24 || name === "node_modules" || name.startsWith(".")) continue;
        const full = path.join(dir, name);
        if (name.toLowerCase().includes(query.toLowerCase())) hits.push(full);
        try {
          const info = await fs.stat(full);
          if (info.isDirectory()) await walk(full, depth + 1);
        } catch { /* skip */ }
      }
    };
    for (const root of this.roots()) await walk(root, 0);
    const speech = hits.length
      ? (lang === "he" ? `מצאתי ${hits.length}. ${hits.slice(0, 5).map((hit) => path.basename(hit)).join(", ")}` : `Found ${hits.length}. ${hits.slice(0, 5).map((hit) => path.basename(hit)).join(", ")}`)
      : (lang === "he" ? "לא מצאתי קבצים." : "I didn't find any files.");
    return { ok: true, speech, summary: `search ${query}`, files: hits.slice(0, 8).map((hit) => path.basename(hit)) };
  }

  private async home(command: Extract<Command, { type: "smart_home" }>, lang: Lang): Promise<ExecResult> {
    const hook = this.deps.settings().smartHooks.find((item) => item.name.toLowerCase() === command.device.toLowerCase());
    if (!hook) return { ok: false, speech: lang === "he" ? "אין חיבור כזה בבית." : "That home device is not configured.", summary: "hook missing" };
    try {
      const response = await this.deps.fetchImpl(hook.url, {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ device: command.device, on: command.on }),
      });
      return { ok: response.ok, summary: `home ${command.device}`, speech: response.ok ? undefined : phrase("failed", lang) };
    } catch {
      return { ok: false, speech: phrase("failed", lang), summary: "hook failed" };
    }
  }

  private async openApp(appId: string, lang: Lang): Promise<ExecResult> {
    const app = this.deps.apps().resolve(appId);
    if (!app) return { ok: false, speech: phrase("unknownApp", lang), summary: "unknown app" };
    const plan = planLaunch(app, process.env, (file) => existsSync(file));
    if ("error" in plan) return { ok: false, speech: phrase("failed", lang), summary: plan.error };
    if ("protocol" in plan) {
      const result = await this.deps.platform.openProtocol(plan.protocol);
      return { ok: result.ok, summary: `open ${app.id}` };
    }
    const result = await this.deps.platform.launch(plan.file, plan.args);
    return { ok: result.ok, summary: `open ${app.id} ${plan.file}` };
  }

  private async closeApp(appId: string, lang: Lang): Promise<ExecResult> {
    const app = this.deps.apps().resolve(appId);
    if (!app) return { ok: false, speech: phrase("unknownApp", lang), summary: "unknown app" };
    const plan = planClose(app);
    if ("refuse" in plan) {
      await this.deps.platform.window("show_desktop");
      const speech = lang === "he" ? "לא סוגר את סייר הקבצים, כי זה מוריד את שולחן העבודה. מזערתי חלונות." : "I didn't close Explorer, because that removes the desktop. I showed the desktop instead.";
      return { ok: true, speech, summary: "close explorer refused" };
    }
    const result = await this.deps.platform.closeImage(app.image);
    return { ok: result.ok, summary: `close ${app.id}`, speech: result.ok ? undefined : phrase("failed", lang) };
  }

  private async openUrl(url: string, lang: Lang): Promise<ExecResult> {
    const result = await this.deps.platform.openProtocol(url);
    return { ok: result.ok, summary: `url ${url}`, speech: result.ok ? undefined : phrase("badUrl", lang) };
  }

  private roots(): string[] {
    return defaultRoots(this.deps.homeDir, this.deps.settings().extraRoots);
  }

  private async file(command: Extract<Command, { type: "file" }>, lang: Lang): Promise<ExecResult> {
    const target = await jailPath(this.roots(), command.path, {
      mustExist: command.action !== "mkdir",
      dataDir: this.deps.dataDir,
    });
    if (!target) {
      return { ok: false, speech: lang === "he" ? "הנתיב הזה מחוץ לתיקיות המותרות." : "That path is outside the allowed folders.", summary: "path denied" };
    }
    if (command.action === "list") {
      const names = await fs.readdir(target).catch(() => []);
      const preview = names.slice(0, 12).join(", ");
      const speech = lang === "he" ? `יש ${names.length} פריטים. ${preview}` : `${names.length} items. ${preview}`;
      return { ok: true, speech, summary: `list ${target}`, files: names.slice(0, 8) };
    }
    if (command.action === "open") {
      await this.deps.platform.launch("explorer.exe", [target]);
      return { ok: true, summary: `open ${target}`, files: [path.basename(target)] };
    }
    if (command.action === "mkdir") {
      await fs.mkdir(target, { recursive: true });
      return { ok: true, summary: `mkdir ${target}` };
    }
    if (command.action === "delete") {
      const info = await fs.stat(target);
      if (!info.isFile()) {
        return { ok: false, speech: lang === "he" ? "אני מוחק רק קבצים, לא תיקיות." : "I only delete files, not folders.", summary: "delete refused" };
      }
      await fs.rm(target);
      return { ok: true, speech: lang === "he" ? "הקובץ נמחק." : "The file was deleted.", summary: `delete ${target}` };
    }
    if (!command.dest) return { ok: false, speech: phrase("failed", lang), summary: "missing dest" };
    const dest = await jailPath(this.roots(), command.dest, { mustExist: false, dataDir: this.deps.dataDir });
    if (!dest) return { ok: false, speech: lang === "he" ? "יעד לא מותר." : "That destination is not allowed.", summary: "dest denied" };
    if (command.action === "copy") await fs.copyFile(target, dest);
    else await fs.rename(target, dest);
    return { ok: true, summary: `${command.action} ${target}` };
  }

  private async mouse(command: Extract<Command, { type: "mouse" }>, lang: Lang): Promise<ExecResult> {
    const bounds = await this.deps.platform.bounds();
    const point = mapNorm(command.x ?? 0, command.y ?? 0, bounds);
    this.deps.platform.setIndicator("controlling");
    const result = await this.deps.platform.pointer({
      op: command.action,
      x: point.x,
      y: point.y,
      amount: command.amount,
    });
    this.deps.platform.setIndicator("off");
    return { ok: result.ok, summary: `mouse ${command.action} ${point.x},${point.y}`, speech: result.ok ? undefined : phrase("failed", lang) };
  }

  private async screenshot(describe: boolean, lang: Lang): Promise<ExecResult> {
    const shot = await this.deps.platform.screenshot();
    const pictures = path.join(os.homedir(), "Pictures", "Git");
    let saved = "";
    try {
      await fs.mkdir(pictures, { recursive: true });
      saved = path.join(pictures, `git-${Date.now()}.png`);
      await fs.writeFile(saved, shot.png);
    } catch {
      saved = "";
    }
    if (!describe) {
      const speech = saved
        ? lang === "he" ? `שמרתי צילום מסך ב־${saved}` : `Saved a screenshot to ${saved}`
        : lang === "he" ? "צילמתי את המסך." : "Captured the screen.";
      return { ok: true, speech, summary: "screenshot" };
    }
    const seen = await this.deps.brain.see({
      pngBase64: shot.png.toString("base64"),
      goal: lang === "he" ? "תאר בקצרה מה רואים על המסך. op=done אחרי תיאור ב-note." : "Describe the screen briefly, then op=done with the description in note.",
      step: 1,
    });
    const note = typeof seen.calls[0]?.args.note === "string" ? seen.calls[0].args.note : seen.rawText;
    return { ok: true, speech: note || (lang === "he" ? "צילמתי את המסך." : "Captured the screen."), summary: "describe screen" };
  }

  private async control(command: Extract<Command, { type: "computer_use" }>, ctx: ExecCtx): Promise<ExecResult> {
    const generation = this.generation;
    const plan = ctx.lang === "he" ? `התוכנית: ${command.goal}` : `Plan: ${command.goal}`;
    this.deps.onPlan?.(plan);
    const loop = await runComputerUse({
      goal: command.goal,
      allowSubmit: command.allowSubmit,
      brain: this.deps.brain,
      platform: this.deps.platform,
      setIndicator: (mode) => this.deps.platform.setIndicator(mode),
      isCancelled: () => this.generation !== generation,
      maxSteps: 8,
    });
    if (loop.needsEnter) {
      const speech = ctx.lang === "he"
        ? "גיט רוצה ללחוץ Enter, וזה עלול לשלוח או לאשר משהו. אמור אישור כדי להמשיך, או ביטול."
        : "Git wants to press Enter, which might send or confirm something. Say confirm to continue, or cancel.";
      return {
        ok: false,
        speech,
        summary: "enter confirmation",
        pending: {
          command: { type: "hotkey", keys: ["enter"] },
          speech,
          summary: "Enter",
          lang: ctx.lang,
        },
      };
    }
    return {
      ok: loop.ok && !loop.stopped,
      speech: loop.speech,
      summary: loop.stopped ? "computer use stopped" : `computer use ${loop.steps}`,
    };
  }
}

function affectsPc(command: Command): boolean {
  return ["open_app", "close_app", "open_url", "youtube", "spotify", "media", "volume", "window", "lock", "power", "mouse", "hotkey", "type_text", "screenshot", "computer_use", "send_message", "brightness", "clipboard", "smart_home"].includes(command.type);
}
