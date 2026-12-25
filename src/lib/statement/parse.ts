/**
 * Finds squads' payments in a bank or UPI app statement. This runs in the browser, so
 * the statement itself never leaves the organiser's device. There is no common
 * format, so nothing is guessed: a payment whose amount, direction or date is not
 * clear is reported as unclear, and a person looks at it.
 */

export interface Cell {
  text: string;
  /** Left and right edge. In a table without positions, the column number. */
  x: number;
  end: number;
}
/** One printed line, or one row of a spreadsheet. */
export interface Line {
  cells: Cell[];
  /** Distance from the top, to see which lines belong together. Only in a PDF. */
  y?: number;
}

/** One payment that has to do with a squad. This is all that is sent to Feztra. */
export interface StatementEntry {
  references: string[];
  codes: string[];
  /** Money received is above zero, money paid out below. Null when it is not clear. */
  paise: number | null;
  /** YYYY-MM-DD */
  date: string | null;
}

export interface StatementResult {
  entries: StatementEntry[];
  /** How many payments the file has, to tell an unreadable file from an empty one. */
  transactions: number;
  /** False when the file leaves out UPI numbers. Then a missing number proves nothing. */
  showsReferences: boolean;
  from?: string;
  to?: string;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
const NUMERIC_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?!\d)/;
const DAY_FIRST = new RegExp(`^(\\d{1,2})[\\s/.-]*${MONTH}[\\s,/.'-]*(\\d{4}|\\d{2})?(?![\\d:])`, "i");
const MONTH_FIRST = new RegExp(`^${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s*(\\d{4})?(?![\\d:])`, "i");

function isoDate(year: number, month: number, day: number): string | null {
  const full = year < 100 ? 2000 + year : year;
  const date = new Date(Date.UTC(full, month - 1, day));
  if (full < 2000 || full > 2100 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** Reads a date at the start of a text. Indian statements write the day before the month. */
function readDate(text: string, year?: number): { date: string | null } | null {
  const t = text.trim();
  let m = ISO_DATE.exec(t);
  if (m) return { date: isoDate(+m[1], +m[2], +m[3]) };
  m = NUMERIC_DATE.exec(t);
  if (m) return { date: isoDate(+m[3], +m[2], +m[1]) };
  m = DAY_FIRST.exec(t);
  if (m && +m[1] <= 31) {
    const y = m[3] ? +m[3] : year;
    return { date: y ? isoDate(y, MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]) : null };
  }
  m = MONTH_FIRST.exec(t);
  if (m) {
    const y = m[3] ? +m[3] : year;
    return { date: y ? isoDate(y, MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]) : null };
  }
  return null;
}

/* ---------- Columns ---------- */

type Column = "date" | "credit" | "debit" | "amount" | "balance" | "type";
type Columns = Partial<Record<Column, Cell>>;

const HEADERS: Array<[Column, RegExp]> = [
  ["balance", /balance/i],
  ["type", /^(type|dr ?[/|] ?cr|cr ?[/|] ?dr|debit ?[/|] ?credit|credit ?[/|] ?debit|transaction type|txn type)\.?$/i],
  // One column for both, such as "Withdrawal (Dr) / Deposit (Cr)".
  ["amount", /(withdraw|debit).*(deposit|credit)|(deposit|credit).*(withdraw|debit)/i],
  ["credit", /credit|deposit|received|paid in|^cr\b/i],
  ["debit", /debit|withdraw|paid out|^dr\b/i],
  ["date", /\bdate\b/i],
  ["amount", /amount|\bamt\b/i],
];

function readHeader(line: Line): Columns | null {
  const found: Columns = {};
  for (const cell of line.cells) {
    if (cell.text.length > 45) continue;
    const kind = HEADERS.find(([, pattern]) => pattern.test(cell.text.trim()))?.[0];
    if (kind && !found[kind]) found[kind] = cell;
  }
  return found.date && ((found.credit && found.debit) || found.amount) ? found : null;
}

const MONEY = /^([+-]?)\s*(?:₹|rs\.?|inr)?\s*([+-]?)\s*(\d[\d,]*)(\.\d{1,2})?\s*\(?(cr|dr|c|d)?\.?\)?$/i;

interface Money {
  paise: number;
  sign: 1 | -1 | 0;
  cell: Cell;
  /** Written the way money is written, and not a plain number such as a page or a reference. */
  sure: boolean;
}

function readMoney(cell: Cell): Money | null {
  const m = MONEY.exec(cell.text.trim());
  if (!m) return null;
  const whole = m[3].replace(/,/g, "");
  if (whole.length > 10) return null;
  const mark = (m[5] || "").toLowerCase();
  const sign = m[1] === "-" || m[2] === "-" || mark.startsWith("d") ? -1 : m[1] || m[2] || mark ? 1 : 0;
  return {
    paise: Number(whole) * 100 + Math.round(Number(m[4] || 0) * 100),
    sign,
    cell,
    sure: Boolean(m[4]) || /₹|rs|inr/i.test(cell.text),
  };
}

const middle = (c: Cell) => (c.x + c.end) / 2;
/** Numbers are aligned right and headers are not always, so the nearest of three points counts. */
const distance = (a: Cell, b: Cell) =>
  Math.min(Math.abs(a.x - b.x), Math.abs(a.end - b.end), Math.abs(middle(a) - middle(b)));

const CREDIT_WORD = /\b(received from|credited|credit|cr|deposit|dep tfr|by transfer)\b/i;
const DEBIT_WORD = /\b(paid to|sent to|transferred to|debited|debit|dr|withdrawal|wdl tfr|to transfer)\b/i;

/** The first of these words decides: "Received from Asha ... paid to State Bank" is money received. */
function directionFromWords(text: string): 1 | -1 | 0 {
  const credit = CREDIT_WORD.exec(text)?.index ?? Infinity;
  const debit = DEBIT_WORD.exec(text)?.index ?? Infinity;
  return credit === debit ? 0 : credit < debit ? 1 : -1;
}

/** The totals under a table must not be mixed up with its last payment, so the line with the date goes first. */
function readAmount(block: Block, columns: Columns | null): number | null {
  const own = block.lines.filter((l) => l === block.start);
  return (columns && readAmountOf(own, columns)) ?? readAmountOf(block.lines, columns);
}

function readAmountOf(lines: Line[], columns: Columns | null): number | null {
  const cells = lines.flatMap((l) => l.cells);
  const money = cells.map(readMoney).filter((m): m is Money => m !== null);
  const words = directionFromWords(cells.map((c) => c.text).join(" "));

  if (columns) {
    const kinds = (["date", "credit", "debit", "amount", "balance", "type"] as const).filter((k) => columns[k]);
    const inColumn = (kind: Column) =>
      money.filter((m) => {
        const nearest = kinds.reduce((a, b) => (distance(m.cell, columns[b]!) < distance(m.cell, columns[a]!) ? b : a));
        // The narration has numbers too, and may have no column of its own here.
        const reach = columns[kind]!.end - columns[kind]!.x + 45;
        const isTable = columns[kind]!.end === columns[kind]!.x;
        return nearest === kind && (isTable ? m.cell.x === columns[kind]!.x : m.sure && distance(m.cell, columns[kind]!) < reach);
      });
    if (columns.credit && columns.debit) {
      const credit = inColumn("credit").filter((m) => m.paise > 0);
      const debit = inColumn("debit").filter((m) => m.paise > 0);
      if (credit.length + debit.length !== 1) return null;
      return credit.length ? credit[0].paise : -debit[0].paise;
    }
    if (columns.amount) {
      const amounts = inColumn("amount");
      if (amounts.length !== 1) return null;
      const typeCell = columns.type && cells.find((c) => /^(cr|dr|c|d|credit|debit)\.?$/i.test(c.text.trim()));
      const type = typeCell ? (/^c/i.test(typeCell.text.trim()) ? 1 : -1) : 0;
      const sign = type || amounts[0].sign || words;
      return sign ? sign * amounts[0].paise : null;
    }
  }
  const sure = money.filter((m) => m.sure);
  if (sure.length !== 1) return null;
  const sign = sure[0].sign || words;
  return sign ? sign * sure[0].paise : null;
}

/* ---------- Transactions ---------- */

/** The date of a line that starts a transaction. A serial number may come first. */
function startDate(line: Line, columns: Columns | null): { date: string | null; cell: Cell } | null {
  const first = line.cells.slice(0, 3);
  for (let i = 0; i < first.length; i++) {
    if (i > 0 && !/^[\d.)#]{0,6}$/.test(first[i - 1].text.trim())) {
      const isDateColumn = columns?.date && first[i].x === columns.date.x;
      if (!isDateColumn) return null;
    }
    const found = readDate(first[i].text);
    if (found) return { ...found, cell: first[i] };
  }
  return null;
}

interface Block {
  date: string | null;
  /** The line with the date. */
  start: Line;
  lines: Line[];
}

/** The period that a file names, such as "1 Dec 2026 to 24 Dec 2026", for dates without a year. */
function periodOf(lines: Line[]): [string, string] | null {
  const text = lines.map((l) => l.cells.map((c) => c.text).join(" ")).join("\n");
  const written = text.match(new RegExp(`\\b\\d{1,2}\\s*${MONTH}[\\s,.']*(?:20)?\\d{2}(?![\\d:])`, "gi")) || [];
  const dates = written.map((w) => readDate(w)?.date).filter((d): d is string => Boolean(d)).sort();
  return dates.length > 1 ? [dates[0], dates[dates.length - 1]] : null;
}

/**
 * Without a readable header, the balances show which way the money went: the balance
 * before a payment plus or minus its amount gives the balance after it. This counts only
 * when it holds for the whole file in one order, oldest first or newest first.
 */
function amountsFromBalance(blocks: Block[]): Array<number | null> {
  const none = blocks.map(() => null);
  const rows = blocks.map((block) => {
    const sure = block.start.cells.map(readMoney).filter((m): m is Money => Boolean(m?.sure));
    return sure.length === 2 ? { amount: sure[0].paise, balance: sure[1].paise } : null;
  });
  const readWith = (step: 1 | -1): Array<number | null> | null => {
    let isFalse = false;
    const amounts = rows.map((own, i) => {
      const before = rows[i - step];
      if (!own || !before || own.amount === 0) return null;
      if (before.balance + own.amount === own.balance) return own.amount;
      if (before.balance - own.amount === own.balance) return -own.amount;
      isFalse = true;
      return null;
    });
    return isFalse || amounts.every((a) => a === null) ? null : amounts;
  };
  const oldestFirst = readWith(1);
  const newestFirst = readWith(-1);
  return oldestFirst && newestFirst ? none : oldestFirst || newestFirst || none;
}

function toBlocks(lines: Line[]): Array<Block & { columns: Columns | null }> {
  const blocks: Array<Block & { columns: Columns | null }> = [];
  let columns: Columns | null = null;
  let waiting: Line[] = [];
  /** Some banks print the date in the middle of a tall row, so its first lines come before it. */
  let isCentred = false;
  let sinceHeader = 0;
  let lastY: number | undefined;

  for (const line of lines) {
    const header = readHeader(line);
    if (header) {
      columns = header;
      // A payment that goes on from the page before. Page totals stay out of it.
      const isTotal = (l: Line) => l.cells.some((c) => readMoney(c)?.sure);
      blocks[blocks.length - 1]?.lines.push(...waiting.filter((l) => !isTotal(l)));
      waiting = [];
      sinceHeader = 0;
      continue;
    }
    const start = startDate(line, columns);
    const last = blocks[blocks.length - 1];
    if (start) {
      if (columns && sinceHeader === 0 && waiting.some((l) => l.cells.some((c) => /\d{6}|upi/i.test(c.text)))) isCentred = true;
      const block = { date: start.date, start: line, lines: [line], columns };
      if (isCentred) {
        for (const w of waiting) {
          const nearLast = last && lastY !== undefined && w.y !== undefined && line.y !== undefined && Math.abs(w.y - lastY) < Math.abs(line.y - w.y);
          (nearLast ? last.lines : block.lines).push(w);
        }
        block.lines.sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
      } else if (last) last.lines.push(...waiting);
      waiting = [];
      blocks.push(block);
      sinceHeader += 1;
      lastY = line.y;
    } else waiting.push(line);
  }
  blocks[blocks.length - 1]?.lines.push(...waiting);

  const period = periodOf(lines);
  for (const block of blocks) {
    if (block.date) continue;
    // "1 Dec" with the year on the next line, or only at the top of the file.
    const text = block.start.cells.map((c) => c.text).find((t) => readDate(t));
    const year = block.lines.slice(1, 3).flatMap((l) => l.cells).map((c) => /^(20\d{2})\b/.exec(c.text.trim())?.[1]).find(Boolean);
    if (!text) continue;
    if (year) block.date = readDate(text, Number(year))?.date ?? null;
    else {
      const [from, to] = period || ["", ""];
      const fitting = [Number(from.slice(0, 4)), Number(to.slice(0, 4))]
        .map((y) => (y ? readDate(text, y)?.date : null))
        .filter((d): d is string => Boolean(d) && d! >= from && d! <= to);
      block.date = new Set(fitting).size === 1 ? fitting[0] : null;
    }
  }
  return blocks;
}

/** The text of a transaction, and the same with each column joined, because long numbers wrap. */
function textsOf(lines: Line[]): string[] {
  const spaced = lines.map((l) => l.cells.map((c) => c.text).join(" ")).join(" ");
  const columns = new Map<number, string>();
  for (const cell of lines.flatMap((l) => l.cells)) {
    const key = Array.from(columns.keys()).find((x) => Math.abs(x - cell.x) < 4) ?? cell.x;
    columns.set(key, (columns.get(key) || "") + cell.text.trim());
  }
  return [spaced, ...Array.from(columns.values())];
}

/**
 * Every 12-digit number. Some banks fill it up with zeros in front. A number before an @ is
 * someone's phone number in a UPI ID, which another student may know.
 */
export function findReferences(text: string): string[] {
  const found = (text.match(/\d+(?!\d|\s*@)/g) || []).map((d) => (d.length > 12 && d.length <= 16 ? d.replace(/^0+/, "") : d));
  return Array.from(new Set(found.filter((d) => d.length === 12)));
}

/** A UPI number starts with the last digit of the year and the day of the year. */
function fitsDate(reference: string, date: string): boolean {
  const at = Date.parse(date);
  return [-1, 0, 1].some((shift) => {
    const day = new Date(at + shift * 86_400_000);
    const ofYear = Math.round((day.getTime() - Date.UTC(day.getUTCFullYear(), 0, 0)) / 86_400_000);
    return reference.startsWith(`${day.getUTCFullYear() % 10}${String(ofYear).padStart(3, "0")}`);
  });
}

export const findCodes = (text: string): string[] =>
  Array.from(new Set((text.toUpperCase().match(/FS[2-9A-HJ-NP-Z]{6}(?![0-9A-Z])/g) || [])));

/** `wanted` are the reference numbers that squads sent. Everything else stays on the device. */
export function readStatement(lines: Line[], wanted: string[]): StatementResult {
  const blocks = toBlocks(lines.filter((l) => l.cells.length > 0));
  const isWanted = new Set(wanted);
  const entries: StatementEntry[] = [];
  const seen = new Set<string>();
  let transactions = 0;
  const dates: string[] = [];
  let withNumber = 0;
  let withoutNumber = 0;

  const fromBalance = amountsFromBalance(blocks);
  for (const [index, block] of blocks.entries()) {
    const paise = readAmount(block, block.columns) ?? fromBalance[index];
    const texts = textsOf(block.lines);
    const all = Array.from(new Set(texts.flatMap(findReferences)));
    if (paise !== null) {
      transactions += 1;
      if (block.date) dates.push(block.date);
    }
    if (paise !== null && paise > 0) {
      if (all.length > 0) withNumber += 1;
      else if (/upi/i.test(texts[0])) withoutNumber += 1;
    }
    const codes = Array.from(new Set(texts.flatMap(findCodes)));
    const own = all.filter((r) => isWanted.has(r));
    if (own.length === 0 && codes.length === 0) continue;
    own.forEach((r) => seen.add(r));
    // The number that was sent may be an account number here, with the real one next to it.
    const { date } = block;
    const isDoubtful = date !== null && own.length > 0 && !own.some((r) => fitsDate(r, date)) && all.some((r) => fitsDate(r, date));
    // A squad that sent no number is found by its code. Then the payment's number is needed too.
    entries.push({ references: own.length ? own : all.slice(0, 3), codes, paise: isDoubtful ? null : paise, date });
  }

  // A number that is in the file but in none of the transactions must not count as missing.
  const everything = lines.map((l) => l.cells.map((c) => c.text).join(" ")).join("\n");
  for (const reference of findReferences(everything)) {
    if (isWanted.has(reference) && !seen.has(reference)) {
      entries.push({ references: [reference], codes: [], paise: null, date: null });
    }
  }
  dates.sort();
  const showsReferences = withNumber > 0 && withoutNumber <= withNumber / 4;
  return { entries, transactions, showsReferences, from: dates[0], to: dates[dates.length - 1] };
}
