import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import type { GitAgent } from "./agent.js";
import { logDir, writeLog } from "./filelog.js";
import { classifyGeminiKey } from "./secrets.js";
import { tryCreateSherpa } from "./wake/sherpa.js";

export interface Check {
  id: string;
  ok: boolean;
  he: string;
  en: string;
}

export async function runDiagnostics(agent: GitAgent, modelsDir: string): Promise<Check[]> {
  const checks: Check[] = [];
  const key = agent.settings.geminiApiKey;
  checks.push(key && classifyGeminiKey(key)
    ? { id: "key", ok: true, he: "מפתח Gemini נראה תקין.", en: "The Gemini key looks valid." }
    : { id: "key", ok: false, he: "אין מפתח Gemini תקין.", en: "No valid Gemini key." });
  if (key && classifyGeminiKey(key)) {
    try {
      const tested = await agent.brain.test();
      checks.push(tested.ok
        ? { id: "gemini", ok: true, he: "Gemini ענה.", en: "Gemini answered." }
        : { id: "gemini", ok: false, he: "Gemini דחה את המפתח.", en: "Gemini rejected the key." });
    } catch {
      checks.push({ id: "gemini", ok: false, he: "אין חיבור ל-Gemini. בדקו את האינטרנט.", en: "Could not reach Gemini. Check the internet." });
    }
  }
  const wake = await tryCreateSherpa(modelsDir, agent.settings.wakeSensitivity);
  checks.push(wake
    ? { id: "wake", ok: true, he: "מודל היי גיט טעון.", en: "The hey-git model is loaded." }
    : { id: "wake", ok: false, he: "מודל ההתעוררות לא נטען.", en: "The wake model did not load." });
  wake?.close();
  let mouseOk = false;
  try {
    const moved = await agent.platform.pointer({ op: "move", x: 20, y: 20 });
    mouseOk = moved.ok;
  } catch {
    mouseOk = false;
  }
  checks.push(mouseOk
    ? { id: "mouse", ok: true, he: "העכבר זז.", en: "The mouse moved." }
    : { id: "mouse", ok: false, he: "הזזת העכבר נכשלה.", en: "The mouse move failed." });
  let tree = "";
  try {
    tree = await agent.platform.uiTree();
  } catch {
    tree = "";
  }
  checks.push({
    id: "uia",
    ok: tree.length > 0 || process.platform !== "win32",
    he: process.platform === "win32" ? (tree ? "עץ הממשק נקרא." : "עץ הממשק ריק.") : "בדיקת ממשק רצה רק על ווינדוס.",
    en: process.platform === "win32" ? (tree ? "The UI tree was read." : "The UI tree was empty.") : "UI Automation runs on Windows.",
  });
  const hits = agent.searchMemory("");
  checks.push({ id: "memory", ok: true, he: `הזיכרון נפתח. ${hits.length} רשומות.`, en: `Memory opened. ${hits.length} rows.` });
  writeLog(`diagnose ${checks.map((check) => `${check.id}:${check.ok}`).join(" ")}`);
  return checks;
}

export async function exportDiagnostics(agent: GitAgent, modelsDir: string): Promise<string> {
  const dir = logDir();
  fs.mkdirSync(dir, { recursive: true });
  const report = path.join(dir, "diagnose.json");
  const checks = await runDiagnostics(agent, modelsDir);
  fs.writeFileSync(report, JSON.stringify({ at: new Date().toISOString(), version: "4.0.0", checks }, null, 2));
  const archive = path.join(dir, "diagnose.zip");
  if (process.platform === "win32") {
    await run("powershell.exe", ["-NoProfile", "-Command", `Compress-Archive -Force -Path '${report}','${path.join(dir, "git.log")}' -DestinationPath '${archive}'`]);
    return archive;
  }
  const tar = path.join(dir, "diagnose.tar.gz");
  await run("tar", ["-czf", tar, "-C", dir, "diagnose.json"]);
  return tar;
}

function run(file: string, args: string[]): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn(file, args, { shell: false, windowsHide: true });
    child.on("error", () => resolve());
    child.on("close", () => resolve());
  });
}

export function idleSample(): { rssMb: number; cpuMs: number } {
  const cpu = process.cpuUsage();
  return { rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024), cpuMs: Math.round((cpu.user + cpu.system) / 1000) };
}
