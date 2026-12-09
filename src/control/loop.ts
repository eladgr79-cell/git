import type { Brain } from "../brain/types.js";
import type { IndicatorMode } from "../types.js";
import type { Platform } from "../platform/types.js";
import { hotkeyNeedsConfirm, mapNorm, parseUiAction } from "../safety.js";

export interface LoopResult {
  ok: boolean;
  speech: string;
  steps: number;
  stopped?: boolean;
  needsEnter?: boolean;
}

export async function runComputerUse(opts: {
  goal: string;
  allowSubmit: boolean;
  brain: Brain;
  platform: Platform;
  setIndicator: (mode: IndicatorMode) => void;
  isCancelled: () => boolean;
  maxSteps?: number;
}): Promise<LoopResult> {
  const maxSteps = opts.maxSteps ?? 8;
  opts.setIndicator("controlling");
  let feedback = "";
  let speech = "";
  try {
    for (let step = 1; step <= maxSteps; step++) {
      if (opts.isCancelled()) return { ok: false, speech, steps: step - 1, stopped: true };
      const shot = await opts.platform.screenshot();
      const uiTree = await opts.platform.uiTree();
      const seen = await opts.brain.see({
        pngBase64: shot.png.toString("base64"),
        goal: opts.goal,
        feedback,
        step,
        uiTree,
      });
      const call = seen.calls.find((item) => item.name === "computer_action") ?? seen.calls[0];
      if (!call) return { ok: false, speech: speech || "I could not decide the next step.", steps: step };
      const parsed = parseUiAction(call.args);
      if (!parsed.ok) {
        feedback = parsed.error;
        continue;
      }
      const action = parsed.action;
      if (action.note) speech = action.note;
      if (action.op === "done") return { ok: true, speech: speech || "Done.", steps: step };
      if (action.op === "wait") continue;
      if (action.op === "key" && action.keys && hotkeyNeedsConfirm(action.keys) && !opts.allowSubmit) {
        return { ok: false, speech, steps: step, needsEnter: true };
      }
      if (opts.isCancelled()) return { ok: false, speech, steps: step, stopped: true };
      if (action.op === "type" && action.text) {
        await opts.platform.typeText(action.text);
        feedback = "typed";
        continue;
      }
      if (action.op === "key" && action.keys) {
        await opts.platform.hotkey(action.keys);
        feedback = `keys ${action.keys.join("+")}`;
        continue;
      }
      if (action.op === "click_name" && action.name) {
        await opts.platform.uiClick(action.name);
        feedback = `clicked ${action.name}`;
        continue;
      }
      if (action.op === "drag") {
        const from = mapNorm(action.x ?? 0, action.y ?? 0, shot.bounds);
        const to = mapNorm(action.x2 ?? action.x ?? 0, action.y2 ?? action.y ?? 0, shot.bounds);
        await opts.platform.pointer({ op: "drag", x: from.x, y: from.y, x2: to.x, y2: to.y });
        feedback = `drag ${from.x},${from.y} ${to.x},${to.y}`;
        continue;
      }
      if (action.op === "scroll") {
        await opts.platform.pointer({ op: "scroll", x: 0, y: 0, amount: action.amount ?? -3 });
        feedback = "scrolled";
        continue;
      }
      const point = mapNorm(action.x ?? 0, action.y ?? 0, shot.bounds);
      const op = action.op === "double_click" ? "double" : action.op === "right_click" ? "right" : action.op === "move" ? "move" : "click";
      await opts.platform.pointer({ op, x: point.x, y: point.y });
      feedback = `${op} ${point.x},${point.y}`;
    }
    return { ok: false, speech: speech || "I stopped after several steps.", steps: maxSteps };
  } finally {
    opts.setIndicator("off");
  }
}
