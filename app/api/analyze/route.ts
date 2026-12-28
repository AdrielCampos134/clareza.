import type { NextRequest } from "next/server";
import { AnalysisRequest, BatchResult, type ExtractedBatch, type SignedBatch } from "@/lib/contracts";
import { consolidate } from "@/lib/finance";
import { LIMITS } from "@/lib/limits";
import { interpret, writeReport } from "@/lib/server/gemini";
import { clientIp, errorResponse, HttpError, json, rateLimit, readJson, requireSameOrigin } from "@/lib/server/http";
import { checkBatch, sessionId, SESSION_COOKIE, signBatch } from "@/lib/server/session";

export const runtime = "nodejs";
export const maxDuration = 90;

function verifyResults(results: SignedBatch[], job: string, session: string) {
  const indices = new Set<number>();
  const locations = new Set<string>();
  for (const { result, proof } of results) {
    if (result.job !== job || !checkBatch(session, result, proof) || result.total !== results.length ||
        result.index >= results.length || indices.has(result.index)) {
      throw new HttpError(400, "batches", "Os lotes estão incompletos ou são de outra sessão. Inicie uma nova análise.");
    }
    indices.add(result.index);
    for (const item of result.transactions) {
      const location = item.document + "/" + item.scope + "/" + item.line;
      if (item.document !== result.document || locations.has(location)) {
        throw new HttpError(400, "batches", "Os lotes contêm linhas repetidas. Inicie uma nova análise.");
      }
      locations.add(location);
    }
  }
}

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const activeSession = sessionId(request.cookies.get(SESSION_COOKIE)?.value);
    if (!activeSession) throw new HttpError(401, "session", "Sua sessão expirou. Entre novamente para continuar.");
    rateLimit("api:ip:" + clientIp(request), 30, 60);
    const { input, bytes } = await readJson(request, LIMITS.finalBody);
    const parsed = AnalysisRequest.safeParse(input);
    if (!parsed.success) throw new HttpError(400, "input", "Solicitação de análise inválida.");
    const body = parsed.data;

    if (body.action === "extract") {
      const rowBytes = body.batch.rows.reduce((total, row) => total + Buffer.byteLength(row), 0);
      if (bytes > LIMITS.batchBody || rowBytes > LIMITS.bytesPerBatch || body.index >= body.total) {
        throw new HttpError(413, "batch_size", "O lote excede os limites da análise.");
      }
      rateLimit("ai:session:" + activeSession, 10, 60);
      rateLimit("ai:global", 14, 60);
      const analysis = await interpret(body.batch, request.signal);
      const evidence = analysis.transactions.map(transaction => transaction.evidence);
      const records = analysis.transactions.map(({ evidence: _evidence, ...record }) => record);
      const result = BatchResult.parse({
        job: body.job, index: body.index, total: body.total, document: body.batch.document,
        transactions: records, ambiguous: analysis.ambiguous,
      });
      return json({ result, proof: signBatch(activeSession, result), evidence } satisfies ExtractedBatch);
    }

    verifyResults(body.results, body.job, activeSession);
    const results = [...body.results].sort((a, b) => a.result.index - b.result.index);
    const transactions = results.flatMap(batch => batch.result.transactions);
    if (!transactions.length) throw new HttpError(422, "empty", "Nenhuma transação pôde ser confirmada. Confira os extratos e tente exportá-los em CSV ou OFX.");
    const ambiguous = results.reduce((sum, batch) => sum + batch.result.ambiguous, 0);
    const documents = new Set(results.map(batch => batch.result.document)).size;
    const summary = consolidate(transactions, ambiguous, documents);
    rateLimit("ai:session:" + activeSession, 10, 60);
    rateLimit("ai:global", 14, 60);
    const report = await writeReport(summary, request.signal);
    return json({ summary, report });
  } catch (error) {
    return errorResponse(error);
  }
}
