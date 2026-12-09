import { useRef, useState, type FormEvent } from "react";
import { GradientASCII } from "./components/GradientASCII";
import { Glass } from "./glass";

const ASCII = {
  colors: ["#1e3fd8", "#f6f8ff", "#a5d8ff", "#38bdf8"],
  shape: "horizon" as const,
  characters: " =+xX0S8#@",
  cellSize: 18,
  density: 0.8,
  glyphOpacity: 0.85,
  glow: 0.2,
  depthOfField: 0,
  flicker: 0.2,
  softness: 0.5,
  scale: 1,
  flow: 0.5,
  speed: 1,
  gradientOpacity: 0.9,
  grain: 0.08,
  variation: 0,
  mouseInteraction: true,
  scrambleRadius: 0.1,
  clickEffect: "wave" as const,
  intro: true,
  lightMode: false,
};

export function Setup({ token, onDone }: { token: string; onDone: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [pin, setPin] = useState("");
  const [note, setNote] = useState("PIN, then face, then voice. Photos and audio are not stored.");
  const he = document.documentElement.lang !== "en";

  async function savePin(event: FormEvent) {
    event.preventDefault();
    const res = await fetch("/api/local/biometric/pin", {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ pin }),
    });
    setNote(res.ok ? (he ? "הקוד נשמר על המחשב." : "PIN saved on this PC.") : (he ? "קוד של 4–8 ספרות." : "Use 4–8 digits."));
  }

  async function enrollFace() {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    if (video.current) video.current.srcObject = stream;
    await video.current?.play();
    const vision = await import("@mediapipe/tasks-vision");
    const files = await vision.FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm");
    const marker = await vision.FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task" },
      runningMode: "VIDEO",
      numFaces: 1,
    });
    const frames: { x: number; y: number; z: number }[][] = [];
    const started = performance.now();
    while (performance.now() - started < 4000 && video.current) {
      const result = marker.detectForVideo(video.current, performance.now());
      const face = result.faceLandmarks?.[0];
      if (face) frames.push(face.map((point) => ({ x: point.x, y: point.y, z: point.z })));
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    stream.getTracks().forEach((track) => track.stop());
    if (frames.length < 4) {
      setNote(he ? "צריך למצמץ ולהזיז את הראש. לא נשמרה תמונה." : "Blink and turn your head. No photo was saved.");
      return;
    }
    const res = await fetch("/api/local/biometric/face", { method: "POST", headers: auth(token), body: JSON.stringify({ frames }) });
    setNote(res.ok ? (he ? "תבנית הפנים נשמרה מוצפנת." : "Encrypted face template saved.") : (he ? "השמירה נכשלה." : "Could not save the face template."));
  }

  async function enrollVoice() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const chunks: number[] = [];
    source.connect(processor);
    processor.connect(ctx.destination);
    processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      for (let i = 0; i < input.length; i += Math.round(ctx.sampleRate / 16000)) chunks.push(Math.max(-1, Math.min(1, input[i] ?? 0)));
    };
    await new Promise((resolve) => setTimeout(resolve, 4000));
    processor.disconnect();
    stream.getTracks().forEach((track) => track.stop());
    await ctx.close();
    const pcm = new Int16Array(chunks.length);
    for (let i = 0; i < chunks.length; i++) pcm[i] = Math.round((chunks[i] ?? 0) * 32767);
    let binary = "";
    const bytes = new Uint8Array(pcm.buffer);
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const res = await fetch("/api/local/biometric/voice", {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ pcmBase64: btoa(binary) }),
    });
    setNote(res.ok ? (he ? "טביעת הקול נשמרה. ההקלטה נמחקה." : "Voiceprint saved. The recording was discarded.") : (he ? "הקול לא נשמר." : "Could not save the voiceprint."));
  }

  return (
    <section>
      <div className="setup-bg">
        <GradientASCII {...ASCII} style={{ width: "100%", height: "600px" }} />
      </div>
      <div className="center setup-card">
        <Glass width={380} height={220}>
          <h2>{he ? "הגדרה ראשונה" : "First setup"}</h2>
          <p>{note}</p>
        </Glass>
        <form onSubmit={savePin} className="stack">
          <input value={pin} onChange={(event) => setPin(event.target.value)} inputMode="numeric" placeholder={he ? "קוד 4–8 ספרות" : "4–8 digit PIN"} />
          <button className="primary" type="submit">{he ? "שמירת קוד" : "Save PIN"}</button>
        </form>
        <video ref={video} muted playsInline />
        <div className="row">
          <button className="ghost" type="button" onClick={() => void enrollFace()}>{he ? "פנים" : "Face"}</button>
          <button className="ghost" type="button" onClick={() => void enrollVoice()}>{he ? "קול" : "Voice"}</button>
          <button className="primary" type="button" onClick={onDone}>{he ? "סיום" : "Done"}</button>
        </div>
      </div>
    </section>
  );
}

function auth(token: string) {
  return { authorization: `Bearer ${token}`, "content-type": "application/json" };
}
