export interface ToolDecl {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

const reply = {
  type: "string",
  description: "Short spoken reply in the user's language. One or two sentences. For destructive tools this must be a question, not a claim that it already happened.",
};

export const TOOLS: ToolDecl[] = [
  {
    name: "open_app",
    description: "Open an installed app by id or spoken name (Hebrew or English).",
    parameters: { type: "object", properties: { app: { type: "string" }, reply }, required: ["app", "reply"] },
  },
  {
    name: "close_app",
    description: "Close an app. Never closes Explorer.",
    parameters: { type: "object", properties: { app: { type: "string" }, reply }, required: ["app", "reply"] },
  },
  {
    name: "open_website",
    description: "Open an http or https URL in the browser.",
    parameters: { type: "object", properties: { url: { type: "string" }, reply }, required: ["url", "reply"] },
  },
  {
    name: "web_search",
    description: "Answer a web search and optionally open the browser results.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" }, openBrowser: { type: "boolean" }, reply },
      required: ["query", "reply"],
    },
  },
  {
    name: "youtube",
    description: "Open a YouTube search. play=true still opens the search results for the user to start.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" }, play: { type: "boolean" }, reply },
      required: ["query", "reply"],
    },
  },
  {
    name: "media",
    description: "Media keys, or Spotify search when action is play and query is set.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["play_pause", "next", "previous", "play"] },
        query: { type: "string" },
        reply,
      },
      required: ["action", "reply"],
    },
  },
  {
    name: "volume",
    description: "Change the system volume. level is 0-100 when action is set.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["up", "down", "mute", "unmute", "set"] },
        level: { type: "integer" },
        reply,
      },
      required: ["action", "reply"],
    },
  },
  {
    name: "window",
    description: "Window controls.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["minimize", "maximize", "restore", "switch", "show_desktop", "snap_left", "snap_right"] },
        reply,
      },
      required: ["action", "reply"],
    },
  },
  {
    name: "lock_pc",
    description: "Lock the Windows session.",
    parameters: { type: "object", properties: { reply }, required: ["reply"] },
  },
  {
    name: "screenshot",
    description: "Save a screenshot. describe=true asks Git to describe the screen.",
    parameters: { type: "object", properties: { describe: { type: "boolean" }, reply }, required: ["reply"] },
  },
  {
    name: "pc_status",
    description: "Read CPU, memory, battery, and disk. The system will speak the real numbers.",
    parameters: { type: "object", properties: { reply }, required: ["reply"] },
  },
  {
    name: "datetime",
    description: "Local time and date. The system speaks the real clock.",
    parameters: { type: "object", properties: { reply }, required: ["reply"] },
  },
  {
    name: "timer",
    description: "Start a timer. seconds is the duration.",
    parameters: {
      type: "object",
      properties: { seconds: { type: "integer" }, label: { type: "string" }, reply },
      required: ["seconds", "reply"],
    },
  },
  {
    name: "reminder",
    description: "Same as timer, with a spoken message when it fires.",
    parameters: {
      type: "object",
      properties: { seconds: { type: "integer" }, text: { type: "string" }, reply },
      required: ["seconds", "reply"],
    },
  },
  {
    name: "weather",
    description: "Current weather. Leave place empty to use the saved city. The system speaks live data.",
    parameters: { type: "object", properties: { place: { type: "string" }, reply }, required: ["reply"] },
  },
  {
    name: "remember",
    description: "Store a short personal fact on this PC.",
    parameters: { type: "object", properties: { fact: { type: "string" }, reply }, required: ["fact", "reply"] },
  },
  {
    name: "recall",
    description: "Read stored personal facts.",
    parameters: { type: "object", properties: { topic: { type: "string" }, reply }, required: ["reply"] },
  },
  {
    name: "run_macro",
    description: "Run a user-defined macro by name or phrase.",
    parameters: { type: "object", properties: { name: { type: "string" }, reply }, required: ["name", "reply"] },
  },
  {
    name: "file",
    description: "List, open, copy, move, or create files inside the user folders. delete needs confirmation and cannot touch system folders.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "open", "copy", "move", "mkdir", "delete"] },
        path: { type: "string" },
        dest: { type: "string" },
        reply,
      },
      required: ["action", "path", "reply"],
    },
  },
  {
    name: "type_text",
    description: "Type Unicode text into the focused window, including Hebrew.",
    parameters: { type: "object", properties: { text: { type: "string" }, reply }, required: ["text", "reply"] },
  },
  {
    name: "hotkey",
    description: "Press a short allowlisted shortcut. Enter and Shift+Delete need confirmation. Win+R is blocked.",
    parameters: {
      type: "object",
      properties: { keys: { type: "array", items: { type: "string" } }, reply },
      required: ["keys", "reply"],
    },
  },
  {
    name: "click_element",
    description: "Click a control by its visible name from UI Automation, including Hebrew names. Prefer this over pixel clicks when the name is known.",
    parameters: { type: "object", properties: { name: { type: "string" }, reply }, required: ["name", "reply"] },
  },
  {
    name: "mouse",
    description: "Move or click. x and y are 0-1000 across the virtual screen.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["move", "click", "double", "right", "scroll"] },
        x: { type: "integer" },
        y: { type: "integer" },
        amount: { type: "integer" },
        reply,
      },
      required: ["action", "reply"],
    },
  },
  {
    name: "computer_use",
    description: "Look at the screen and operate the current app with mouse and keyboard. One goal. Destructive goals need confirmation.",
    parameters: { type: "object", properties: { goal: { type: "string" }, reply }, required: ["goal", "reply"] },
  },
  {
    name: "send_message",
    description: "Send a message. Always requires spoken confirmation before anything is sent.",
    parameters: {
      type: "object",
      properties: { to: { type: "string" }, body: { type: "string" }, reply },
      required: ["body", "reply"],
    },
  },
  {
    name: "power",
    description: "Sleep, shut down, restart, or cancel a pending shutdown. Sleep, shutdown, and restart require confirmation.",
    parameters: {
      type: "object",
      properties: { action: { type: "string", enum: ["sleep", "shutdown", "restart", "cancel"] }, reply },
      required: ["action", "reply"],
    },
  },
  {
    name: "stop",
    description: "Stop immediately. Use when the user says stop, Git stop, תפסיק, or עצור.",
    parameters: { type: "object", properties: { reply }, required: ["reply"] },
  },
  {
    name: "confirm",
    description: "The user clearly agreed to the pending confirmation, in a short yes.",
    parameters: { type: "object", properties: { reply }, required: ["reply"] },
  },
  {
    name: "cancel",
    description: "The user declined the pending confirmation.",
    parameters: { type: "object", properties: { reply }, required: ["reply"] },
  },
  {
    name: "clipboard",
    description: "Read or write the Windows clipboard. Reading needs confirmation.",
    parameters: { type: "object", properties: { action: { type: "string", enum: ["read", "write"] }, text: { type: "string" }, reply }, required: ["action", "reply"] },
  },
  {
    name: "file_search",
    description: "Search file names inside the user's folders.",
    parameters: { type: "object", properties: { query: { type: "string" }, reply }, required: ["query", "reply"] },
  },
  {
    name: "translate",
    description: "Translate text. Put the translation in reply.",
    parameters: { type: "object", properties: { text: { type: "string" }, to: { type: "string" }, reply }, required: ["text", "to", "reply"] },
  },
  {
    name: "brightness",
    description: "Set screen brightness 0-100.",
    parameters: { type: "object", properties: { level: { type: "integer" }, reply }, required: ["level", "reply"] },
  },
  {
    name: "smart_home",
    description: "Trigger a user-configured local smart-home webhook by device name.",
    parameters: { type: "object", properties: { device: { type: "string" }, on: { type: "boolean" }, reply }, required: ["device", "reply"] },
  },
  {
    name: "summarize_screen",
    description: "Describe what is on the screen.",
    parameters: { type: "object", properties: { reply }, required: ["reply"] },
  },
  {
    name: "dictate",
    description: "Type the user's dictated text into the focused window.",
    parameters: { type: "object", properties: { text: { type: "string" }, reply }, required: ["text", "reply"] },
  },
  {
    name: "chat",
    description: "Answer normally when no PC action is needed.",
    parameters: { type: "object", properties: { reply }, required: ["reply"] },
  },
];

export const UI_TOOL: ToolDecl = {
  name: "computer_action",
  description: "Exactly one UI step. Coordinates are integers from 0 to 1000 on the screenshot.",
  parameters: {
    type: "object",
    properties: {
      op: { type: "string", enum: ["move", "click", "double_click", "right_click", "scroll", "drag", "type", "key", "click_name", "wait", "done"] },
      x: { type: "integer" },
      y: { type: "integer" },
      x2: { type: "integer" },
      y2: { type: "integer" },
      amount: { type: "integer" },
      text: { type: "string" },
      keys: { type: "array", items: { type: "string" } },
      name: { type: "string" },
      note: { type: "string", description: "Short status in the user's language." },
    },
    required: ["op", "note"],
  },
};

export function systemPrompt(ctx: { memory: string; appList: string; macroList: string; pending?: string }): string {
  return [
    "אתה גיט, עוזר קול גברי ורגוע למחשב הווינדוס של אלעד. דבר עברית כברירת מחדל.",
    "אם המשתמש דיבר שפה אחרת, ענה באותה שפה. עברית ואנגלית חייבות להיות מצוינות.",
    "הקול שלך הוא קול גבר טבעי. משפט אחד או שניים, בלי הקדמות.",
    "קרא לכלי אחד בדיוק. אל תמציא פקודות מעטפת, cmd, PowerShell או נתיבים מחוץ לכלים.",
    "כיבוי, הפעלה מחדש, שינה, מחיקה, שליחת הודעה או רכישה: קרא לכלי בכל זאת. המחשב יבקש אישור. אל תגיד שהפעולה כבר קרתה.",
    "אם מחכה אישור והמשתמש מסכים במשפט קצר, קרא ל-confirm. אם הוא מסרב, קרא ל-cancel.",
    "אם כל הבקשה היא תפסיק, גיט עצור, stop, או Git stop, קרא ל-stop.",
    "אם כל הבקשה היא תודה או לך לישון, אל תפעיל את המחשב. אמור משפט קצר של פרידה.",
    ctx.pending ? `Pending confirmation: ${ctx.pending}` : "Pending confirmation: none",
    "Apps:",
    ctx.appList || "(builtins)",
    "Macros:",
    ctx.macroList || "(none)",
    "Memory:",
    ctx.memory || "(none)",
  ].join("\n");
}
