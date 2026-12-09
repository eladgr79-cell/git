import type { Lang } from "./types.js";

export function norm(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/["'״׳]/g, "")
    .replace(/\s+/g, " ");
}

export function langOf(text: string, fallback: Lang): Lang {
  const he = (text.match(/\p{Script=Hebrew}/gu) ?? []).length;
  const lat = (text.match(/[A-Za-z]/g) ?? []).length;
  if (he > 0 && he >= lat) return "he";
  if (lat > 0) return "en";
  return fallback;
}

const PHRASES = {
  stopped: { he: "עצרתי.", en: "Stopped." },
  cancelled: { he: "בטלתי.", en: "Cancelled." },
  nothingPending: { he: "אין פעולה שממתינה לאישור.", en: "Nothing is waiting for confirmation." },
  needKey: {
    he: "חסר מפתח Gemini. מוסיפים אותו בחלון של גיט על המחשב.",
    en: "Add your Gemini API key in the Git window on the PC.",
  },
  pardon: { he: "לא שמעתי טוב. אפשר שוב?", en: "I didn't catch that. Say it again?" },
  failed: { he: "לא הצלחתי להשלים את זה.", en: "I couldn't finish that." },
  dryRun: {
    he: "רשמתי את הפעולה. על המחשב הזה אין ווינדוס, אז לא ביצעתי אותה באמת.",
    en: "I recorded that action. This machine is not Windows, so I did not run it for real.",
  },
  unknownApp: {
    he: "לא מצאתי את האפליקציה. אפשר להוסיף אותה בהגדרות.",
    en: "I don't know that app. You can add it in settings.",
  },
  badUrl: { he: "הכתובת הזו לא נראית בטוחה לפתיחה.", en: "That address is not safe to open." },
  macroMissing: { he: "אין מאקרו בשם הזה.", en: "I don't have a macro with that name." },
  macroBlocked: {
    he: "מאקרו לא יכול לכלול פעולה שדורשת אישור.",
    en: "A macro cannot include an action that needs confirmation.",
  },
  wakeMissing: {
    he: "זיהוי Hey Git עדיין לא מותקן. אפשר ללחוץ ולדבר.",
    en: "Hey Git detection is not installed yet. Hold the button and talk.",
  },
} as const;

export type PhraseId = keyof typeof PHRASES;

export function phrase(id: PhraseId, lang: Lang): string {
  return PHRASES[id][lang];
}

export function spokenError(error: unknown, lang: Lang): string {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  if (/401|403|bad_key|api key|unauth/i.test(msg)) return lang === "he" ? "המפתח של Gemini לא תקין." : "The Gemini key was rejected.";
  if (/ENOTFOUND|ECONN|ETIMEDOUT|network|offline|fetch failed|internet/i.test(msg)) return lang === "he" ? "אין חיבור לאינטרנט." : "There is no internet connection.";
  if (/mic|NotFoundError|device not found|no microphone/i.test(msg)) return lang === "he" ? "המיקרופון לא זמין." : "The microphone is not available.";
  return lang === "he" ? "משהו השתבש. אפשר לנסות שוב." : "Something went wrong. Try again.";
}

export function confirmSpeech(lang: Lang, summaryHe: string, summaryEn: string): string {
  if (lang === "he") return `${summaryHe}? אמור אישור כדי להמשיך, או ביטול.`;
  const sentence = summaryEn.charAt(0).toUpperCase() + summaryEn.slice(1);
  return `${sentence}? Say confirm to continue, or cancel.`;
}

const CONFIRM = new Set([
  "yes",
  "yeah",
  "yep",
  "confirm",
  "confirmed",
  "sure",
  "ok",
  "okay",
  "do it",
  "go ahead",
  "yes please",
  "כן",
  "אישור",
  "אשר",
  "תאשר",
  "בטח",
  "יאללה",
  "קדימה",
  "בסדר",
  "כן בבקשה",
]);

const CANCEL = new Set([
  "no",
  "nope",
  "cancel",
  "never mind",
  "dont",
  "don't",
  "לא",
  "ביטול",
  "בטל",
  "עזוב",
  "לא תודה",
]);

const STOP = new Set([
  "stop",
  "git stop",
  "hey git stop",
  "תפסיק",
  "עצור",
  "די",
  "גיט תפסיק",
  "גיט עצור",
  "היי גיט תפסיק",
  "hey git תפסיק",
]);

const SLEEP = new Set([
  "תודה",
  "תודה גיט",
  "תודה רבה",
  "לך לישון",
  "גיט לך לישון",
  "לך לישון גיט",
  "thanks",
  "thank you",
  "go to sleep",
  "git go to sleep",
]);

export function isConfirmUtterance(text: string): boolean {
  const t = norm(text);
  if (!t) return false;
  if (t.split(" ").length > 3) return false;
  return CONFIRM.has(t);
}

export function isCancelUtterance(text: string): boolean {
  const t = norm(text);
  if (!t) return false;
  if (t.split(" ").length > 3) return false;
  return CANCEL.has(t);
}

export function isSleepUtterance(text: string): boolean {
  const t = norm(text);
  if (!t || t.split(" ").length > 4) return false;
  return SLEEP.has(t);
}

export function localCommand(text: string): "sensitivity-up" | "sensitivity-down" | "diagnose" | null {
  const t = norm(text);
  if (!t) return null;
  if (/אבחון|diagnose/.test(t)) return "diagnose";
  if (/תגביר רגישות|הגבר רגישות|תעלה רגישות|raise sensitivity|more sensitive/.test(t)) return "sensitivity-up";
  if (/תנמיך רגישות|הנמך רגישות|תוריד רגישות|lower sensitivity|less sensitive/.test(t)) return "sensitivity-down";
  return null;
}

export function isStopUtterance(text: string): boolean {
  const t = norm(text);
  if (!t) return false;
  if (STOP.has(t)) return true;
  return false;
}
