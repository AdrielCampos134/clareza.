import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { extractFiles, makeBatches } from "../lib/extract.ts";
import { LIMITS } from "../lib/limits.ts";
import { threeMonthExample } from "../lib/sample.ts";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (!process.env.APP_ACCESS_PASSWORD) {
  console.error("Configure APP_ACCESS_PASSWORD antes de executar o teste real.");
  process.exit(1);
}

const url = new URL(process.env.TEST_BASE_URL || "http://127.0.0.1:3000");
const headers = { "Content-Type": "application/json", Origin: url.origin };
async function post(path, payload, cookie) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(new URL(path, url), {
      method: "POST", headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(95_000),
    });
    const data = await response.json().catch(() => null);
    if (response.ok) return { response, data };
    const retry = Number(response.headers.get("Retry-After"));
    if (attempt < 2 && retry > 0 && retry <= 60) {
      await new Promise(resolve => setTimeout(resolve, (retry + 1) * 1_000));
      continue;
    }
    throw new Error(path + " retornou " + response.status + " — " + (data?.error ?? "sem resposta JSON"));
  }
}

const { response } = await post("/api/session", { password: process.env.APP_ACCESS_PASSWORD });
const cookie = response.headers.get("set-cookie")?.split(";")[0];
assert.ok(cookie, "A sessão precisa estar autenticada.");
const job = randomUUID();
const smallBatches = [
  {
    document: 0, format: "CSV",
    context: ["Data | Histórico | Entrada | Saída | Saldo"],
    rows: [
      "Data | Histórico | Entrada | Saída | Saldo",
      "2026-11-02 | Salário fictício | 3500,00 | | 3500,00",
      "2026-11-04 | MERCADO LARANJEIRA 002 | | 126,70 | 3373,30",
      "2026-11-06 | LANCHES DA ESTAÇÃO | | 45,50 | 3327,80",
    ],
  },
  {
    document: 1, format: "OFX",
    context: ["Valor com sinal | Data | Estabelecimento | Histórico | Tipo | Moeda BRL"],
    rows: [
      "-45.50 BRL | 2026-12-06 | LANCHES DA ESTAÇÃO | Compra fictícia | DEBIT",
      "-19.90 BRL | 2026-12-09 | CINEFOLHA | ASSINATURA | DEBIT",
    ],
  },
];
const large = process.argv.includes("--large") ? threeMonthExample(10) : null;
const { batches } = large
  ? await extractFiles([new File([large.csv], "extrato-ficticio-3-meses.csv")], () => {})
  : { batches: smallBatches.flatMap(batch => makeBatches([batch], batch.document, batch.format, LIMITS.batches)) };
const results = new Array(batches.length);
let next = 0;
async function extract() {
  while (next < batches.length) {
    const index = next++;
    const batch = batches[index];
    const { data } = await post("/api/analyze", { action: "extract", job, index, total: batches.length, batch }, cookie);
    assert.equal(data.result.transactions.length, data.evidence.length);
    assert.ok(data.result.transactions.every(transaction => !("evidence" in transaction)));
    results[index] = { result: data.result, proof: data.proof };
    if (large) console.log("Lote " + (index + 1) + "/" + batches.length + " verificado (" + data.evidence.length + " lançamentos).");
  }
}
await Promise.all(large ? [extract(), extract()] : [extract()]);

const { data } = await post("/api/analyze", { action: "report", job, results }, cookie);
assert.equal(data.summary.documents, large ? 1 : 2);
assert.equal(data.summary.transactionCount, large?.count ?? 5);
assert.equal(data.summary.undated, 0);
const brl = data.summary.groups.find(group => group.currency === "BRL");
assert.equal(brl?.entradas, large?.incomeCents ?? 350_000);
assert.equal(brl?.despesas, large?.expensesCents ?? 23_760);
assert.equal(brl?.saldo, brl.entradas - brl.despesas);
assert.ok(data.report.panorama && data.report.recomendacoes.length);
if (large) {
  assert.equal(data.summary.coverage.months, 3);
  const delivery = brl.cuts.find(cut => cut.category === "delivery");
  assert.equal(delivery?.period.baselineCents, large.deliveryCents);
  assert.equal(delivery?.period.savingsCents, Math.floor(large.deliveryCents * 70 / 100));
  assert.ok(delivery?.merchants.some(merchant => merchant.label === "iFood"));
  console.log("Gemini real validado com " + large.count + " lançamentos em três meses, totais e cortes de delivery conferidos.");
} else {
  console.log("Gemini real validado com CSV e OFX fictícios, dois documentos, cinco transações e relatório consolidado.");
}
