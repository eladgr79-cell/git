import { spawn, type ChildProcess } from "node:child_process";

/**
 * Out-of-the-box wake word on Windows: System.Speech listens on the default microphone
 * for "hey git", "git", and "git stop". No extra model download. Untested without a Windows mic.
 */
export function startWindowsWake(onPhrase: (phrase: string, confidence: number) => void): { close: () => void } | null {
  if (process.platform !== "win32") return null;
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine
$engine.SetInputToDefaultAudioDevice()
$choices = New-Object System.Speech.Recognition.Choices
[void]$choices.Add('hey git')
[void]$choices.Add('git')
[void]$choices.Add('git stop')
$builder = New-Object System.Speech.Recognition.GrammarBuilder($choices)
$grammar = New-Object System.Speech.Recognition.Grammar($builder)
$engine.LoadGrammar($grammar)
Register-ObjectEvent -InputObject $engine -EventName SpeechRecognized -Action {
  $text = $EventArgs.Result.Text
  $conf = $EventArgs.Result.Confidence
  Write-Output ('{"text":"' + $text + '","confidence":' + $conf + '}')
} | Out-Null
$engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
while ($true) { Start-Sleep -Seconds 2 }
`;
  let child: ChildProcess;
  try {
    child = spawn("powershell.exe", ["-NoProfile", "-STA", "-Command", script], {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    return null;
  }
  let buffer = "";
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as { text?: string; confidence?: number };
        if (parsed.text) onPhrase(parsed.text, Number(parsed.confidence ?? 0.8));
      } catch {
        /* ignore non-json noise */
      }
    }
  });
  return { close: () => child.kill() };
}
