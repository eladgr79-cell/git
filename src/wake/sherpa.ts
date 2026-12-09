import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

export interface WakeBackend {
  feed(pcm: Int16Array): string | null;
  flush(): string | null;
  raw(): string;
  setSensitivity(value: number): void;
  close(): void;
}

interface SherpaModule {
  createKws: (config: unknown) => {
    createStream: () => {
      acceptWaveform: (sampleRate: number, samples: Float32Array) => void;
      inputFinished: () => void;
      free: () => void;
    };
    isReady: (stream: unknown) => boolean;
    decode: (stream: unknown) => void;
    getResult: (stream: unknown) => { keyword?: string };
    reset: (stream: unknown) => void;
    free: () => void;
  };
}

/**
 * Bundled sherpa-onnx keyword spotter (Apache-2.0), wasm build so the same
 * files run inside the Windows installer. Keywords are the English sounds of
 * גיט and היי גיט. Windows System.Speech is the fallback when this fails.
 */
export async function tryCreateSherpa(
  modelDir: string,
  sensitivity: number,
  thresholdOverride?: number,
  keywordsOverride?: string,
): Promise<WakeBackend | null> {
  const encoder = first(modelDir, /^encoder.*int8\.onnx$/);
  const decoder = first(modelDir, /^decoder.*int8\.onnx$/);
  const joiner = first(modelDir, /^joiner.*int8\.onnx$/);
  const tokens = path.join(modelDir, "tokens.txt");
  const keywordsFile = path.join(modelDir, "keywords.txt");
  if (!encoder || !decoder || !joiner || !fs.existsSync(tokens) || !fs.existsSync(keywordsFile)) return null;
  const sherpa = loadSherpa();
  if (!sherpa) return null;
  try {
    let threshold = thresholdOverride ?? sherpaThreshold(sensitivity);
    const keywords = keywordsOverride ?? fs.readFileSync(keywordsFile, "utf8");
    let lastRaw = "";
    const make = () => sherpa.createKws({
      featConfig: { samplingRate: 16000, featureDim: 80 },
      modelConfig: {
        transducer: { encoder, decoder, joiner },
        tokens,
        provider: "cpu",
        numThreads: 1,
        debug: 0,
        modelingUnit: "bpe",
      },
      maxActivePaths: 4,
      numTrailingBlanks: 1,
      keywordsScore: 1.2,
      keywordsThreshold: threshold,
      keywords,
    });
    let spotter = make();
    let stream = spotter.createStream();
    return {
      feed(pcm: Int16Array): string | null {
        const samples = new Float32Array(pcm.length);
        for (let i = 0; i < pcm.length; i++) samples[i] = (pcm[i] ?? 0) / 32768;
        stream.acceptWaveform(16000, samples);
        while (spotter.isReady(stream)) spotter.decode(stream);
        const result = spotter.getResult(stream);
        lastRaw = JSON.stringify(result);
        const keyword = String(result?.keyword ?? "").trim();
        if (!keyword) return null;
        spotter.reset(stream);
        return keyword;
      },
      flush() {
        stream.inputFinished();
        while (spotter.isReady(stream)) spotter.decode(stream);
        const result = spotter.getResult(stream);
        lastRaw = JSON.stringify(result);
        const keyword = String(result?.keyword ?? "").trim();
        if (keyword) spotter.reset(stream);
        return keyword || null;
      },
      raw() {
        return lastRaw;
      },
      setSensitivity(value: number) {
        threshold = sherpaThreshold(value);
        stream.free();
        spotter.free();
        spotter = make();
        stream = spotter.createStream();
      },
      close() {
        stream.free();
        spotter.free();
      },
    };
  } catch (error) {
    console.error(error instanceof Error ? error.message : "wake model failed");
    return null;
  }
}

export function sherpaThreshold(sensitivity: number): number {
  const s = Math.max(0, Math.min(100, sensitivity));
  return 0.55 - (s / 100) * 0.4;
}

function loadSherpa(): SherpaModule | null {
  const roots = [process.cwd(), path.join(process.resourcesPath ?? "", "app.asar"), path.dirname(process.execPath)];
  for (const root of roots) {
    try {
      const loaded = createRequire(path.join(root, "package.json"))("sherpa-onnx") as SherpaModule;
      if (typeof loaded.createKws === "function") return loaded;
    } catch {
      /* try the next location */
    }
  }
  return null;
}

function first(dir: string, pattern: RegExp): string | null {
  if (!fs.existsSync(dir)) return null;
  const hit = fs.readdirSync(dir).find((name) => pattern.test(name));
  return hit ? path.join(dir, hit) : null;
}
