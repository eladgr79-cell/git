import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { LiquidGlassOrbHandle, LiquidGlassOrbState } from "./components/liquid-glass-orb";
import { ElasticSlider } from "./components/ElasticSlider";
import { FolderFloat } from "./components/FolderFloat";
import { GitOrb } from "./orb";
import { Glass } from "./glass";
import { Dashboard } from "./dashboard";
import "./app.css";

const meta = (name: string) => document.querySelector(`meta[name="${name}"]`)?.getAttribute("content") ?? "";
const rawSurface = meta("git-surface");
const surface = rawSurface === "overlay" ? "overlay" : "dash";
const token = meta("git-token").includes("GIT_TOKEN") ? "" : meta("git-token");
const preview = new URLSearchParams(location.search).get("preview") === "overlay";

function Overlay() {
  const ref = useRef<LiquidGlassOrbHandle>(null);
  const previewKey = new URLSearchParams(location.search).get("preview") === "key";
  const [state, setState] = useState<LiquidGlassOrbState>(new URLSearchParams(location.search).get("state") === "speaking" ? "speaking" : "listening");
  const [caption, setCaption] = useState(preview ? "פותח את התיקייה" : previewKey ? "כדי שאוכל לעבוד, צריך מפתח Gemini." : "");
  const [control, setControl] = useState<{ kind: string; value: number } | null>(preview ? { kind: "volume", value: 42 } : null);
  const [files, setFiles] = useState<string[] | null>(preview ? ["notes.txt", "taxes.pdf"] : null);
  const [visible, setVisible] = useState(true);
  const [panel, setPanel] = useState<"key" | "settings" | "diagnose" | null>(previewKey ? "key" : null);
  const [keyDraft, setKeyDraft] = useState("");
  const [checks, setChecks] = useState<{ id: string; ok: boolean; he: string }[]>([]);
  const [sensitivity, setSensitivity] = useState(55);
  useEffect(() => {
    window.gitSetState = (next: string) => {
      const allowed = ["idle", "listening", "thinking", "searching", "speaking", "error"] as const;
      if (next === "off") { setVisible(false); return; }
      setVisible(true);
      if ((allowed as readonly string[]).includes(next)) setState(next as LiquidGlassOrbState);
      if (next === "controlling") setState("speaking");
    };
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    if (!token) return;
    const socket = new WebSocket(`${proto}//${location.host}/ws`);
    socket.onopen = () => socket.send(JSON.stringify({ type: "auth", token }));
    socket.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "level") ref.current?.setAudioLevel(msg.value);
      if (msg.type === "state" && msg.state) window.gitSetState?.(msg.state);
      if (msg.type === "wake") { setVisible(true); setState("listening"); }
      if (msg.type === "transcript" && msg.text) setCaption(msg.text);
      if (msg.type === "reply" && msg.text) setCaption(msg.text);
      if (msg.type === "control") setControl(msg);
      if (msg.type === "files") setFiles(msg.names || []);
      if (msg.type === "panel") setPanel(msg.panel === "off" ? null : msg.panel);
    };
    return () => socket.close();
  }, []);
  useEffect(() => {
    window.gitPanel = (next) => setPanel(next === "off" ? null : next);
    const move = (event: MouseEvent) => {
      const hit = (event.target as HTMLElement | null)?.closest(".overlay-orb, .overlay-pop, .key-pill, .settings-pill");
      window.gitHost?.setInteractive(Boolean(hit));
    };
    window.addEventListener("mousemove", move);
    return () => window.removeEventListener("mousemove", move);
  }, []);
  useEffect(() => {
    if (panel !== "diagnose" || !token) return;
    void fetch("/api/local/diagnose", { headers: { authorization: `Bearer ${token}` } }).then((res) => res.json()).then((body) => setChecks(body.checks || []));
  }, [panel]);
  async function saveKey() {
    const saved = await fetch("/api/local/settings", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ geminiApiKey: keyDraft, onboarded: true }) });
    const body = await saved.json();
    if (!body.ok) { setCaption("המפתח לא תקין."); return; }
    const tested = await fetch("/api/local/test", { method: "POST", headers: { authorization: `Bearer ${token}` } });
    const result = await tested.json();
    if (!result.ok) { setCaption("אין חיבור, או שהמפתח נדחה."); return; }
    setCaption("מעולה, אני מוכן");
    setPanel(null);
    setKeyDraft("");
  }
  useEffect(() => {
    if (!control || preview) return;
    const timer = window.setTimeout(() => setControl(null), 4500);
    return () => window.clearTimeout(timer);
  }, [control]);
  return (
    <div className={`overlay ${visible ? "on" : "off"} ${preview || previewKey ? "preview" : ""}`}>
      {panel === "key" && (
        <div className="key-pill">
          <Glass width={360} height={120}>
            <label dir="rtl">מפתח Gemini <input value={keyDraft} onChange={(event) => setKeyDraft(event.target.value)} type="password" placeholder="AQ. או AIza" autoComplete="off" /></label>
            <button className="primary" type="button" onClick={() => void saveKey()}>שמירה</button>
          </Glass>
        </div>
      )}
      {panel === "settings" && (
        <div className="settings-pill">
          <Glass width={360} height={110}>
            <label dir="rtl">רגישות {sensitivity}
              <input type="range" min={0} max={100} value={sensitivity} onChange={(event) => {
                const value = Number(event.target.value);
                setSensitivity(value);
                void fetch("/api/local/settings", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ wakeSensitivity: value }) });
              }} />
            </label>
          </Glass>
        </div>
      )}
      {panel === "diagnose" && (
        <div className="settings-pill" dir="rtl">
          <Glass width={360} height={160}>
            {checks.map((check) => <p key={check.id}>{check.ok ? "עבר" : "נכשל"} — {check.he}</p>)}
          </Glass>
        </div>
      )}
      {caption && <p className="overlay-caption" dir="auto">{caption}</p>}
      {control && (
        <div className="overlay-pop">
          <Glass width={300} height={110}>
            <ElasticSlider defaultValue={control.value} maxStretch={50} bounce={0.5} growOnHover wheel={false} orientation="horizontal" iconPlacement="outside" valuePosition="top" thickness={6} activeThickness={12} radius={40} restOpacity={0.7} fillFrom={0} isStepped={false} stepSize={10} ticks={false} thumb={false} jumpToClick ariaLabel={control.kind} />
          </Glass>
        </div>
      )}
      {files && files.length > 0 && (
        <FolderFloat items={files} label="Files" trigger="hover" closeOnSelect physics drift={0.5} folderColor="#3f3f46" frontColor="#52525b" paperColor="#f5f5f5" itemColor="#f5f5f5" itemTextColor="#18181b" labelColor="#f5f5f5" width={200} height={148} radius={14} spread={180} lift={26} tilt={8} flapAngle={34} restAngle={16} openDuration={520} stagger={45} bounce={0.3} defaultOpen />
      )}
      <div className="overlay-orb">
        <GitOrb ref={ref} state={state} size={220} animateEntrance={!preview && !previewKey} />
      </div>
    </div>
  );
}

declare global {
  interface Window {
    gitSetState?: (state: string) => void;
    gitPanel?: (panel: "key" | "settings" | "diagnose" | "off") => void;
    gitHost?: { setInteractive: (on: boolean) => void };
  }
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      {surface === "overlay" ? <Overlay /> : <Dashboard token={token} />}
    </StrictMode>,
  );
}

export { Setup };
