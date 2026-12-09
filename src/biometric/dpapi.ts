import { spawn } from "node:child_process";

/**
 * Windows DPAPI wrap. The plaintext never touches a file; PowerShell reads it on stdin.
 * Returns null off Windows or if DPAPI is unavailable.
 */
export function dpapiProtect(plain: Buffer): Promise<Buffer | null> {
  return dpapi("protect", plain);
}

export function dpapiUnprotect(blob: Buffer): Promise<Buffer | null> {
  return dpapi("unprotect", blob);
}

function dpapi(action: "protect" | "unprotect", bytes: Buffer): Promise<Buffer | null> {
  if (process.platform !== "win32") return Promise.resolve(null);
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$raw = [Console]::OpenStandardInput().ReadToEnd()
$in = [Convert]::FromBase64String($raw.Trim())
$out = if ('${action}' -eq 'protect') {
  [System.Security.Cryptography.ProtectedData]::Protect($in, $null, 'CurrentUser')
} else {
  [System.Security.Cryptography.ProtectedData]::Unprotect($in, $null, 'CurrentUser')
}
[Console]::Out.Write([Convert]::ToBase64String($out))
`;
  return new Promise((resolve) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-Command", script], {
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    const out: Buffer[] = [];
    const timer = setTimeout(() => { child.kill(); resolve(null); }, 8000);
    child.stdout.on("data", (chunk) => out.push(chunk as Buffer));
    child.on("error", () => { clearTimeout(timer); resolve(null); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) { resolve(null); return; }
      try { resolve(Buffer.from(Buffer.concat(out).toString("utf8").trim(), "base64")); }
      catch { resolve(null); }
    });
    child.stdin.end(bytes.toString("base64"));
  });
}
