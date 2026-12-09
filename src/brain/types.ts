export interface FnCall {
  name: string;
  args: Record<string, unknown>;
  id?: string;
}

export interface HistoryTurn {
  role: "user" | "model";
  text: string;
}

export interface UnderstandRequest {
  text?: string;
  audioBase64?: string;
  mimeType?: string;
  history: HistoryTurn[];
  memory: string;
  appList: string;
  macroList: string;
  pending?: string;
}

export interface UnderstandResult {
  calls: FnCall[];
  transcript: string;
  rawText: string;
}

export interface VisionRequest {
  pngBase64: string;
  goal: string;
  feedback?: string;
  step: number;
  uiTree?: string;
}

export interface Brain {
  readonly id: string;
  hasKey(): boolean;
  understand(req: UnderstandRequest): Promise<UnderstandResult>;
  see(req: VisionRequest): Promise<UnderstandResult>;
  speak(text: string, lang: string): Promise<{ wav: Buffer } | null>;
  test(): Promise<{ ok: boolean; message: string }>;
}
