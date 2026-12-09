import type { IncomingMessage, ServerResponse } from "node:http";

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": data.length,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(data);
}

export function sendText(res: ServerResponse, status: number, body: string, type: string): void {
  const data = Buffer.from(body);
  res.writeHead(status, {
    "content-type": type,
    "content-length": data.length,
    "cache-control": "no-store",
  });
  res.end(data);
}

export async function readBody(req: IncomingMessage, limit = 16 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > limit) throw new Error("too_large");
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export function bearer(req: IncomingMessage): string {
  const header = req.headers.authorization ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim() ?? "";
}

export function clientIp(req: IncomingMessage): string {
  const remote = req.socket.remoteAddress ?? "";
  return remote.replace(/^::ffff:/, "");
}
