import assert from "node:assert/strict";
import test from "node:test";
import { SHELL_EVENTS, visibleWindows } from "../src/window-policy.js";

test("startup and first run never show a window other than the orb overlay", () => {
  for (const event of SHELL_EVENTS) {
    const shown = visibleWindows(event);
    assert.ok(shown.every((name) => name === "overlay"));
    assert.equal(shown.includes("overlay") || event === "boot", true);
  }
  assert.deepEqual(visibleWindows("boot"), []);
  assert.deepEqual(visibleWindows("boot-needs-key"), ["overlay"]);
  assert.deepEqual(visibleWindows("second-instance"), ["overlay"]);
  assert.deepEqual(visibleWindows("tray-click"), ["overlay"]);
  assert.deepEqual(visibleWindows("tray-settings"), ["overlay"]);
});
