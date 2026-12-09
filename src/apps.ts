import path from "node:path";
import type { CustomApp } from "./types.js";
import { norm } from "./i18n.js";

export interface AppDef {
  id: string;
  names: string[];
  /** Taskkill image name. Explorer is never killed. */
  image: string;
  launch: LaunchSpec;
}

export type LaunchSpec =
  | { kind: "exe"; file: string }
  | { kind: "candidates"; candidates: string[]; fallback: string }
  | { kind: "protocol"; protocol: string };

export interface LaunchPlan {
  file: string;
  args: string[];
}

const BLOCKED_BASENAMES = new Set([
  "cmd.exe",
  "powershell.exe",
  "pwsh.exe",
  "bash.exe",
  "wsl.exe",
  "wscript.exe",
  "cscript.exe",
  "mshta.exe",
  "regsvr32.exe",
  "rundll32.exe",
  "reg.exe",
  "sc.exe",
  "net.exe",
  "netsh.exe",
  "bitsadmin.exe",
  "wmic.exe",
  "ftp.exe",
  "certutil.exe",
  "msiexec.exe",
]);

export const BUILTIN_APPS: AppDef[] = [
  {
    id: "chrome",
    names: ["chrome", "google chrome", "כרום", "גוגל כרום"],
    image: "chrome.exe",
    launch: {
      kind: "candidates",
      candidates: [
        "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe",
        "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe",
        "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe",
      ],
      fallback: "chrome.exe",
    },
  },
  {
    id: "edge",
    names: ["edge", "microsoft edge", "אדג", "מיקרוסופט אדג"],
    image: "msedge.exe",
    launch: {
      kind: "candidates",
      candidates: [
        "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe",
        "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe",
      ],
      fallback: "msedge.exe",
    },
  },
  {
    id: "firefox",
    names: ["firefox", "פיירפוקס"],
    image: "firefox.exe",
    launch: {
      kind: "candidates",
      candidates: [
        "%ProgramFiles%\\Mozilla Firefox\\firefox.exe",
        "%ProgramFiles(x86)%\\Mozilla Firefox\\firefox.exe",
      ],
      fallback: "firefox.exe",
    },
  },
  {
    id: "spotify",
    names: ["spotify", "ספוטיפיי"],
    image: "Spotify.exe",
    launch: {
      kind: "candidates",
      candidates: ["%AppData%\\Spotify\\Spotify.exe", "%LocalAppData%\\Microsoft\\WindowsApps\\Spotify.exe"],
      fallback: "spotify:",
    },
  },
  {
    id: "vscode",
    names: ["vscode", "vs code", "visual studio code", "code", "קוד", "ויזואל סטודיו קוד"],
    image: "Code.exe",
    launch: {
      kind: "candidates",
      candidates: [
        "%LocalAppData%\\Programs\\Microsoft VS Code\\Code.exe",
        "%ProgramFiles%\\Microsoft VS Code\\Code.exe",
      ],
      fallback: "Code.exe",
    },
  },
  {
    id: "explorer",
    names: ["explorer", "file explorer", "files", "סייר", "סייר הקבצים", "קבצים"],
    image: "explorer.exe",
    launch: { kind: "exe", file: "explorer.exe" },
  },
  {
    id: "notepad",
    names: ["notepad", "פנקס", "פנקס רשימות", "נוטפד"],
    image: "notepad.exe",
    launch: { kind: "exe", file: "notepad.exe" },
  },
  {
    id: "calculator",
    names: ["calculator", "calc", "מחשבון"],
    image: "CalculatorApp.exe",
    launch: { kind: "exe", file: "calc.exe" },
  },
  {
    id: "paint",
    names: ["paint", "צייר", "פיינט"],
    image: "mspaint.exe",
    launch: { kind: "exe", file: "mspaint.exe" },
  },
  {
    id: "terminal",
    names: ["terminal", "windows terminal", "טרמינל"],
    image: "WindowsTerminal.exe",
    launch: { kind: "exe", file: "wt.exe" },
  },
  {
    id: "settings",
    names: ["settings", "הגדרות"],
    image: "SystemSettings.exe",
    launch: { kind: "protocol", protocol: "ms-settings:" },
  },
  {
    id: "taskmgr",
    names: ["task manager", "taskmgr", "מנהל המשימות"],
    image: "Taskmgr.exe",
    launch: { kind: "exe", file: "taskmgr.exe" },
  },
  {
    id: "whatsapp",
    names: ["whatsapp", "וואטסאפ", "ווטסאפ"],
    image: "WhatsApp.exe",
    launch: { kind: "protocol", protocol: "whatsapp:" },
  },
  {
    id: "discord",
    names: ["discord", "דיסקורד"],
    image: "Discord.exe",
    launch: {
      kind: "candidates",
      candidates: ["%LocalAppData%\\Discord\\Update.exe"],
      fallback: "Discord.exe",
    },
  },
  {
    id: "steam",
    names: ["steam", "סטים"],
    image: "steam.exe",
    launch: {
      kind: "candidates",
      candidates: ["%ProgramFiles(x86)%\\Steam\\steam.exe", "%ProgramFiles%\\Steam\\steam.exe"],
      fallback: "steam://open/main",
    },
  },
];

const ENV_MAP: Record<string, string> = {
  programfiles: "ProgramFiles",
  "programfiles(x86)": "ProgramFiles(x86)",
  localappdata: "LOCALAPPDATA",
  appdata: "APPDATA",
  userprofile: "USERPROFILE",
  systemroot: "SystemRoot",
};

export function expandKnownPath(input: string, env: NodeJS.ProcessEnv): string {
  return input.replace(/%([^%]+)%/g, (_all, name: string) => {
    const key = ENV_MAP[name.toLowerCase()];
    if (!key) return "";
    return env[key] ?? "";
  });
}

export function basenameExe(file: string): string {
  return path.win32.basename(file.replace(/\//g, "\\"));
}

export function isSafeExePath(exe: string): boolean {
  if (!exe || /[\r\n\0"'&|<>^%]/.test(exe)) return false;
  const base = basenameExe(exe).toLowerCase();
  if (BLOCKED_BASENAMES.has(base)) return false;
  if (/^[a-zA-Z]:\\(?:[^<>:"/\\|?*\r\n]+\\)*[^<>:"/\\|?*\r\n]+\.exe$/i.test(exe)) return true;
  if (/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,40}\.exe$/i.test(exe)) return true;
  if (/^wt\.exe$/i.test(exe) || /^calc\.exe$/i.test(exe)) return true;
  return false;
}

export function assertProtocol(uri: string): boolean {
  const match = /^([a-z][a-z0-9+.-]*):(.*)$/i.exec(uri);
  if (!match) return false;
  const scheme = (match[1] ?? "").toLowerCase();
  if (!["spotify", "whatsapp", "steam", "ms-settings", "http", "https"].includes(scheme)) return false;
  if (/[\r\n\0"<>^|`]/.test(uri)) return false;
  return true;
}

export function planLaunch(
  app: AppDef,
  env: NodeJS.ProcessEnv,
  exists: (file: string) => boolean,
): LaunchPlan | { protocol: string } | { error: string } {
  const spec = app.launch;
  if (spec.kind === "protocol") {
    if (!assertProtocol(spec.protocol)) return { error: "bad protocol" };
    return { protocol: spec.protocol };
  }
  if (spec.kind === "exe") {
    if (!isSafeExePath(spec.file) && spec.file !== "calc.exe" && spec.file !== "wt.exe") {
      if (!isSafeExePath(spec.file)) return { error: "blocked exe" };
    }
    if (!isSafeExePath(spec.file)) return { error: "blocked exe" };
    return { file: spec.file, args: [] };
  }
  for (const candidate of spec.candidates) {
    const full = expandKnownPath(candidate, env);
    if (!full || full.includes("%")) continue;
    if (exists(full) && isSafeExePath(full)) return { file: full, args: [] };
  }
  if (spec.fallback.includes(":")) {
    if (!assertProtocol(spec.fallback)) return { error: "bad protocol" };
    return { protocol: spec.fallback };
  }
  if (!isSafeExePath(spec.fallback)) return { error: "blocked exe" };
  return { file: spec.fallback, args: [] };
}

export function planClose(app: AppDef): LaunchPlan | { refuse: string } {
  if (app.id === "explorer") return { refuse: "explorer" };
  if (!/^[\w.-]+\.exe$/i.test(app.image)) return { refuse: "bad-image" };
  if (BLOCKED_BASENAMES.has(app.image.toLowerCase())) return { refuse: "blocked" };
  return { file: "taskkill.exe", args: ["/IM", app.image, "/T"] };
}

export function planOpenUrl(url: string): LaunchPlan {
  return { file: "rundll32.exe", args: ["url.dll,FileProtocolHandler", url] };
}

export function planPower(action: "sleep" | "shutdown" | "restart" | "cancel"): LaunchPlan {
  switch (action) {
    case "shutdown":
      return { file: "shutdown.exe", args: ["/s", "/t", "60", "/c", "Git"] };
    case "restart":
      return { file: "shutdown.exe", args: ["/r", "/t", "60", "/c", "Git"] };
    case "cancel":
      return { file: "shutdown.exe", args: ["/a"] };
    case "sleep":
      return { file: "rundll32.exe", args: ["powrprof.dll,SetSuspendState", "0,1,0"] };
  }
}

export function planLock(): LaunchPlan {
  return { file: "rundll32.exe", args: ["user32.dll,LockWorkStation"] };
}

export class AppCatalog {
  constructor(private readonly custom: CustomApp[] = []) {}

  all(): AppDef[] {
    const extra: AppDef[] = [];
    for (const app of this.custom) {
      if (!isSafeExePath(app.exe)) continue;
      const id = norm(app.id).replace(/\s+/g, "-") || basenameExe(app.exe);
      extra.push({
        id,
        names: app.names.map((n) => norm(n)).filter(Boolean),
        image: basenameExe(app.exe),
        launch: { kind: "exe", file: app.exe },
      });
    }
    return [...BUILTIN_APPS, ...extra];
  }

  resolve(spoken: string): AppDef | null {
    const key = norm(spoken);
    if (!key) return null;
    for (const app of this.all()) {
      if (norm(app.id) === key) return app;
      if (app.names.some((name) => norm(name) === key)) return app;
    }
    return null;
  }

  promptList(): string {
    return this.all()
      .map((app) => `${app.id}: ${app.names.join(", ")}`)
      .join("\n");
  }
}

export function customFromUnknown(value: unknown): CustomApp[] {
  if (!Array.isArray(value)) return [];
  const out: CustomApp[] = [];
  for (const row of value.slice(0, 30)) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const exe = String(rec.exe ?? "");
    const id = String(rec.id ?? "").trim().slice(0, 40);
    const names = Array.isArray(rec.names) ? rec.names.map((n) => String(n).trim()).filter(Boolean).slice(0, 8) : [];
    if (!id || !names.length || !isSafeExePath(exe)) continue;
    out.push({ id, exe, names });
  }
  return out;
}
