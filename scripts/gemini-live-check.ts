import { GeminiLiveSession } from "../src/brain/live.ts";

const key = process.env.GEMINI_API_KEY || "";
if (!key) {
  console.log(JSON.stringify({ audio: false, reason: "no key" }));
  process.exit(0);
}
let audio = false;
const session = new GeminiLiveSession({
  apiKey: key,
  model: "gemini-4-live",
  fallbackModel: "gemini-3.8-live",
  voice: "Charon",
  memory: "",
  appList: "",
  macroList: "",
  onEvent: (event) => {
    if (event.type === "audio" && event.data.length > 0) audio = true;
  },
});
try {
  await session.open();
  await new Promise((resolve) => setTimeout(resolve, 4000));
} catch (error) {
  console.log(JSON.stringify({ audio: false, reason: error instanceof Error ? error.message : "failed" }));
  process.exit(1);
} finally {
  session.close();
}
console.log(JSON.stringify({ audio }));
