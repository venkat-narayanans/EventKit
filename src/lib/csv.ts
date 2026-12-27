export type CsvValue = string | number | boolean | null | undefined;

/** One cell. A spreadsheet runs a cell that starts with one of these signs. A quote in front stops that. */
export const csvCell = (value: CsvValue): string => {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = typeof value !== "number" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The mark at the start tells Excel that names may hold any letter. */
export const csvFile = (rows: CsvValue[][]): string => `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
