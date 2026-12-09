import type { Lang, PcStatus } from "./types.js";

const DAYS_HE = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"] as const;
const DAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const MONTHS_HE = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"] as const;
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
}

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const bag: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) bag[part.type] = part.value;
  let hour = Number(bag.hour);
  if (hour === 24) hour = 0;
  const weekday = WEEKDAY[bag.weekday ?? "Sun"] ?? 0;
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour,
    minute: Number(bag.minute),
    weekday,
  };
}

export function formatDateTime(date: Date, lang: Lang, timeZone: string): string {
  const p = zonedParts(date, timeZone);
  const hh = String(p.hour).padStart(2, "0");
  const mm = String(p.minute).padStart(2, "0");
  if (lang === "he") {
    return `היום יום ${DAYS_HE[p.weekday]}, ${p.day} ב${MONTHS_HE[p.month - 1]}, ${p.year}. השעה ${hh}:${mm}.`;
  }
  return `It's ${DAYS_EN[p.weekday]}, ${MONTHS_EN[p.month - 1]} ${p.day}, ${p.year}, ${hh}:${mm}.`;
}

export function greeting(date: Date, name: string, lang: Lang, timeZone: string): string {
  const hour = zonedParts(date, timeZone).hour;
  const who = name.trim() || (lang === "he" ? "חבר" : "there");
  if (lang === "he") {
    const hello = hour < 5 || hour >= 22 ? "לילה טוב" : hour < 12 ? "בוקר טוב" : hour < 17 ? "צהריים טובים" : "ערב טוב";
    return `${hello} ${who}. אני גיט. מה נעשה?`;
  }
  const hello = hour < 5 || hour >= 22 ? "Good night" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return `${hello}, ${who}. I'm Git. What are we doing?`;
}

export function shouldGreet(lastAt: number, now: number): boolean {
  return now - lastAt > 6 * 60 * 60 * 1000;
}

export function formatStatus(s: PcStatus, lang: Lang): string {
  const disk = s.disks[0];
  if (lang === "he") {
    const bat =
      s.batteryPct == null
        ? ""
        : ` סוללה ${s.batteryPct} אחוז${s.charging ? ", בטעינה" : ""}.`;
    const diskText = disk ? ` בכונן ${disk.name} פנויים ${disk.freeGb} גיגה מתוך ${disk.totalGb}.` : "";
    return `המעבד ב־${s.cpu} אחוז, הזיכרון ב־${s.ramUsedPct} אחוז.${bat}${diskText}`;
  }
  const bat =
    s.batteryPct == null ? "" : ` Battery ${s.batteryPct}%${s.charging ? ", charging" : ""}.`;
  const diskText = disk ? ` Drive ${disk.name} has ${disk.freeGb} of ${disk.totalGb} GB free.` : "";
  return `CPU is at ${s.cpu}%, memory at ${s.ramUsedPct}%.${bat}${diskText}`;
}

export function weatherPhrase(code: number, lang: Lang): string {
  const he = lang === "he";
  if (code === 0) return he ? "בהיר" : "clear";
  if (code <= 3) return he ? "מעונן חלקית" : "partly cloudy";
  if (code === 45 || code === 48) return he ? "ערפילי" : "foggy";
  if (code >= 51 && code <= 67) return he ? "גשום" : "rainy";
  if (code >= 71 && code <= 77) return he ? "מושלג" : "snowy";
  if (code >= 80 && code <= 82) return he ? "ממטרים" : "showers";
  if (code >= 95) return he ? "סוער עם ברקים" : "stormy";
  return he ? "מעונן" : "cloudy";
}

export function formatWeather(
  w: { place: string; tempC: number; code: number; windKmh?: number },
  lang: Lang,
): string {
  const cond = weatherPhrase(w.code, lang);
  const temp = Math.round(w.tempC);
  if (lang === "he") return `${w.place}: ${temp} מעלות, ${cond}.`;
  return `It's ${temp}°C and ${cond} in ${w.place}.`;
}

export function formatTimer(seconds: number, label: string, lang: Lang): string {
  const mins = Math.round(seconds / 60);
  const body = label.trim();
  if (lang === "he") {
    const when = seconds < 90 ? `${seconds} שניות` : `${mins} דקות`;
    return body ? `שמתי טיימר ל־${when}: ${body}.` : `שמתי טיימר ל־${when}.`;
  }
  const when = seconds < 90 ? `${seconds} seconds` : `${mins} minutes`;
  return body ? `Timer set for ${when}: ${body}.` : `Timer set for ${when}.`;
}

export function systemTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}
