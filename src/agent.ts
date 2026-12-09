import path from "node:path";
import { AppCatalog } from "./apps.js";
import { GeminiBrain } from "./brain/gemini.js";
import { GeminiLiveSession } from "./brain/live.js";
import type { Brain, FnCall } from "./brain/types.js";
import { Executor } from "./executor.js";
import { greeting, shouldGreet, systemTimeZone } from "./format.js";
import { isCancelUtterance, isConfirmUtterance, isSleepUtterance, isStopUtterance, langOf, localCommand, phrase, spokenError } from "./i18n.js";
import { runDiagnostics } from "./diagnose.js";
import { ActionLog } from "./log.js";
import { MemoryStore } from "./memory.js";
import { ConversationJournal } from "./memory/journal.js";
import type { Platform } from "./platform/types.js";
import { routeCalls, macroSteps } from "./router.js";
import type { FnCall as RouteCall } from "./router.js";
import { applySettingsPatch, loadSettings, saveSettings } from "./settings.js";
import type { Lang, PendingAction, Settings, TurnResult } from "./types.js";
import { WakeGate } from "./wake/gate.js";
import type { WakeBackend } from "./wake/sherpa.js";
import { UtteranceBuffer } from "./wake/vad.js";
import { BioVault } from "./biometric/vault.js";
import { piperWav } from "./voice/piper.js";
import { bufferToPcm, pcm16ToWav, pcmToBuffer } from "./wav.js";

export type ClientEvent =
  | { type: "state"; state: string }
  | { type: "wake" }
  | { type: "transcript"; text: string }
  | { type: "reply"; text: string; audioBase64?: string }
  | { type: "need_confirm"; summary: string; speech: string }
  | { type: "timer"; text: string }
  | { type: "greeting"; text: string }
  | { type: "error"; message: string }
  | { type: "executed"; summary: string; ok: boolean }
  | { type: "level"; value: number }
  | { type: "control"; kind: "volume" | "brightness" | "media"; value: number }
  | { type: "files"; names: string[] }
  | { type: "need_biometric"; speech: string }
  | { type: "screen"; mode: "lock" }
  | { type: "panel"; panel: "key" | "settings" | "diagnose" | "off" };

interface Ear {
  armed: boolean;
  ptt: boolean;
  buffer: UtteranceBuffer;
  live: GeminiLiveSession | null;
  liveFailed: boolean;
  opening: boolean;
}

export class GitAgent {
  settings: Settings;
  readonly pairingCode: () => string;
  pending?: PendingAction;
  private readonly apps: AppCatalog;
  private readonly memory: MemoryStore;
  private readonly log: ActionLog;
  private readonly executor: Executor;
  private readonly gate: WakeGate;
  private readonly ears = new Map<string, Ear>();
  private readonly listeners = new Set<(event: ClientEvent) => void>();
  private history: { role: "user" | "model"; text: string }[] = [];
  private readonly bio: BioVault;
  private readonly journal: ConversationJournal;
  private lastLevel = 0;
  private speakTimer: ReturnType<typeof setTimeout> | null = null;
  private awake = false;
  private quietSince = 0;
  private speakingUntil = 0;
  private inflight = 0;

  constructor(
    private readonly deps: {
      dataDir: string;
      homeDir: string;
      settings: Settings;
      platform: Platform;
      brain: Brain;
      wake: WakeBackend | null;
      now: () => Date;
      fetchImpl: typeof fetch;
    },
  ) {
    this.settings = deps.settings;
    this.apps = new AppCatalog(deps.settings.customApps);
    this.memory = new MemoryStore(path.join(deps.dataDir, "memory.json"));
    this.log = new ActionLog(path.join(deps.dataDir, "actions.jsonl"));
    this.gate = new WakeGate(deps.settings.wakeSensitivity);
    this.executor = new Executor({
      platform: deps.platform,
      brain: deps.brain,
      memory: this.memory,
      log: this.log,
      settings: () => this.settings,
      macros: () => this.settings.macros,
      apps: () => new AppCatalog(this.settings.customApps),
      homeDir: deps.homeDir,
      dataDir: deps.dataDir,
      now: deps.now,
      fetchImpl: deps.fetchImpl,
      onTimer: (text, lang) => {
        this.emit({ type: "timer", text });
        this.emit({ type: "reply", text });
        void this.attachVoice(text, lang);
      },
      onPlan: (text) => this.emit({ type: "reply", text }),
    });
    this.pairingCode = () => "";
    this.bio = new BioVault(deps.dataDir);
    void this.bio.restoreFromDpapi();
    this.journal = new ConversationJournal(deps.dataDir);
    this.history = this.journal.recent(8);
    this.memory.onFact = (text) => this.journal.add("fact", text);
    this.memory.extraRecall = (topic) => this.journal.search(topic, 8).map((hit) => `${hit.role}: ${hit.text}`).join("\n");
  }

  searchMemory(query?: string) {
    return this.journal.search(query);
  }

  clearMemory(): void {
    this.journal.clear();
    this.history = [];
  }

  /** First launch after the installer saved a key. The orb speaks once, then sleeps. */
  welcomeOnce(): void {
    if (this.settings.welcomed || !this.deps.brain.hasKey()) return;
    this.updateSettings({ welcomed: true });
    this.wakeUp();
    const text = "שלום אלעד, אני גיט. תגיד היי גיט כשתצטרך אותי.";
    this.emit({ type: "reply", text });
    void this.attachVoice(text, "he").then((wav) => {
      this.publish({
        ok: true,
        speech: text,
        lang: "he",
        transcript: "",
        pending: false,
        state: "speaking",
        audioWav: wav,
      });
      const ms = wav && wav.length > 44 ? Math.min(12000, Math.round(((wav.length - 44) / 2 / 24000) * 1000) + 800) : 7000;
      setTimeout(() => this.enterSleep(), ms);
    });
  }

  /** Fallback when the installer did not hand over a key. The orb shows a small input, not a window. */
  askForKey(): void {
    this.wakeUp();
    this.emit({ type: "panel", panel: "key" });
    this.emit({ type: "reply", text: "כדי שאוכל לעבוד, צריך מפתח Gemini." });
  }

  /** Wake from the PC hotkey or the Windows speech recognizer. */
  hearKeyword(phrase: string, confidence = 1): void {
    const decision = this.gate.onKeyword(phrase, confidence, this.deps.now().getTime(), this.ears.size > 0 && [...this.ears.values()].some((ear) => ear.armed));
    if (decision === "stop") {
      void this.stop("wake").then((result) => this.publish(result));
      return;
    }
    if (decision !== "wake") return;
    this.wakeUp();
  }

  biometricStatus() {
    return this.bio.status();
  }

  enrollPin(pin: string): void {
    this.bio.enrollPin(pin);
  }

  enrollFace(embedding: number[]): void {
    this.bio.enrollFace(embedding);
  }

  enrollVoice(pcm: Int16Array): void {
    this.bio.enrollVoice(pcm);
  }

  settingsLocked(now = this.deps.now().getTime()): boolean {
    const status = this.bio.status();
    return (status.pin || status.face) && !this.bio.sessionOpen(now);
  }

  get platform(): Platform {
    return this.deps.platform;
  }

  get brain(): Brain {
    return this.deps.brain;
  }

  get wakeAvailable(): boolean {
    return this.deps.wake !== null;
  }

  subscribe(listener: (event: ClientEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: ClientEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  recentLog() {
    return this.log.recent();
  }

  openEar(id: string): void {
    this.ears.set(id, {
      armed: this.awake,
      ptt: false,
      buffer: new UtteranceBuffer(this.settings.wakeSensitivity),
      live: null,
      liveFailed: false,
      opening: false,
    });
  }

  closeEar(id: string): void {
    const ear = this.ears.get(id);
    ear?.live?.close();
    this.ears.delete(id);
  }

  setPtt(id: string, active: boolean): void {
    const ear = this.ears.get(id);
    if (ear) ear.ptt = active;
  }

  notePcm(id: string, pcm: Int16Array): void {
    const ear = this.ears.get(id);
    if (!ear || ear.ptt || !this.settings.wakeEnabled) return;
    if (ear.live && ear.armed) {
      ear.live.sendPcm(Buffer.from(pcmToBuffer(pcm)).toString("base64"));
      return;
    }
    const nowMs = this.deps.now().getTime();
    const keyword = this.deps.wake?.feed(pcm) ?? null;
    if (keyword) {
      const decision = this.gate.onKeyword(keyword, 1, nowMs, this.awake);
      if (decision === "stop") {
        void this.stop("wake").then((result) => this.publish(result));
        return;
      }
      if (decision === "wake") {
        this.wakeUp(id);
        return;
      }
    }
    if (!this.awake) return;
    const level = Math.min(1, rmsOfPcm(pcm) * 4);
    if (level > 0.2 && nowMs < this.speakingUntil) {
      this.speakingUntil = 0;
      if (this.speakTimer) clearTimeout(this.speakTimer);
      this.emit({ type: "state", state: "listening" });
    }
    if (nowMs - this.lastLevel > 80) {
      this.lastLevel = nowMs;
      this.emit({ type: "level", value: level });
    }
    if (level > 0.08) this.quietSince = nowMs;
    else this.maybeSleep(nowMs, ear.live !== null);
    if (!ear.armed || ear.live) return;
    const chunk = ear.buffer.push(pcm);
    if (chunk.ended && chunk.audio) {
      ear.buffer.reset();
      const wav = pcm16ToWav(pcmToBuffer(chunk.audio), 16000);
      void this.finishAudio(wav, "audio/wav");
    }
  }

  private wakeUp(id?: string): void {
    const first = !this.awake;
    this.awake = true;
    this.quietSince = this.deps.now().getTime();
    const ears = id ? [this.ears.get(id)].filter((ear): ear is Ear => Boolean(ear)) : [...this.ears.values()];
    for (const ear of ears) {
      ear.armed = true;
      ear.buffer.reset();
    }
    this.deps.platform.setIndicator("listening");
    this.emit({ type: "wake" });
    this.emit({ type: "state", state: "listening" });
    if (first) {
      const now = this.deps.now().getTime();
      if (shouldGreet(this.memory.lastGreetingAt, now)) {
        const lang = this.settings.uiLanguage;
        const text = greeting(this.deps.now(), this.settings.ownerName, lang, this.settings.timeZone || systemTimeZone());
        this.memory.markGreeted(now);
        this.emit({ type: "greeting", text });
      }
    }
    const target = id ?? [...this.ears.keys()][0];
    const ear = target ? this.ears.get(target) : undefined;
    if (target && ear && this.settings.useLive && this.deps.brain.hasKey() && !ear.liveFailed) void this.armLive(target);
  }

  private maybeSleep(now: number, busy: boolean): void {
    if (!this.awake || busy || this.inflight > 0 || now < this.speakingUntil) return;
    if (this.quietSince === 0) this.quietSince = now;
    if (now - this.quietSince < 8000) return;
    this.enterSleep();
  }

  private enterSleep(): void {
    this.awake = false;
    this.quietSince = 0;
    if (this.speakTimer) clearTimeout(this.speakTimer);
    for (const ear of this.ears.values()) {
      ear.armed = false;
      ear.buffer.reset();
      ear.live?.close();
      ear.live = null;
    }
    this.deps.platform.setIndicator("off");
    this.emit({ type: "state", state: "idle" });
  }

  private goSleep(lang: Lang, transcript: string): TurnResult {
    const speech = lang === "he" ? "בסדר, אני נרדם." : "Going to sleep.";
    return { ok: true, speech, lang, transcript, pending: false, state: "idle", sleep: true };
  }

  private async armLive(id: string): Promise<void> {
    const ear = this.ears.get(id);
    if (!ear || ear.opening || ear.live) return;
    ear.opening = true;
    const session = new GeminiLiveSession({
      apiKey: this.settings.geminiApiKey,
      model: this.settings.geminiLiveModel,
      fallbackModel: this.settings.geminiLiveFallback,
      voice: this.settings.ttsVoice,
      memory: this.memory.promptBlock(),
      appList: new AppCatalog(this.settings.customApps).promptList(),
      macroList: this.settings.macros.map((macro) => macro.name).join(", "),
      pending: this.pending?.summary,
      onEvent: (event) => {
        if (event.type === "inputTranscript" && event.text) this.emit({ type: "transcript", text: event.text });
        if (event.type === "outputTranscript" && event.finished && event.text) this.emit({ type: "reply", text: event.text });
        if (event.type === "audio") this.emit({ type: "reply", text: "", audioBase64: wavFromLive(event.data, event.mimeType) });
        if (event.type === "toolCall") void this.onLiveTools(id, event.calls);
        if (event.type === "error") {
          if (event.message === "live-drop") {
            ear.liveFailed = true;
            this.emit({ type: "error", message: this.settings.uiLanguage === "he" ? "החיבור ל-Gemini נותק." : "The Gemini connection dropped." });
          } else this.emit({ type: "error", message: event.message });
        }
        if (event.type === "turnComplete") this.emit({ type: "state", state: "idle" });
      },
    });
    try {
      await session.open();
      ear.live = session;
    } catch (error) {
      ear.liveFailed = true;
      this.emit({ type: "error", message: error instanceof Error ? error.message : "live failed" });
    } finally {
      ear.opening = false;
    }
  }

  private async onLiveTools(id: string, calls: FnCall[]): Promise<void> {
    const ear = this.ears.get(id);
    const result = await this.applyCalls(calls, calls.map(() => "").join(" ") || this.pending?.summary || "", false);
    ear?.live?.sendToolResponse(calls, result.speech);
    this.publish(result);
  }

  async handleText(text: string, opts: { explicitConfirm?: boolean } = {}): Promise<TurnResult> {
    return this.guard(() => this.answerText(text, opts));
  }

  private async answerText(text: string, opts: { explicitConfirm?: boolean } = {}): Promise<TurnResult> {
    const lang = langOf(text, this.settings.uiLanguage);
    if (isStopUtterance(text)) return this.stop("voice");
    if (isSleepUtterance(text)) return this.goSleep(lang, text);
    const local = localCommand(text);
    if (local === "sensitivity-up" || local === "sensitivity-down") {
      const next = Math.max(0, Math.min(100, this.settings.wakeSensitivity + (local === "sensitivity-up" ? 10 : -10)));
      this.updateSettings({ wakeSensitivity: next });
      const speech = lang === "he" ? `רגישות ${next}.` : `Sensitivity ${next}.`;
      return this.say(speech, lang, text);
    }
    if (local === "diagnose") {
      const checks = await runDiagnostics(this, process.env.GIT_MODELS_DIR || "assets/kws");
      const bad = checks.filter((check) => !check.ok);
      const speech = bad.length === 0
        ? (lang === "he" ? "הכל תקין." : "Everything looks fine.")
        : (lang === "he" ? bad.map((check) => check.he).join(" ") : bad.map((check) => check.en).join(" "));
      this.emit({ type: "panel", panel: "diagnose" });
      return this.say(speech, lang, text);
    }
    if (this.pending && (opts.explicitConfirm || isConfirmUtterance(text))) return this.executePending();
    if (this.pending && isCancelUtterance(text)) return this.cancelPending(lang);
    if (!opts.explicitConfirm && !this.deps.brain.hasKey()) {
      return this.say(phrase("needKey", lang), lang, text);
    }
    this.executor.generation += 1;
    const understood = await this.deps.brain.understand({
      text,
      history: this.history,
      memory: this.memory.promptBlock(),
      appList: new AppCatalog(this.settings.customApps).promptList(),
      macroList: this.settings.macros.map((macro) => `${macro.name}: ${macro.phrases.join(", ")}`).join("\n"),
      pending: this.pending?.summary,
    });
    const transcript = understood.transcript || text;
    if (isStopUtterance(transcript)) return this.stop("voice");
    if (isSleepUtterance(transcript)) return this.goSleep(langOf(transcript, lang), transcript);
    if (this.pending && isConfirmUtterance(transcript)) return this.executePending();
    if (this.pending && isCancelUtterance(transcript)) return this.cancelPending(langOf(transcript, lang));
    return this.applyCalls(understood.calls, transcript, false);
  }

  async handleAudio(audio: Buffer, mime: string): Promise<TurnResult> {
    return this.guard(() => this.answerAudio(audio, mime));
  }

  private async answerAudio(audio: Buffer, mime: string): Promise<TurnResult> {
    if (!this.deps.brain.hasKey()) return this.say(phrase("needKey", this.settings.uiLanguage), this.settings.uiLanguage, "");
    if (this.bio.status().voice && !this.settings.allowGuests && (mime.includes("wav") || mime.includes("pcm"))) {
      const pcm = bufferToPcm(mime.includes("wav") && audio.length > 44 ? audio.subarray(44) : audio);
      const owner = this.bio.verifyVoice(pcm, this.settings.voiceStrictness);
      if (!owner) {
        const lang = this.settings.uiLanguage;
        return this.say(lang === "he" ? "הקול הזה לא רשום אצלי." : "That voice is not enrolled.", lang, "");
      }
    }
    this.executor.generation += 1;
    const understood = await this.deps.brain.understand({
      audioBase64: audio.toString("base64"),
      mimeType: mime,
      history: this.history,
      memory: this.memory.promptBlock(),
      appList: new AppCatalog(this.settings.customApps).promptList(),
      macroList: this.settings.macros.map((macro) => macro.name).join(", "),
      pending: this.pending?.summary,
    });
    const transcript = understood.transcript;
    this.emit({ type: "transcript", text: transcript });
    if (isStopUtterance(transcript)) return this.stop("voice");
    if (isSleepUtterance(transcript)) return this.goSleep(langOf(transcript, this.settings.uiLanguage), transcript);
    if (this.pending && isConfirmUtterance(transcript)) return this.executePending();
    if (this.pending && isCancelUtterance(transcript)) return this.cancelPending(langOf(transcript, this.settings.uiLanguage));
    return this.applyCalls(understood.calls, transcript, false);
  }

  async confirm(): Promise<TurnResult> {
    if (!this.pending) return this.say(phrase("nothingPending", this.settings.uiLanguage), this.settings.uiLanguage, "");
    return this.executePending();
  }

  async cancel(): Promise<TurnResult> {
    return this.cancelPending(this.pending?.lang ?? this.settings.uiLanguage);
  }

  async stop(reason: string): Promise<TurnResult> {
    this.executor.generation += 1;
    this.pending = undefined;
    this.enterSleep();
    this.log.add({ type: "stop", ok: true, summary: reason });
    const lang = this.settings.uiLanguage;
    const speech = phrase("stopped", lang);
    return { ok: true, speech, lang, transcript: "", pending: false, state: "idle", sleep: true };
  }

  private async guard(work: () => Promise<TurnResult>): Promise<TurnResult> {
    this.inflight += 1;
    try {
      return await work();
    } finally {
      this.inflight = Math.max(0, this.inflight - 1);
      this.quietSince = this.deps.now().getTime();
    }
  }

  updateSettings(patch: Record<string, unknown>): { ok: true; settings: Settings } | { ok: false; error: string } {
    const applied = applySettingsPatch(this.settings, patch);
    if (!applied.ok) return applied;
    this.settings = applied.settings;
    saveSettings(this.deps.dataDir, this.settings);
    this.gate.setSensitivity(this.settings.wakeSensitivity);
    this.deps.wake?.setSensitivity(this.settings.wakeSensitivity);
    return applied;
  }

  private async finishAudio(wav: Buffer, mime: string): Promise<void> {
    try {
      const result = await this.handleAudio(wav, mime);
      this.publish(result);
    } catch (error) {
      const lang = this.settings.uiLanguage;
      const speech = spokenError(error, lang);
      this.emit({ type: "error", message: speech });
      this.emit({ type: "reply", text: speech });
    }
  }

  private async applyCalls(calls: FnCall[], transcript: string, explicitConfirm: boolean): Promise<TurnResult> {
    const route = routeCalls({
      calls: calls as RouteCall[],
      utterance: transcript,
      pending: this.pending,
      explicitConfirm,
      langFallback: this.settings.uiLanguage,
      apps: new AppCatalog(this.settings.customApps),
      macros: this.settings.macros,
      confirmBeforeEnter: this.settings.confirmBeforeEnter,
    });
    if (route.stop) return this.stop("tool");
    const lang = route.lang;
    if (!route.pending && route.commands.length === 0 && !route.speech) {
      return this.say(phrase("pardon", lang), lang, transcript);
    }
    if (route.commands.some((command) => command.type !== "chat")) this.pending = undefined;
    if (route.pending && route.commands.length === 0) {
      this.pending = route.pending;
      const result: TurnResult = {
        ok: true,
        speech: route.speech,
        lang,
        transcript,
        pending: true,
        state: "confirm",
      };
      this.rememberTurn(transcript, route.speech);
      await this.attachVoice(route.speech, lang).then((audio) => {
        result.audioWav = audio;
      });
      return result;
    }
    const speeches = [route.speech];
    let ok = true;
    for (const command of expand(route.commands, this.settings.macros, new AppCatalog(this.settings.customApps))) {
      const executed = await this.executor.run(command, { confirmed: route.confirmed, lang, dryNote: this.deps.platform.kind === "dry-run" });
      if (executed.speech) speeches.push(executed.speech);
      this.emit({ type: "executed", summary: executed.summary, ok: executed.ok });
      if (executed.control) this.emit({ type: "control", kind: executed.control.kind, value: executed.control.value });
      if (executed.files?.length) this.emit({ type: "files", names: executed.files });
      if (command.type === "lock") this.emit({ type: "screen", mode: "lock" });
      if (command.type === "web_search" || command.type === "file_search" || command.type === "weather") {
        this.emit({ type: "state", state: "searching" });
      }
      if (executed.pending) {
        this.pending = executed.pending;
        speeches.push(executed.pending.speech);
        break;
      }
      if (!executed.ok) ok = false;
    }
    const speech = dedupe(speeches.filter(Boolean).join(" "));
    this.rememberTurn(transcript, speech);
    const result: TurnResult = {
      ok,
      speech,
      lang,
      transcript,
      pending: Boolean(this.pending),
      state: this.pending ? "confirm" : "speaking",
    };
    result.audioWav = await this.attachVoice(speech, lang);
    return result;
  }

  async unlockWithPin(pin: string): Promise<TurnResult> {
    const ok = this.bio.verifyPin(pin, this.deps.now().getTime());
    const lang = this.pending?.lang ?? this.settings.uiLanguage;
    if (!ok) return { ok: false, speech: lang === "he" ? "הקוד לא נכון." : "Wrong PIN.", lang, transcript: "", pending: false, state: "error" };
    if (this.pending?.stage === "bio") this.pending = { ...this.pending, stage: "confirm" };
    if (this.pending) return this.executePending();
    return this.say(lang === "he" ? "נפתח." : "Unlocked.", lang, "");
  }

  async unlockWithFace(embedding: number[]): Promise<TurnResult> {
    const ok = this.bio.verifyFace(embedding, this.deps.now().getTime());
    const lang = this.pending?.lang ?? this.settings.uiLanguage;
    if (!ok) return this.say(lang === "he" ? "הפנים לא תאמו." : "The face did not match.", lang, "");
    if (this.pending?.stage === "bio") this.pending = { ...this.pending, stage: "confirm" };
    if (this.pending) return this.executePending();
    return this.say(lang === "he" ? "נפתח." : "Unlocked.", lang, "");
  }

  private async executePending(): Promise<TurnResult> {
    const pending = this.pending;
    if (!pending) return this.say(phrase("nothingPending", this.settings.uiLanguage), this.settings.uiLanguage, "");
    if (pending.stage === "bio") {
      this.pending = pending;
      return { ok: false, speech: pending.speech, lang: pending.lang, transcript: "", pending: true, state: "confirm" };
    }
    if (this.bio.required(pending.command, this.settings, this.deps.now().getTime())) {
      const speech = pending.lang === "he"
        ? "זה רגיש. צריך את הפנים או את הקוד, רק על המחשב."
        : "That's sensitive. Use your face or PIN. It stays on this PC.";
      this.pending = { ...pending, stage: "bio", speech };
      this.emit({ type: "need_biometric", speech });
      return { ok: true, speech, lang: pending.lang, transcript: "", pending: true, state: "confirm" };
    }
    this.pending = undefined;
    this.executor.generation += 1;
    const executed = await this.executor.run(pending.command, {
      confirmed: true,
      lang: pending.lang,
      dryNote: this.deps.platform.kind === "dry-run",
    });
    if (executed.pending) this.pending = executed.pending;
    const speech = executed.speech || pending.speech;
    this.emit({ type: "executed", summary: executed.summary, ok: executed.ok });
    const result: TurnResult = {
      ok: executed.ok,
      speech,
      lang: pending.lang,
      transcript: "",
      pending: Boolean(this.pending),
      state: this.pending ? "confirm" : "speaking",
    };
    result.audioWav = await this.attachVoice(speech, pending.lang);
    return result;
  }

  private cancelPending(lang: Lang): TurnResult {
    this.pending = undefined;
    return this.say(phrase("cancelled", lang), lang, "");
  }

  private say(speech: string, lang: Lang, transcript: string): TurnResult {
    return { ok: true, speech, lang, transcript, pending: false, state: "speaking" };
  }

  private rememberTurn(user: string, model: string): void {
    if (user) {
      this.history.push({ role: "user", text: user.slice(0, 500) });
      this.journal.add("user", user);
    }
    if (model) {
      this.history.push({ role: "model", text: model.slice(0, 500) });
      this.journal.add("model", model);
    }
    this.history = this.history.slice(-8);
  }

  private async attachVoice(speech: string, lang: Lang): Promise<Buffer | null> {
    if (!speech.trim()) return null;
    if (this.deps.brain.id === "gemini") {
      const cloud = await this.deps.brain.speak(speech, lang);
      if (cloud?.wav) return cloud.wav;
    }
    return piperWav(speech, this.settings.piperBin, this.settings.piperModel);
  }

  publish(result: TurnResult): void {
    if (result.transcript) this.emit({ type: "transcript", text: result.transcript });
    this.emit({
      type: "reply",
      text: result.speech,
      audioBase64: result.audioWav ? result.audioWav.toString("base64") : undefined,
    });
    if (result.pending && this.pending) this.emit({ type: "need_confirm", summary: this.pending.summary, speech: result.speech });
    if (this.speakTimer) clearTimeout(this.speakTimer);
    if (result.pending) {
      this.emit({ type: "state", state: "listening" });
      this.deps.platform.setIndicator("listening");
      return;
    }
    if (result.sleep) {
      this.enterSleep();
      return;
    }
    this.awake = true;
    this.quietSince = this.deps.now().getTime();
    if (result.audioWav && result.audioWav.length > 44) {
      this.emit({ type: "state", state: "speaking" });
      this.deps.platform.setIndicator("speaking");
      const ms = Math.min(20000, Math.round(((result.audioWav.length - 44) / 2 / 24000) * 1000) + 500);
      this.speakingUntil = this.deps.now().getTime() + ms;
      this.speakTimer = setTimeout(() => {
        this.speakingUntil = 0;
        this.quietSince = this.deps.now().getTime();
        if (this.awake) this.deps.platform.setIndicator("listening");
      }, ms);
      return;
    }
    this.emit({ type: "state", state: "listening" });
    this.deps.platform.setIndicator("listening");
  }
}

function rmsOfPcm(pcm: Int16Array): number {
  if (pcm.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) sum += ((pcm[i] ?? 0) / 32768) ** 2;
  return Math.sqrt(sum / Math.max(1, pcm.length));
}

function expand(commands: import("./types.js").Command[], macros: Settings["macros"], apps: AppCatalog) {
  const out: import("./types.js").Command[] = [];
  for (const command of commands) {
    if (command.type === "macro") {
      const steps = macroSteps(macros, command.name, apps);
      if (steps) out.push(...steps);
      else out.push(command);
    } else out.push(command);
  }
  return out;
}

function dedupe(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function wavFromLive(pcmBase64: string, mime: string): string {
  const rate = /rate=(\d+)/.exec(mime)?.[1];
  const pcm = Buffer.from(pcmBase64, "base64");
  return pcm16ToWav(pcm, rate ? Number(rate) : 24000).toString("base64");
}

export function createBrain(settings: Settings, fetchImpl: typeof fetch): Brain {
  return new GeminiBrain(() => settings, fetchImpl);
}

export function reloadSettings(agent: GitAgent, dataDir: string): void {
  agent.settings = loadSettings(dataDir);
}
