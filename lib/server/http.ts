import "server-only";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public retryAfter?: number,
  ) {
    super(message);
  }
}

export function json(data: unknown, status = 200, extraHeaders?: HeadersInit) {
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "private, no-store");
  return Response.json(data, { status, headers });
}

export function errorResponse(error: unknown) {
  const problem = error instanceof HttpError ? error :
    new HttpError(500, "internal", "Ocorreu um erro ao processar a solicitação.");
  const headers = problem.retryAfter ? { "Retry-After": String(problem.retryAfter) } : undefined;
  return json({ error: problem.message, code: problem.code }, problem.status, headers);
}

export function requireSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") ?? new URL(request.url).host;
  let sameOrigin = !origin;
  try {
    if (origin) sameOrigin = new URL(origin).host === host;
  } catch { /* Origem inválida. */ }
  if (!sameOrigin || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new HttpError(403, "origin", "Origem da solicitação inválida.");
  }
}

export async function readJson(request: Request, maxBytes: number) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new HttpError(415, "mime", "Envie a solicitação em JSON.");
  }
  const tooBig = new HttpError(413, "size", "A solicitação excede o tamanho permitido.");
  if (Number(request.headers.get("content-length")) > maxBytes) throw tooBig;
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "json", "O corpo da solicitação está vazio.");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        void reader.cancel().catch(() => {});
        throw tooBig;
      }
      chunks.push(value);
    }
    const input = Buffer.concat(chunks, bytes).toString("utf8");
    return { input: JSON.parse(input) as unknown, bytes };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "json", "O corpo da solicitação não contém JSON válido.");
  } finally {
    reader.releaseLock();
  }
}

const windows = new Map<string, { count: number; expires: number }>();
export function rateLimit(key: string, requests: number, seconds: number) {
  const now = Date.now();
  for (const [item, window] of windows) if (window.expires <= now) windows.delete(item);
  if (windows.size >= 4_096 && !windows.has(key)) {
    throw new HttpError(429, "rate", "Muitas solicitações. Aguarde e tente novamente.", 60);
  }
  const window = windows.get(key) ?? { count: 0, expires: now + seconds * 1_000 };
  if (window.count >= requests) {
    throw new HttpError(429, "rate", "Muitas solicitações. Aguarde e tente novamente.", Math.ceil((window.expires - now) / 1_000));
  }
  window.count++;
  windows.set(key, window);
}

export function clientIp(request: Request) {
  // Vercel replaces this header with the address it observes.
  return process.env.VERCEL === "1"
    ? (request.headers.get("x-vercel-forwarded-for") ?? "desconhecido").split(",")[0].trim()
    : "local";
}
