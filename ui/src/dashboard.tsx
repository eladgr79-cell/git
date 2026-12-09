import { useEffect, useRef, useState, type FormEvent } from "react";
import { Setup } from "./setup";
import { Glass } from "./glass";

export function Dashboard({ token }: { token: string }) {
  const [status, setStatus] = useState<Record<string, unknown> | null>(null);
  const [setup, setSetup] = useState(false);
  const [key, setKey] = useState("");
  const [note, setNote] = useState("");
  const [pin, setPin] = useState("");
  const [memory, setMemory] = useState<{ role: string; text: string; at: string }[]>([]);

  async function refresh() {
    const res = await fetch("/api/local/status", { headers: { authorization: `Bearer ${token}` } });
    const data = await res.json();
    setStatus(data);
    const bio = data.biometric as { pin?: boolean } | undefined;
    if (bio && !bio.pin) setSetup(true);
  }

  useEffect(() => { void refresh(); }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    const patch: Record<string, unknown> = { uiLanguage: document.documentElement.lang === "en" ? "en" : "he" };
    if (key.trim()) patch.geminiApiKey = key.trim();
    if (pin.trim()) patch.pin = pin.trim();
    const res = await fetch("/api/local/settings", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(patch) });
    const data = await res.json();
    setNote(data.ok ? "Saved." : data.error || "error");
    setKey("");
    void refresh();
  }

  async function loadMemory() {
    const res = await fetch("/api/local/memory", { headers: { authorization: `Bearer ${token}` } });
    const data = await res.json();
    setMemory(Array.isArray(data.hits) ? data.hits : []);
  }

  async function clearMemory() {
    const res = await fetch("/api/local/memory/clear", { method: "POST", headers: { authorization: `Bearer ${token}` } });
    if (res.ok) setMemory([]);
    else setNote("PIN");
  }

  async function toggleStart(checked: boolean) {
    await fetch("/api/local/settings", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ openAtLogin: checked, pin: pin || undefined }) });
    void refresh();
  }

  if (!status) return <main className="dash"><p className="center">GIT</p></main>;
  if (!status.onboarded) return <main className="dash"><Onboard token={token} onDone={() => void refresh()} /></main>;
  if (setup) return <main className="dash"><Setup token={token} onDone={() => { setSetup(false); void refresh(); }} /></main>;
  if (new URLSearchParams(location.search).get("diagnose") === "1") return <main className="dash"><Diagnose token={token} /></main>;

  const bio = (status.biometric ?? {}) as { pin?: boolean; face?: boolean; voice?: boolean };
  return (
    <main className="dash">
      <header className="top"><div className="mark">GIT</div><button className="ghost" type="button" onClick={() => setSetup(true)}>{bio.face ? "Bio" : "Setup"}</button></header>
      <section className="stage">
        <Glass width={360} height={220}>
          <p dir="rtl">גיט ישן במגש. אמרו «היי גיט» או «גיט».</p>
          <label dir="rtl">רגישות מילת התעוררות
            <input type="range" min={0} max={100} defaultValue={Number(status.wakeSensitivity ?? 55)} onChange={(event) => void fetch("/api/local/settings", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ wakeSensitivity: Number(event.target.value), pin: pin || undefined }) })} />
          </label>
          <p dir="auto">{String(status.keyHint ?? "")}</p>
        </Glass>
        <form className="stack" onSubmit={save}>
          <Glass width={360} height={bio.pin ? 210 : 150}>
            <label>Gemini API key <input value={key} onChange={(event) => setKey(event.target.value)} type="password" placeholder="AQ. or AIza" autoComplete="off" /></label>
            {bio.pin && <label>PIN <input value={pin} onChange={(event) => setPin(event.target.value)} inputMode="numeric" autoComplete="off" /></label>}
            <p>{String(status.keyHint ?? "")} {note}</p>
            <p>{bio.pin ? "PIN" : ""} {bio.face ? "Face" : ""} {bio.voice ? "Voice" : ""}</p>
          </Glass>
          <button className="primary" type="submit">Save</button>
          <label><input type="checkbox" checked={Boolean(status.openAtLogin)} onChange={(event) => void toggleStart(event.target.checked)} /> Start with Windows</label>
        </form>
        <section className="stack">
          <button className="ghost" type="button" onClick={() => void loadMemory()}>Memory</button>
          <button className="ghost" type="button" onClick={() => void clearMemory()}>Clear memory</button>
          {memory.map((hit) => <p key={hit.at + hit.text}>{hit.role}: {hit.text}</p>)}
        </section>
      </section>
    </main>
  );
}

function Onboard({ token, onDone }: { token: string; onDone: () => void }) {
  const [key, setKey] = useState("");
  const [note, setNote] = useState("הדביקו מפתח Gemini ואז אמרו היי גיט.");
  const [level, setLevel] = useState(0);
  const meter = useRef(0);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    void navigator.mediaDevices.getUserMedia({ audio: true }).then((next) => {
      stream = next;
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(next);
      const analyser = ctx.createAnalyser();
      source.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      timer = window.setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const value of data) {
          const x = (value - 128) / 128;
          sum += x * x;
        }
        setLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
      }, 120);
    }).catch(() => setNote("המיקרופון לא זמין."));
    return () => {
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      void meter;
    };
  }, []);

  async function validate() {
    const saved = await fetch("/api/local/settings", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ geminiApiKey: key }) });
    const body = await saved.json();
    if (!body.ok) { setNote("המפתח לא תקין."); return; }
    const tested = await fetch("/api/local/test", { method: "POST", headers: { authorization: `Bearer ${token}` } });
    const result = await tested.json();
    setNote(result.ok ? "המפתח עובד. תגיד היי גיט." : "אין חיבור ל-Gemini.");
  }

  async function finish() {
    await fetch("/api/local/settings", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ onboarded: true, openAtLogin: true }) });
    onDone();
  }

  return (
    <section className="stage" dir="rtl">
      <Glass width={420} height={360}>
        <h1>שלום, אני גיט</h1>
        <label>מפתח Gemini <input value={key} onChange={(event) => setKey(event.target.value)} type="password" placeholder="AQ. או AIza" autoComplete="off" /></label>
        <button className="primary" type="button" onClick={() => void validate()}>בדיקת מפתח</button>
        <p>מיקרופון {Math.round(level * 100)}</p>
        <p>תגיד היי גיט</p>
        <p>{note}</p>
        <button className="ghost" type="button" onClick={() => void finish()}>הפעלה עם Windows וסיום</button>
      </Glass>
    </section>
  );
}

function Diagnose({ token }: { token: string }) {
  const [checks, setChecks] = useState<{ id: string; ok: boolean; he: string }[]>([]);
  const [file, setFile] = useState("");
  useEffect(() => {
    void fetch("/api/local/diagnose", { headers: { authorization: `Bearer ${token}` } }).then((res) => res.json()).then((body) => setChecks(body.checks || []));
  }, [token]);
  return (
    <section className="stage" dir="rtl">
      <h1>אבחון</h1>
      {checks.map((check) => <p key={check.id}>{check.ok ? "עבר" : "נכשל"} — {check.he}</p>)}
      <button className="primary" type="button" onClick={() => void fetch("/api/local/diagnose/export", { method: "POST", headers: { authorization: `Bearer ${token}` } }).then((res) => res.json()).then((body) => setFile(String(body.file || "")))}>ייצוא לוג</button>
      {file && <p dir="ltr">{file}</p>}
    </section>
  );
}
