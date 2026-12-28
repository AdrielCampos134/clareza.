import { FORMATS, LIMITS, fileLimits, type Batch, type Format } from "./limits";

type Section = { context: string[]; rows: string[] };
type UnlockDocument = (incorrect: boolean) => Promise<string | null>;
export type RequestDocumentPassword = (fileName: string, incorrect: boolean) => Promise<string | null>;
const canceledOpening = "A abertura do arquivo foi cancelada.";
const encoder = new TextEncoder();
const clean = (value: string) => value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
const cells = (values: unknown[]) => values.map(value => clean(value instanceof Date
  ? value.toISOString().slice(0, 10) : String(value ?? ""))).join(" | ");

export function fileFormat(name: string) {
  return FORMATS.find(format => name.toUpperCase().endsWith("." + format));
}

function decode(bytes: ArrayBuffer) {
  if (new Uint8Array(bytes).subarray(0, 2).join() === "255,254") return new TextDecoder("utf-16le").decode(bytes);
  if (new Uint8Array(bytes).subarray(0, 2).join() === "254,255") return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

async function readCsv(bytes: ArrayBuffer): Promise<Section[]> {
  const { default: Papa } = await import("papaparse");
  const csv = decode(bytes).replace(/^sep=[,;\t|]\r?\n/i, "");
  const parsed = Papa.parse<string[]>(csv, { skipEmptyLines: "greedy" });
  if (parsed.errors.some(error => error.type === "Quotes")) {
    throw new Error("O CSV tem aspas inválidas. Exporte o arquivo novamente.");
  }
  return [{ context: parsed.data.slice(0, 2).map(cells), rows: parsed.data.map(cells) }];
}

const entities: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
};

export function readOfx(text: string): Section[] {
  const field = (block: string, tag: string) => {
    const raw = new RegExp("<" + tag + "\\s*>([^<\\r\\n]*)", "i").exec(block)?.[1] ?? "";
    return clean(raw.replace(/&([a-z]+);/gi, (_, key: string) => entities[key.toLowerCase()] ?? ""));
  };
  const statements = Array.from(text.matchAll(/<(STMTRS|CCSTMTRS)\s*>([\s\S]*?)<\/\1\s*>/gi), match => match[2]);
  return (statements.length ? statements : [text]).map(statement => {
    const currency = field(statement, "CURDEF").toUpperCase() || "BRL";
    if (!["BRL", "USD", "EUR", "GBP"].includes(currency)) {
      throw new Error("A moeda " + currency.slice(0, 12) + " deste OFX está fora dos formatos aceitos.");
    }
    const context = ["Valor com sinal | Data | Estabelecimento | Histórico | Tipo | Moeda " + currency];
    const rows = Array.from(statement.matchAll(/<STMTTRN\s*>([\s\S]*?)<\/STMTTRN\s*>/gi), match => {
      const block = match[1];
      const date = (field(block, "DTPOSTED") || field(block, "DTUSER")).slice(0, 8);
      const iso = /^\d{8}$/.test(date) ? date.slice(0, 4) + "-" + date.slice(4, 6) + "-" + date.slice(6) : date;
      const amount = field(block, "TRNAMT");
      return cells([amount + " " + currency, iso, field(block, "NAME"), field(block, "MEMO"), field(block, "TRNTYPE")]);
    });
    return { context, rows };
  });
}

function checkWorkbook(bytes: ArrayBuffer) {
  const archive = new DataView(bytes);
  let end = archive.byteLength - 22;
  const earliest = Math.max(0, end - 65_535);
  while (end >= earliest && archive.getUint32(end, true) !== 0x06054b50) end--;
  const bad = () => new Error("Planilha inválida ou acima do limite de conteúdo descompactado.");
  if (end < earliest) throw bad();
  const count = archive.getUint16(end + 10, true);
  let position = archive.getUint32(end + 16, true);
  let uncompressed = 0;
  if (count > 500) throw bad();
  for (let index = 0; index < count; index++) {
    if (position + 46 > end || archive.getUint32(position, true) !== 0x02014b50) throw bad();
    uncompressed += archive.getUint32(position + 24, true);
    position += 46 + archive.getUint16(position + 28, true) +
      archive.getUint16(position + 30, true) + archive.getUint16(position + 32, true);
    if (uncompressed > LIMITS.workbookUncompressedBytes) throw bad();
  }
}

async function workbookBytes(bytes: ArrayBuffer, unlock?: UnlockDocument): Promise<ArrayBuffer> {
  const view = new DataView(bytes);
  // Office stores password-encrypted XLSX files in a compound container instead of a ZIP.
  if (view.byteLength < 8 || view.getBigUint64(0) !== 0xd0cf11e0a1b11ae1n) return bytes;

  const { DocReadError, inspectOfficePackageEncryption } = await import("@quirekit/lit-doc/open");
  let encrypted;
  try {
    encrypted = inspectOfficePackageEncryption(new Uint8Array(bytes));
  } catch (error) {
    if (error instanceof DocReadError && error.code === "unsupported-encryption") {
      throw new Error("Esta planilha usa um tipo de criptografia incompatível. Exporte o extrato fictício em um XLSX com criptografia Agile ou em CSV.");
    }
    throw new Error("A planilha protegida é inválida ou excede os limites de leitura.");
  }
  if (!encrypted) throw new Error("Formato de planilha incompatível. Exporte em XLSX ou CSV.");
  if (!unlock) throw new Error("Esta planilha exige a senha de abertura.");

  let incorrect = false;
  for (;;) {
    const password = await unlock(incorrect);
    if (password === null) throw new Error(canceledOpening);
    try {
      const opened = await encrypted.unlock(password, AbortSignal.timeout(30_000));
      try {
        return new Uint8Array(opened.bytes).buffer;
      } finally {
        opened.release();
      }
    } catch (error) {
      if (error instanceof DocReadError && error.code === "incorrect-password") {
        incorrect = true;
      } else {
        throw new Error("Não foi possível abrir a planilha protegida. Confira se o arquivo está íntegro e tente novamente.");
      }
    }
  }
}

async function readWorkbook(bytes: ArrayBuffer, unlock?: UnlockDocument): Promise<Section[]> {
  const opened = await workbookBytes(bytes, unlock);
  checkWorkbook(opened);
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const sheets = await readXlsxFile(new Blob([opened]), { parseNumber: text => text });
  return sheets.map(({ data }) => ({ context: data.slice(0, 2).map(cells), rows: data.map(cells) }));
}

async function readPdf(bytes: ArrayBuffer, unlock?: UnlockDocument): Promise<Section[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    useWasm: false,
  });
  let canceled = false;
  if (unlock) {
    task.onPassword = (update: (password: string | Error) => void, reason: number) => {
      void unlock(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then(
        password => {
          canceled = password === null;
          update(password ?? new Error(canceledOpening));
        },
        error => update(error instanceof Error ? error : new Error(canceledOpening)),
      );
    };
  }
  const sections: Section[] = [];
  let previousHeader: string[] = [];
  try {
    const pdf = await task.promise;
    if (pdf.numPages > LIMITS.pdfPages) throw new Error("O PDF excede o limite de " + LIMITS.pdfPages + " páginas.");
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const textItems = content.items.flatMap(item => "str" in item && item.str.trim()
        ? [{ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width }] : []);
      textItems.sort((a, b) => b.y - a.y);
      const lines: (typeof textItems)[] = [];
      for (const item of textItems) {
        const last = lines.at(-1);
        if (last && Math.abs(last[0].y - item.y) <= 2.5) last.push(item);
        else lines.push([item]);
      }
      const rows = lines.map(line => {
        line.sort((a, b) => a.x - b.x);
        return line.reduce((text, item, index) => {
          const previous = line[index - 1];
          const gap = previous ? item.x - previous.x - previous.width : 0;
          return text + (gap > 10 ? " | " : gap > 1.5 ? " " : "") + item.text;
        }, "");
      }).map(clean).filter(Boolean);
      if (!rows.length) {
        if (pdf.numPages === 1) throw new Error("Este PDF não contém texto selecionável. Use um PDF pesquisável ou exporte o extrato em CSV ou OFX.");
        throw new Error("A página " + number + " não contém texto selecionável. Envie um PDF pesquisável.");
      }
      const localHeader = rows.slice(0, 3);
      sections.push({ context: [...previousHeader, ...localHeader].slice(0, 2), rows });
      if (number === 1) previousHeader = localHeader.slice(0, 2);
      page.cleanup();
    }
  } catch (error) {
    if (canceled) throw new Error(canceledOpening);
    if (error instanceof Error && error.name === "PasswordException") {
      throw new Error("Este PDF exige a senha de abertura.");
    }
    throw error;
  } finally {
    await task.destroy();
  }
  return sections;
}

export function makeBatches(sections: Section[], document: number, format: Format, maxBatches: number) {
  const batches: Batch[] = [];
  let rows: string[] = [];
  let origins: Batch["origins"] = [];
  let context: string[] = [];
  let bytes = 0;

  function flush() {
    if (!rows.length) return;
    if (batches.length >= maxBatches) throw new Error("O conjunto excede " + LIMITS.batches + " lotes. Selecione um período ou grupo de arquivos menor.");
    batches.push({ document, format, context, rows, origins });
    rows = [];
    origins = [];
    context = [];
    bytes = 0;
  }

  for (const [scope, section] of sections.entries()) {
    const headings = section.context.map(clean).filter(Boolean).slice(0, 2);
    let trailing: string[] = [];
    let line = 0;
    for (const raw of section.rows) {
      const row = clean(raw);
      if (!row.replace(/[|\s]/g, "")) continue;
      if (row.length > LIMITS.rowChars) throw new Error("Uma linha excede " + LIMITS.rowChars + " caracteres. Revise a exportação do extrato.");
      const rowBytes = encoder.encode(row).byteLength;
      if (rows.length >= LIMITS.rowsPerBatch || bytes + rowBytes > LIMITS.bytesPerBatch) flush();
      if (!rows.length) context = [...headings, ...trailing].map(row => row.slice(0, LIMITS.rowChars));
      rows.push(row);
      origins.push({ scope, line: ++line });
      trailing = [...trailing.slice(-1), row];
      bytes += rowBytes;
    }
  }
  flush();
  return batches;
}

export async function extractFiles(files: File[], onFile: (name: string) => void, requestPassword?: RequestDocumentPassword) {
  if (!files.length || files.length > LIMITS.files || files.some(file => file.size > LIMITS.fileBytes) ||
      files.reduce((sum, file) => sum + file.size, 0) > LIMITS.totalBytes) {
    throw new Error(fileLimits);
  }
  const batches: Batch[] = [];
  const hashes = new Set<string>();
  const duplicates: string[] = [];
  for (const [document, file] of files.entries()) {
    onFile(file.name);
    const format = fileFormat(file.name);
    if (!format || !file.size) throw new Error(file.name + " está vazio ou em um formato não aceito.");
    try {
      const bytes = await file.arrayBuffer();
      const hash = JSON.stringify(Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))));
      if (hashes.has(hash)) {
        duplicates.push(file.name);
        continue;
      }
      hashes.add(hash);
      const unlock = requestPassword && ((incorrect: boolean) => requestPassword(file.name, incorrect));
      let sections: Section[];
      switch (format) {
        case "PDF": sections = await readPdf(bytes, unlock); break;
        case "CSV": sections = await readCsv(bytes); break;
        case "OFX": sections = readOfx(decode(bytes)); break;
        case "XLSX": sections = await readWorkbook(bytes, unlock); break;
      }
      const fileBatches = makeBatches(sections, document, format, LIMITS.batches - batches.length);
      if (!fileBatches.length) throw new Error("Nenhuma linha legível foi encontrada.");
      batches.push(...fileBatches);
    } catch (error) {
      throw new Error(file.name + " — " + (error instanceof Error ? error.message : "Falha ao ler o documento."));
    }
  }
  return { batches, duplicates };
}
