import type { Cell, Line } from "./parse";

/** Turns a statement file into lines of cells. Everything happens in the browser. */

export class StatementFileError extends Error {
  constructor(message: string, readonly needsPassword = false) {
    super(message);
  }
}

const MAX_BYTES = 20 * 1024 * 1024;
const SAVE_AGAIN = "Feriapass cannot read this kind of file. Download the statement as PDF, Excel (.xlsx) or CSV.";

const toLine = (values: string[]): Line => ({
  cells: values
    .map((text, i) => ({ text: text.replace(/\s+/g, " ").trim(), x: i, end: i }))
    .filter((c) => c.text),
});

/** Splits CSV and tab-separated text. A quoted cell may hold commas and line breaks. */
export function readDelimited(text: string): Line[] {
  const sample = text.split(/\r?\n/).slice(0, 60).join("\n");
  const count = (d: string) => sample.split(d).length;
  const delimiter = ["\t", ",", ";", "|"].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === delimiter || ch === "\n") {
      rows[rows.length - 1].push(cell);
      cell = "";
      if (ch === "\n") rows.push([]);
    } else cell += ch;
  }
  rows[rows.length - 1].push(cell);
  // ="0012" and '0012 are ways to keep a number as text in a spreadsheet.
  return rows.map((r) => toLine(r.map((c) => c.trim().replace(/^="?(.*?)"?$/, "$1").replace(/^'/, ""))));
}

function readHtml(text: string): Line[] {
  const page = new DOMParser().parseFromString(text, "text/html");
  return Array.from(page.querySelectorAll("tr")).map((row) =>
    toLine(Array.from(row.children).map((c) => c.textContent || ""))
  );
}

const columnNumber = (ref: string) =>
  Array.from(ref.replace(/\d/g, "")).reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export async function readXlsx(bytes: Uint8Array): Promise<Line[]> {
  const { unzipSync, strFromU8 } = await import("fflate");
  const files = unzipSync(bytes, { filter: (f) => /^xl\/(sharedStrings|styles|worksheets\/[^/]+)\.xml$/.test(f.name) && f.originalSize < 60_000_000 });
  const parse = (name: string) =>
    files[name] ? new DOMParser().parseFromString(strFromU8(files[name]), "application/xml") : null;
  const all = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS("*", tag));
  const textOf = (node: Element) => all(node, "t").map((t) => t.textContent || "").join("");

  const strings = parse("xl/sharedStrings.xml");
  const shared = strings ? all(strings, "si").map(textOf) : [];

  // A date is stored as a number of days. Only its style says that it is a date.
  const styles = parse("xl/styles.xml");
  const custom = new Map(
    styles ? all(styles, "numFmt").map((f) => [f.getAttribute("numFmtId"), f.getAttribute("formatCode") || ""] as const) : []
  );
  const cellFormats = styles ? all(styles, "cellXfs")[0] : undefined;
  const isDate = (cellFormats ? all(cellFormats, "xf") : []).map((xf) => {
    const id = xf.getAttribute("numFmtId") || "0";
    const code = custom.get(id);
    return code !== undefined ? /[dy]/i.test(code.replace(/\[[^\]]*\]|"[^"]*"/g, "")) : (+id >= 14 && +id <= 17) || +id === 22;
  });

  return Object.keys(files)
    .filter((n) => n.includes("worksheets/"))
    .sort()
    .flatMap((name) =>
      all(parse(name)!, "row").map((row) => ({
        cells: all(row, "c").flatMap((c, i): Cell[] => {
          const type = c.getAttribute("t");
          const raw = all(c, "v")[0]?.textContent || "";
          let text = type === "s" ? shared[+raw] || "" : type === "inlineStr" ? textOf(c) : raw;
          const isNumber = !type || type === "n";
          if (isNumber && raw && isDate[+(c.getAttribute("s") || -1)]) {
            text = new Date(Math.round((+raw - 25569) * 86_400_000)).toISOString().slice(0, 10);
          } else if (isNumber && /e\+?\d+$/i.test(raw)) text = String(Number(raw));
          else if (isNumber && /\.\d{3,}$/.test(raw)) text = Number(raw).toFixed(2);
          const x = c.getAttribute("r") ? columnNumber(c.getAttribute("r")!) : i;
          text = text.replace(/\s+/g, " ").trim();
          return text ? [{ text, x, end: x }] : [];
        }),
      }))
    );
}

interface PdfText {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

/** Puts the loose pieces of text of one PDF page back into lines and cells. */
export function linesOfPage(items: PdfText[], top: number, pageHeight: number): Line[] {
  const pieces = items
    .filter((i) => i.str?.trim())
    .map((i) => ({ text: i.str, x: i.transform[4], end: i.transform[4] + i.width, y: pageHeight - i.transform[5], size: i.height || 8 }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Array<typeof pieces> = [];
  for (const piece of pieces) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - piece.y) <= 2.5) row.push(piece);
    else rows.push([piece]);
  }
  return rows.map((row) => {
    const cells: Cell[] = [];
    let size = 8;
    for (const p of row.sort((a, b) => a.x - b.x)) {
      const last = cells[cells.length - 1];
      const gap = last ? p.x - last.end : Infinity;
      if (last && gap < size * 0.75) {
        last.text += (gap > size * 0.12 && !/\s$/.test(last.text) ? " " : "") + p.text;
        last.end = p.end;
      } else cells.push({ text: p.text, x: p.x, end: p.end });
      size = p.size;
    }
    return { cells: cells.map((c) => ({ ...c, text: c.text.replace(/\s+/g, " ").trim() })), y: top + row[0].y };
  });
}

async function readPdf(bytes: Uint8Array, password: string): Promise<Line[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.min.mjs");
  // Loaded here, the reader runs in this page and needs no worker file of its own.
  await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs");
  const task = pdfjs.getDocument({ data: bytes, password: password || undefined, useSystemFonts: true });
  try {
    const pdf = await task.promise;
    const lines: Line[] = [];
    let top = 0;
    for (let n = 1; n <= Math.min(pdf.numPages, 400); n++) {
      const page = await pdf.getPage(n);
      const height = page.getViewport({ scale: 1 }).height;
      const content = await page.getTextContent();
      lines.push(...linesOfPage(content.items as PdfText[], top, height));
      top += height;
    }
    return lines;
  } catch (error) {
    if ((error as Error)?.name === "PasswordException") {
      throw new StatementFileError(
        password ? "That password did not open the file. Your bank's email says which one it uses." : "This file has a password. Banks explain it in the email with the statement.",
        true
      );
    }
    throw error;
  } finally {
    void task.destroy();
  }
}

export async function readStatementFile(file: File, password = ""): Promise<Line[]> {
  if (file.size > MAX_BYTES) throw new StatementFileError("This file is too big. Choose a shorter period.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (...codes: number[]) => codes.every((c, i) => bytes[i] === c);
  try {
    if (starts(0x25, 0x50, 0x44, 0x46)) return await readPdf(bytes, password);
    if (starts(0x50, 0x4b)) return await readXlsx(bytes);
    // Old Excel files, Excel files with a password, and pictures.
    if (starts(0xd0, 0xcf) || starts(0xff, 0xd8) || starts(0x89, 0x50)) throw new StatementFileError(SAVE_AGAIN);
    const isWide = starts(0xff, 0xfe);
    const text = new TextDecoder(isWide ? "utf-16le" : "utf-8").decode(bytes);
    return /<table|<tr/i.test(text) ? readHtml(text) : readDelimited(text);
  } catch (error) {
    if (error instanceof StatementFileError) throw error;
    console.error("Statement file could not be read", (error as Error)?.name);
    throw new StatementFileError(SAVE_AGAIN);
  }
}
