/** Search, filters, sorting and pages for the admin panel's tables. The work is done on the server. */

export type CellKind = "text" | "email" | "date" | "money" | "number" | "percent" | "status";
export type Cell = string | number | boolean | null | undefined;
export type Tone = "good" | "warn" | "bad" | "plain";

export interface Column {
  key: string;
  label: string;
  kind?: CellKind;
  sortable?: boolean;
  /** Left out on narrow screens, where the first columns matter most. */
  isExtra?: boolean;
}
export interface FilterOption {
  value: string;
  label: string;
}
export interface Filter {
  key: string;
  label: string;
  options: FilterOption[];
}
/** Something staff can do to one record. The words say exactly what will happen. */
export interface OfferedAction {
  name: string;
  label: string;
  title: string;
  text: string;
  button: string;
  done: string;
  target: string;
  /** Extra values that go along with the action. */
  values?: Record<string, string>;
  fields?: ActionField[];
}
export interface ActionField {
  name: string;
  label: string;
  kind: "text" | "money" | "choice";
  options?: FilterOption[];
  value?: string;
  isOptional?: boolean;
}
export interface Row {
  id: string;
  /** The page about this record. */
  href?: string;
  cells: Record<string, Cell>;
  /** The colour of a "status" cell. */
  tones?: Record<string, Tone>;
  /** Values for filters that have no column of their own. */
  tags?: Record<string, string | string[]>;
  actions?: OfferedAction[];
}
export interface Figure {
  label: string;
  value: number;
  kind?: "money" | "number" | "percent";
  href?: string;
}
export interface TableQuery {
  search: string;
  sort: string;
  down: boolean;
  page: number;
  size: number;
  filters: Record<string, string>;
}
export interface TablePage {
  title: string;
  text: string;
  columns: Column[];
  filters: Filter[];
  sort: string;
  down: boolean;
  rows: Row[];
  total: number;
  page: number;
  size: number;
  figures?: Figure[];
  canExport: boolean;
}

export const PAGE_SIZE = 25;
export const MAX_EXPORT = 20_000;

/** Days for people in India, where the site's events are. */
const ZONE_MS = 330 * 60_000;
export const dayOf = (at: string | number | null | undefined): string => {
  const time = typeof at === "number" ? at : Date.parse(at || "");
  return Number.isNaN(time) ? "" : new Date(time + ZONE_MS).toISOString().slice(0, 10);
};

export const WHEN: FilterOption[] = [
  { value: "today", label: "Today" },
  { value: "week", label: "Last 7 days" },
  { value: "month", label: "This month" },
];
export function startOf(when: string | undefined, now = Date.now()): string | null {
  const today = dayOf(now);
  if (when === "today") return new Date(Date.parse(`${today}T00:00:00Z`) - ZONE_MS).toISOString();
  if (when === "week") return new Date(Date.parse(`${today}T00:00:00Z`) - ZONE_MS - 6 * 86_400_000).toISOString();
  if (when === "month") return new Date(Date.parse(`${today.slice(0, 7)}-01T00:00:00Z`) - ZONE_MS).toISOString();
  return null;
}
/** Which of the "when" filters a moment falls under. */
export function whenTags(at: string | null | undefined, now = Date.now()): string[] {
  if (!at) return [];
  return WHEN.map((w) => w.value).filter((w) => at >= startOf(w, now)!);
}

export function readTableQuery(params: URLSearchParams): TableQuery {
  const filters: Record<string, string> = {};
  params.forEach((value, key) => {
    if (key.startsWith("f.") && value) filters[key.slice(2)] = value.slice(0, 120);
  });
  return {
    search: (params.get("q") || "").trim().slice(0, 100),
    sort: (params.get("sort") || "").slice(0, 40),
    down: params.get("dir") !== "up",
    page: Math.min(10_000, Math.max(1, Math.floor(Number(params.get("page")) || 1))),
    size: PAGE_SIZE,
    filters,
  };
}

const matchesFilter = (row: Row, key: string, wanted: string): boolean => {
  const value = row.tags && key in row.tags ? row.tags[key] : row.cells[key];
  return Array.isArray(value) ? value.includes(wanted) : String(value ?? "") === wanted;
};

function compare(a: Cell, b: Cell): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a ?? "").localeCompare(String(b ?? ""), "en", { numeric: true, sensitivity: "base" });
}

export function filterRows(rows: Row[], query: TableQuery, columns: Column[], filters: Filter[]): Row[] {
  const words = query.search.toLowerCase().split(/\s+/).filter(Boolean);
  const active = filters.filter((f) => query.filters[f.key]);
  const found = rows.filter((row) => {
    if (!active.every((f) => matchesFilter(row, f.key, query.filters[f.key]))) return false;
    if (words.length === 0) return true;
    const text = [row.id, ...Object.values(row.cells), ...Object.values(row.tags?.search ? [row.tags.search].flat() : [])]
      .filter((v) => !/^\d{4}-\d\d-\d\dT/.test(String(v)))
      .join(" ")
      .toLowerCase();
    // "Squad 7" must not find every pass number with a 7 in it.
    const starts = ` ${text.replace(/[^\p{L}\p{N}]+/gu, " ")}`;
    return words.every((w) => (w.length < 3 ? starts.includes(` ${w}`) : text.includes(w)));
  });
  const column = columns.find((c) => c.key === query.sort && c.sortable !== false);
  if (!column) return found;
  const isEmpty = (r: Row) => r.cells[column.key] === null || r.cells[column.key] === undefined || r.cells[column.key] === "";
  return found.sort((a, b) => {
    // Empty ones come last, whichever way the column is sorted.
    if (isEmpty(a) !== isEmpty(b)) return isEmpty(a) ? 1 : -1;
    const order = compare(a.cells[column.key], b.cells[column.key]);
    return (query.down ? -order : order) || a.id.localeCompare(b.id);
  });
}

export const pageOf = <T>(rows: T[], query: Pick<TableQuery, "page" | "size">): T[] =>
  rows.slice((query.page - 1) * query.size, query.page * query.size);

/** A spreadsheet runs a cell that starts with one of these signs. A quote in front stops that. */
const csvCell = (value: Cell): string => {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = typeof value !== "number" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function toCsv(columns: Column[], rows: Row[]): string {
  const lines = [columns.map((c) => csvCell(c.label + (c.kind === "money" ? " (rupees)" : ""))).join(",")];
  for (const row of rows) {
    lines.push(
      columns
        .map((c) => {
          const value = row.cells[c.key];
          return csvCell(c.kind === "money" && typeof value === "number" ? value / 100 : value);
        })
        .join(",")
    );
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
