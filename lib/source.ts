import type { Extraction, Transaction } from "./contracts";
import { LIMITS, type Batch } from "./limits";

const DATE_PATTERN = /(?<!\d)(?:\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2})|\d{8})(?!\d)/g;
const MONEY_PATTERN = /(?<![\p{L}\d.,])(?:\(\s*)?(?:[+−-]\s*)?(?:(?:R\$|US\$|BRL|USD|EUR|GBP|[$€£])\s*)?(?:[+−-]\s*)?\d+(?:(?:[.,]\d+)|(?:[ \u00a0\u202f]\d{3}(?!\d)))*(?:\s*(?:BRL|USD|EUR|GBP))?(?:\s*\))?(?![\p{L}\d.,])/giu;

export function cents(raw: string): number | null {
  const text = raw.replace(/R\$|US\$|BRL|USD|EUR|GBP|[$€£()+−\s-]/gi, "");
  const decimal = text.match(/[,.](\d{1,2})$/);
  const integer = decimal ? text.slice(0, decimal.index) : text;
  const groups = integer.split(/[,.]/);
  if (!/^\d+$/.test(groups[0]) ||
      (groups.length > 1 && (groups[0].length > 3 || groups.slice(1).some(group => group.length !== 3))) ||
      (decimal && integer.includes(decimal[0][0])) ||
      (integer.includes(",") && integer.includes("."))) return null;
  const value = Number(groups.join("")) * 100 + Number((decimal?.[1] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(value) && value > 0 && value <= LIMITS.amountCents ? value : null;
}

function dateFrom(raw: string) {
  const parts = raw.split(/[./-]/);
  let iso: string;
  if (parts.length === 1) {
    iso = [raw.slice(0, 4), raw.slice(4, 6), raw.slice(6)].join("-");
  } else if (parts[0].length === 4) {
    iso = parts.join("-");
  } else {
    const [day, month, year] = parts;
    iso = [year.length === 2 ? (Number(year) >= 70 ? "19" + year : "20" + year) : year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  }
  const date = new Date(iso + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso && iso >= "1900" && iso < "2200" ? iso : null;
}

function moneyCurrency(raw: string): Transaction["currency"] | undefined {
  if (/R\$|\bBRL\b/i.test(raw)) return "BRL";
  if (/\$|\bUSD\b/i.test(raw)) return "USD";
  if (/€|\bEUR\b/i.test(raw)) return "EUR";
  if (/£|\bGBP\b/i.test(raw)) return "GBP";
}

function scan(text: string, amountCell?: string) {
  const dates = Array.from(text.matchAll(DATE_PATTERN)).flatMap(match => {
    const iso = dateFrom(match[0]);
    return iso ? [{ raw: match[0], iso, offset: match.index }] : [];
  });
  const masked = text.replace(DATE_PATTERN, " ").replace(/(?<!\d)\d{1,2}\/\d{1,2}(?!\d)/g, " ");
  const amounts = Array.from((amountCell ?? masked).matchAll(MONEY_PATTERN)).flatMap(match => {
    const raw = match[0].trim();
    const amount = cents(raw);
    return amount === null ? [] : [{ raw, cents: amount }];
  }).slice(0, 100).map((amount, index) => ({ ref: "v" + index, ...amount }));
  return { text, dates, amounts };
}

export function sourceRows(batch: Batch) {
  return [
    ...batch.context.map((text, i) => ({ line: i - batch.context.length, ...scan(text) })),
    ...batch.rows.map((text, line) => ({ line, ...scan(text, batch.format === "OFX" ? text.split("|", 1)[0] : undefined) })),
  ].map(row => ({
    ...row,
    dates: row.dates.slice(0, 100).map((date, index) => ({ ref: "d" + row.line + "_" + index, ...date })),
  }));
}

export function groundTransactions(batch: Batch, extraction: Extraction) {
  const rows = new Map(sourceRows(batch).map(row => [row.line, row]));
  const ambiguous = new Set(extraction.linhasAmbiguas.filter(line => line >= 0 && line < batch.rows.length));
  const dates = new Map([...rows.values()].flatMap(row => row.dates.map(date => [date.ref, { ...date, line: row.line }] as const)));
  const transactions: Transaction[] = [];
  const seen = new Set<number>();
  const documentCurrency = batch.context.map(moneyCurrency).find(Boolean);

  for (const item of extraction.transacoes) {
    if (item.linha < 0) continue;
    const row = rows.get(item.linha);
    const amount = row?.amounts.find(candidate => candidate.ref === item.referenciaValor);
    const origin = batch.origins[item.linha];
    if (!row || !amount || !origin || seen.has(item.linha)) {
      if (row) ambiguous.add(item.linha);
      continue;
    }

    const date = item.referenciaData === null ? undefined : dates.get(item.referenciaData);
    const validDate = date && date.line <= item.linha && item.linha - date.line <= 5 &&
      (date.line < 0 || batch.origins[date.line]?.scope === origin.scope);
    if (item.referenciaData !== null && !validDate) ambiguous.add(item.linha);
    seen.add(item.linha);
    const ofxDirection = /^\s*[-−(]/.test(amount.raw) ? "saida" : "entrada";
    const direction = batch.format === "OFX" && item.direcao !== "transferencia" ? ofxDirection : item.direcao;
    const ifood = direction === "saida" && ["alimentacao", "delivery", "outros"].includes(item.categoria) &&
      /\b(?:i\s*food|ifd)\b/i.test(item.estabelecimento + " " + row.text) &&
      !/\bbenef[ií]cios\b/i.test(item.estabelecimento + " " + row.text);
    transactions.push({
      document: batch.document,
      ...origin,
      date: validDate ? date.iso : (row.dates.length === 1 ? row.dates[0].iso : null),
      amountCents: amount.cents,
      currency: moneyCurrency(amount.raw) ?? moneyCurrency(row.text) ?? documentCurrency ?? "BRL",
      direction,
      category: direction === "transferencia" ? "transferencia" : ifood ? "delivery" : item.categoria,
      merchant: ifood ? "iFood" : item.estabelecimento.replace(/[\p{Cc}\p{Cs}]/gu, " ").trim() || "Estabelecimento não identificado",
      evidence: row.text,
    });
  }
  return { transactions, ambiguous: ambiguous.size };
}
