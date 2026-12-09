/** Local face geometry and voiceprint. No images or audio are retained. */

export interface Point {
  x: number;
  y: number;
  z?: number;
}

const EYE_LEFT = [33, 160, 158, 133, 153, 144];
const EYE_RIGHT = [362, 385, 387, 263, 373, 380];

export function faceTemplate(points: Point[]): number[] | null {
  if (points.length < 64) return null;
  const used = points.length >= 468 ? [1, 33, 263, 61, 291, 13, 14, 78, 308, 10, 152, 234, 454] : points.map((_, i) => i).filter((i) => i % Math.ceil(points.length / 12) === 0).slice(0, 12);
  const picked = used.map((index) => points[index]).filter((point): point is Point => Boolean(point));
  if (picked.length < 4) return null;
  const cx = picked.reduce((sum, point) => sum + point.x, 0) / picked.length;
  const cy = picked.reduce((sum, point) => sum + point.y, 0) / picked.length;
  const left = points[33] ?? picked[0];
  const right = points[263] ?? picked[1];
  const scale = Math.hypot((left?.x ?? 0) - (right?.x ?? 0), (left?.y ?? 0) - (right?.y ?? 0)) || 1;
  const vector: number[] = [];
  for (const point of picked) {
    vector.push((point.x - cx) / scale, (point.y - cy) / scale, (point.z ?? 0) / scale);
  }
  return normalize(vector);
}

export function eyeAspect(points: Point[], indices: number[]): number {
  const p = indices.map((index) => points[index]);
  if (p.some((point) => !point)) return 0.3;
  const [a, b, c, d, e, f] = p as Point[];
  const vertical = Math.hypot(b.x - f.x, b.y - f.y) + Math.hypot(c.x - e.x, c.y - e.y);
  const horizontal = 2 * Math.hypot(a.x - d.x, a.y - d.y);
  return horizontal === 0 ? 0.3 : vertical / horizontal;
}

export function assessLiveness(frames: Point[][]): { blink: boolean; turn: boolean; ok: boolean } {
  if (frames.length < 4 || frames.some((frame) => frame.length < 468)) return { blink: false, turn: false, ok: false };
  const ears = frames.map((frame) => (eyeAspect(frame, EYE_LEFT) + eyeAspect(frame, EYE_RIGHT)) / 2);
  const open = Math.max(...ears);
  const closed = Math.min(...ears);
  const blink = open > 0.22 && closed < open * 0.62;
  const yaw = frames.map((frame) => {
    const left = frame[33];
    const right = frame[263];
    const nose = frame[1];
    if (!left || !right || !nose) return 0;
    const mid = (left.x + right.x) / 2;
    const width = Math.abs(right.x - left.x) || 1;
    return (nose.x - mid) / width;
  });
  const turn = Math.max(...yaw) - Math.min(...yaw) > 0.08;
  return { blink, turn, ok: blink && turn };
}

export function voiceprint(pcm: Int16Array, sampleRate = 16000): number[] {
  const size = 256;
  const hop = Math.max(1, Math.round(sampleRate * 0.01));
  const bands = new Array(20).fill(0);
  let frames = 0;
  const windowed = new Float32Array(size);
  for (let start = 0; start + size < pcm.length; start += hop) {
    for (let i = 0; i < size; i++) {
      const sample = (pcm[start + i] ?? 0) / 32768;
      const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
      windowed[i] = sample * hann;
    }
    const mag = fftMagnitude(windowed);
    for (let band = 0; band < bands.length; band++) {
      const from = 1 + Math.floor((band * mag.length) / bands.length);
      const to = 1 + Math.floor(((band + 1) * mag.length) / bands.length);
      let energy = 0;
      for (let k = from; k < to; k++) energy += (mag[k] ?? 0) ** 2;
      bands[band] += Math.log(1 + energy);
    }
    frames += 1;
    if (frames > 400) break;
  }
  if (!frames) return normalize(bands);
  return normalize(bands.map((value) => value / frames));
}

export function cosine(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
    aa += (a[i] ?? 0) ** 2;
    bb += (b[i] ?? 0) ** 2;
  }
  if (!aa || !bb) return 0;
  return dot / Math.sqrt(aa * bb);
}

export function normalize(values: number[]): number[] {
  let sum = 0;
  for (const value of values) sum += value * value;
  const scale = Math.sqrt(sum) || 1;
  return values.map((value) => value / scale);
}

function fftMagnitude(frame: Float32Array): Float32Array {
  const n = frame.length;
  const real = Float32Array.from(frame);
  const imag = new Float32Array(n);
  for (let len = 2; len <= n; len *= 2) {
    const half = len / 2;
    const angle = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let j = 0; j < half; j++) {
        const cos = Math.cos(angle * j);
        const sin = Math.sin(angle * j);
        const even = i + j;
        const odd = even + half;
        const tr = cos * real[odd] - sin * imag[odd];
        const ti = sin * real[odd] + cos * imag[odd];
        real[odd] = real[even] - tr;
        imag[odd] = imag[even] - ti;
        real[even] += tr;
        imag[even] += ti;
      }
    }
  }
  const mag = new Float32Array(n / 2);
  for (let i = 0; i < mag.length; i++) mag[i] = Math.hypot(real[i] ?? 0, imag[i] ?? 0);
  return mag;
}
