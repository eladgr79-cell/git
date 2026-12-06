export type VoiceProfile = { vector: number[]; updatedAt: number };

export function cosineSimilarity(a: number[], b: number[]) {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}

export async function captureVoiceProfile(seconds = 5): Promise<VoiceProfile> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.85;
  source.connect(analyser);
  const bins = new Uint8Array(analyser.frequencyBinCount);
  const samples = Array.from({ length: 64 }, () => 0);
  const started = performance.now();
  while (performance.now() - started < seconds * 1000) {
    analyser.getByteFrequencyData(bins);
    for (let i = 0; i < 64; i++) samples[i] += bins[i * 2];
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  stream.getTracks().forEach(track => track.stop());
  await context.close();
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  const vector = samples.map(value => (value - mean) / 255);
  return { vector, updatedAt: Date.now() };
}

export function saveVoiceProfile(profile: VoiceProfile) {
  localStorage.setItem('git.voice.profile', JSON.stringify(profile));
}

export function loadVoiceProfile(): VoiceProfile | null {
  try {
    const value = localStorage.getItem('git.voice.profile');
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}
