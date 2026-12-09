/** Which windows Git is allowed to show. A full app window is never one of them. */
export type ShellEvent = "boot" | "boot-needs-key" | "second-instance" | "tray-click" | "tray-settings" | "tray-diagnose";

export type VisibleWindow = "overlay";

export function visibleWindows(event: ShellEvent): readonly VisibleWindow[] {
  if (event === "boot") return [];
  return ["overlay"];
}

export const SHELL_EVENTS: readonly ShellEvent[] = [
  "boot",
  "boot-needs-key",
  "second-instance",
  "tray-click",
  "tray-settings",
  "tray-diagnose",
];
