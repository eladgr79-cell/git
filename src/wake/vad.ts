export function rmsOf(pcm: Int16Array): number {
  if (pcm.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) {
    const x = (pcm[i] ?? 0) / 32768;
    sum += x * x;
  }
  return Math.sqrt(sum / pcm.length);
}

/** Collect speech after the wake word until a short silence. */
export class UtteranceBuffer {
  private chunks: Int16Array[] = [];
  private speech = false;
  private silenceMs = 0;
  private speechMs = 0;

  constructor(private sensitivity: number) {}

  setSensitivity(value: number): void {
    this.sensitivity = Math.max(0, Math.min(100, value));
  }

  push(pcm: Int16Array): { ended: boolean; audio?: Int16Array } {
    const ms = (pcm.length / 16000) * 1000;
    const threshold = 0.08 - (this.sensitivity / 100) * 0.07;
    const voiced = rmsOf(pcm) >= threshold;
    this.chunks.push(pcm);
    if (voiced) {
      this.speech = true;
      this.speechMs += ms;
      this.silenceMs = 0;
    } else if (this.speech) {
      this.silenceMs += ms;
    }
    const samples = this.chunks.reduce((n, chunk) => n + chunk.length, 0);
    const finish = (this.speech && this.silenceMs >= 700 && this.speechMs >= 280) || samples > 16000 * 15;
    if (finish && this.speech) {
      const audio = concat(this.chunks);
      this.reset();
      return { ended: true, audio };
    }
    if (!this.speech && samples > 16000 * 0.6) this.chunks.shift();
    return { ended: false };
  }

  reset(): void {
    this.chunks = [];
    this.speech = false;
    this.silenceMs = 0;
    this.speechMs = 0;
  }
}

function concat(chunks: Int16Array[]): Int16Array {
  const total = chunks.reduce((n, chunk) => n + chunk.length, 0);
  const out = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
