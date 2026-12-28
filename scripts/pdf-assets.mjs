import { cp, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const pdfjs = dirname(require.resolve("pdfjs-dist/package.json"));
const destination = new URL("../public/pdfjs/", import.meta.url);
await mkdir(destination, { recursive: true });
await Promise.all([
  cp(join(pdfjs, "build/pdf.worker.min.mjs"), new URL("pdf.worker.min.mjs", destination)),
  cp(join(pdfjs, "cmaps"), new URL("cmaps/", destination), { recursive: true }),
  cp(join(pdfjs, "standard_fonts"), new URL("standard_fonts/", destination), { recursive: true }),
  cp(join(pdfjs, "LICENSE"), new URL("LICENSE", destination)),
]);
