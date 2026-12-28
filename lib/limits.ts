export const LIMITS = {
  files: 8,
  fileMiB: 16,
  totalMiB: 64,
  fileBytes: 16 * 1024 * 1024,
  totalBytes: 64 * 1024 * 1024,
  rowsPerBatch: 64,
  batchContextRows: 4,
  bytesPerBatch: 20_000,
  rowChars: 600,
  batches: 96,
  pdfPages: 240,
  workbookUncompressedBytes: 64 * 1024 * 1024,
  finalBody: 3_400_000,
  batchBody: 128_000,
  amountCents: 9_999_999_999,
} as const;

export const FORMATS = ["PDF", "CSV", "OFX", "XLSX"] as const;
export type Format = (typeof FORMATS)[number];

export type Batch = {
  document: number;
  format: Format;
  context: string[];
  rows: string[];
  origins: { scope: number; line: number }[];
};

export const fileLimits = `Até ${LIMITS.files} arquivos, com ${LIMITS.fileMiB} MB por arquivo e ${LIMITS.totalMiB} MB no total.`;
