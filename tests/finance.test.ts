import assert from "node:assert/strict";
import { test } from "node:test";
import { Extraction, type Transaction } from "../lib/contracts";
import { extractFiles, makeBatches, readOfx } from "../lib/extract";
import { consolidate } from "../lib/finance";
import { LIMITS } from "../lib/limits";
import { SAMPLE_CSV, threeMonthExample } from "../lib/sample";
import { cents, groundTransactions, sourceRows } from "../lib/source";

test("converte valores de extrato diretamente em centavos inteiros", () => {
  assert.equal(cents("R$ 1.234.567,89"), 123_456_789);
  assert.equal(cents("(US$ 1,234,567.89)"), 123_456_789);
  assert.equal(cents("−12,5"), 1_250);
  assert.equal(cents("39"), 3_900);
  assert.equal(cents("1,23,45"), null);
  assert.equal(cents("0,00"), null);
});

test("vincula valores e datas à origem e sinaliza seleções inválidas", () => {
  const [batch] = makeBatches([{
    context: ["Data | Histórico | Valor | Saldo", "11/03/2026 | PADARIA EXEMPLO | -15,00 | 1006,41"],
    rows: ["12/03/2026 | PADARIA EXEMPLO | -25,35 | 981,06", "13/03/2026 | CAFÉ EXEMPLO | -10,40"],
  }], 0, "CSV", LIMITS.batches);
  const modelData = Extraction.parse({
    transacoes: [
      { linha: -1, referenciaValor: "v0", referenciaData: "d-1_0", estabelecimento: "Padaria Exemplo", categoria: "alimentacao", direcao: "saida" },
      { linha: 0, referenciaValor: "v0", referenciaData: "d0_0", estabelecimento: "Padaria Exemplo", categoria: "alimentacao", direcao: "saida" },
      { linha: 1, referenciaValor: "v17", referenciaData: "d1_0", estabelecimento: "Café Exemplo", categoria: "alimentacao", direcao: "saida" },
    ],
    linhasAmbiguas: [-1],
  });
  const result = groundTransactions(batch, modelData);
  assert.equal(result.ambiguous, 1);
  assert.equal(result.transactions.length, 1);
  assert.equal(result.transactions[0].amountCents, 2_535);
  assert.equal(result.transactions[0].date, "2026-03-12");
});

test("extrai OFX SGML e usa somente o campo TRNAMT como valor", () => {
  const ofx = "OFXHEADER:100\n<OFX><STMTRS><CURDEF>USD<BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261119001000[-3:BRT]<TRNAMT>-15.23<NAME>Loja &amp; Café 037<MEMO>Exemplo</STMTTRN></BANKTRANLIST></STMTRS></OFX>";
  const [batch] = makeBatches(readOfx(ofx), 0, "OFX", LIMITS.batches);
  assert.deepEqual(sourceRows(batch).at(-1)?.amounts, [{ ref: "v0", raw: "-15.23 USD", cents: 1_523 }]);
  const { transactions } = groundTransactions(batch, {
    transacoes: [{ linha: 0, referenciaValor: "v0", referenciaData: "d0_0", estabelecimento: "Loja & Café", categoria: "alimentacao", direcao: "entrada" }],
    linhasAmbiguas: [],
  });
  assert.equal(transactions[0].direction, "saida");
  assert.equal(transactions[0].currency, "USD");
  assert.equal(transactions[0].date, "2026-11-19");
});

test("divide lotes sem perder linhas e respeita limites", () => {
  const rows = Array.from({ length: 91 }, (_, index) => "2026-07-21 | Loja " + index + " | 12,50");
  const sections = [{ context: [], rows: rows.slice(0, 50) }, { context: [], rows: rows.slice(50) }];
  const batches = makeBatches(sections, 0, "XLSX", LIMITS.batches);
  assert.deepEqual(batches.flatMap(batch => batch.rows), rows);
  assert.deepEqual(batches[0].origins[50], { scope: 1, line: 1 });
  assert.deepEqual(batches[1].origins[0], { scope: 1, line: 15 });
  assert.throws(() => makeBatches(sections, 0, "XLSX", 1), /lotes/);
});

test("prepara os três meses e respeita o limite da consolidação sem linhas originais", async () => {
  const sample = threeMonthExample(10);
  const { batches } = await extractFiles([new File([sample.csv], "extrato-trimestral.csv")], () => {});
  assert.equal(batches.flatMap(batch => batch.rows).length, sample.count + 1);
  assert.ok(batches.length > 10);

  const record = {
    document: 7, scope: 240, line: 100_000, date: "2026-11-30", amountCents: LIMITS.amountCents,
    currency: "BRL", direction: "saida", category: "alimentacao", merchant: "商".repeat(90),
  };
  const job = "00000000-0000-4000-8000-000000000000";
  const signed = Array.from({ length: LIMITS.batches }, (_, index) => ({
    result: {
      job, index, total: LIMITS.batches, document: 7, ambiguous: 0,
      transactions: Array.from({ length: LIMITS.rowsPerBatch }, () => record),
    },
    proof: "x".repeat(43),
  }));
  assert.ok(Buffer.byteLength(JSON.stringify({ action: "report", job, results: signed })) < LIMITS.finalBody);
  assert.ok(LIMITS.finalBody < 4_500_000);
});

test("ignora cópias idênticas no navegador por conteúdo", async () => {
  const files = [
    new File([SAMPLE_CSV], "primeiro.csv"),
    new File([SAMPLE_CSV], "copia.csv"),
  ];
  const result = await extractFiles(files, () => {});
  assert.equal(result.batches.length, 1);
  assert.equal(result.batches[0].rows.length, 16);
  assert.deepEqual(result.duplicates, ["copia.csv"]);
});

test("consolida documentos por moeda e mantém transferências fora do resultado", () => {
  const base: Transaction = {
    document: 0, scope: 0, line: 1, date: "2026-12-05", direction: "saida", amountCents: 31,
    currency: "BRL", merchant: "Mercado Exemplo", category: "mercado", evidence: "Mercado Exemplo | -0,31",
  };
  const summary = consolidate([
    base, { ...base, document: 1 }, { ...base, line: 2, direction: "entrada", amountCents: 100 },
    { ...base, line: 3, direction: "transferencia", amountCents: 250 },
    { ...base, line: 4, currency: "USD", date: null },
  ], 1, 2);
  assert.equal(summary.possibleDuplicates, 1);
  assert.equal(summary.undated, 1);
  assert.equal(summary.groups[0].despesas, 62);
  assert.equal(summary.groups[0].saldo, 38);
  assert.equal(summary.groups[0].transferencias, 250);
  assert.equal(summary.groups[1].despesas, 31);
});

test("calcula cortes sobre o gasto observado, sem duplicar iFood entre categorias", () => {
  const [batch] = makeBatches([{
    context: [],
    rows: ["2026-09-03 | IFD*IFOOD | -100,00", "2026-10-10 | Mercado Girassol | -200,00", "2026-11-03 | iFood | -50,00"],
  }], 0, "CSV", LIMITS.batches);
  const { transactions } = groundTransactions(batch, {
    transacoes: batch.rows.map((_, linha) => ({
      linha, referenciaValor: "v0", referenciaData: "d" + linha + "_0",
      estabelecimento: linha === 1 ? "Mercado Girassol" : "iFood",
      categoria: linha === 1 ? "mercado" : "alimentacao", direcao: "saida",
    })),
    linhasAmbiguas: [],
  });
  const [group] = consolidate(transactions, 0, 1).groups;
  assert.equal(group.despesas, 35_000);
  assert.equal(group.cuts.length, 1);
  const [delivery] = group.cuts;
  assert.equal(delivery.label, "Delivery");
  assert.equal(delivery.merchants[0]?.label, "iFood");
  assert.deepEqual(delivery.period, { baselineCents: 15_000, limitCents: 4_500, savingsCents: 10_500 });
  assert.deepEqual(delivery.monthly, { baselineCents: 5_000, limitCents: 1_500, savingsCents: 3_500 });
  assert.equal(group.savingsCents, 10_500);
});
