import { z } from "zod";
import { FORMATS, LIMITS } from "./limits";

export const CATEGORIES = {
  mercado: "Supermercado",
  alimentacao: "Alimentação fora",
  delivery: "Delivery",
  transporte: "Transporte",
  moradia: "Moradia e contas",
  saude: "Saúde",
  educacao: "Educação",
  compras: "Compras",
  lazer: "Lazer",
  assinaturas: "Assinaturas",
  taxas: "Taxas e juros",
  renda: "Renda",
  reembolso: "Reembolsos e estornos",
  transferencia: "Transferências",
  outros: "Outros",
} as const;

const Category = z.enum(Object.keys(CATEGORIES) as (keyof typeof CATEGORIES)[]);
export const Currency = z.enum(["BRL", "USD", "EUR", "GBP"]);
export const Direction = z.enum(["entrada", "saida", "transferencia"]);
const Position = z.int().min(-LIMITS.batchContextRows).max(LIMITS.rowsPerBatch);
const ModelRowCount = LIMITS.rowsPerBatch + LIMITS.batchContextRows;
const DateText = z.iso.date();

const row = z.string().min(1).max(LIMITS.rowChars);
const Origin = z.strictObject({
  scope: z.int().min(0).max(1_000),
  line: z.int().min(1).max(100_000),
});

export const BatchSchema = z.strictObject({
  document: z.int().min(0).max(LIMITS.files - 1),
  format: z.enum(FORMATS),
  context: z.array(row).max(LIMITS.batchContextRows),
  rows: z.array(row).min(1).max(LIMITS.rowsPerBatch),
  origins: z.array(Origin).min(1).max(LIMITS.rowsPerBatch),
}).refine(batch => batch.rows.length === batch.origins.length);

export const Extraction = z.strictObject({
  transacoes: z.array(z.strictObject({
    linha: Position,
    referenciaValor: z.string().regex(/^v(?:0|[1-9]\d?)$/),
    referenciaData: z.string().regex(/^d-?\d{1,2}_\d{1,2}$/).nullable(),
    estabelecimento: z.string().trim().min(1).max(90),
    categoria: Category,
    direcao: Direction,
  })).max(ModelRowCount),
  linhasAmbiguas: z.array(Position).max(ModelRowCount),
});

const TransactionRecord = z.strictObject({
  document: z.int().min(0).max(LIMITS.files - 1),
  ...Origin.shape,
  date: DateText.nullable(),
  amountCents: z.int().min(1).max(LIMITS.amountCents),
  currency: Currency,
  direction: Direction,
  category: Category,
  merchant: z.string().min(1).max(90),
});
const TransactionSchema = TransactionRecord.extend({ evidence: row });

const Job = z.uuid();
export const BatchResult = z.strictObject({
  job: Job,
  index: z.int().min(0).max(LIMITS.batches - 1),
  total: z.int().min(1).max(LIMITS.batches),
  document: z.int().min(0).max(LIMITS.files - 1),
  transactions: z.array(TransactionRecord).max(LIMITS.rowsPerBatch),
  ambiguous: z.int().min(0).max(LIMITS.rowsPerBatch),
});

export const SignedBatch = z.strictObject({
  result: BatchResult,
  proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

export const AnalysisRequest = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("extract"),
    job: Job,
    index: z.int().min(0).max(LIMITS.batches - 1),
    total: z.int().min(1).max(LIMITS.batches),
    batch: BatchSchema,
  }),
  z.strictObject({
    action: z.literal("report"),
    job: Job,
    results: z.array(SignedBatch).min(1).max(LIMITS.batches),
  }),
]);

const narrative = (max: number) => z.string().trim().min(1).max(max);
const insight = z.strictObject({
  titulo: narrative(100),
  detalhe: narrative(550),
  referencias: z.array(z.string().min(1).max(80)).min(1).max(4),
});

export const Report = z.strictObject({
  panorama: narrative(950),
  padroes: z.array(insight).max(5),
  gastosRevisaveis: z.array(insight).max(5),
  recomendacoes: z.array(insight.extend({
    prioridade: z.enum(["alta", "media", "baixa"]),
  })).min(1).max(6),
  limitacoes: z.array(narrative(300)).max(4),
});

export type Transaction = z.infer<typeof TransactionSchema>;
export type TransactionRecord = z.infer<typeof TransactionRecord>;
export type SignedBatch = z.infer<typeof SignedBatch>;
export type ExtractedBatch = SignedBatch & { evidence: string[] };
export type Report = z.infer<typeof Report>;
export type Extraction = z.infer<typeof Extraction>;
export type Currency = z.infer<typeof Currency>;
