// @vitest-environment jsdom
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { linesOfPage, readDelimited, readXlsx } from "../statement/file";
import { readStatement } from "../statement/parse";
import { readUpiReference } from "../teamFee";

/** Made-up statements in the shapes that banks and UPI apps use. */
const A = "635812345678";
const B = "635898765432";

/** A PDF page: [x, y from the top, text]. */
const page = (...items: Array<[number, number, string]>) =>
  linesOfPage(items.map(([x, y, str]) => ({ str, transform: [8, 0, 0, 8, x, 800 - y], width: str.length * 4, height: 8 })), 0, 800);

describe("reading a statement", () => {
  it("reads a bank's CSV with deposit and withdrawal columns", () => {
    const csv = `Account,XX1234
Txn Date,Value Date,Description,Ref No.,Debit,Credit,Balance
23/12/2026,23/12/2026,"UPI/CR/${A}/ASHA/HDFC/FSABCDEF",,,"1,500.00","21,500.00"
24/12/2026,24/12/2026,"UPI/DR/${B}/SHOP/PAYTM",,500.00,,"21,000.00"`;
    const result = readStatement(readDelimited(csv), [A, B]);
    expect(result).toMatchObject({ transactions: 2, from: "2026-12-23", to: "2026-12-24", showsReferences: true });
    expect(result.entries).toEqual([
      { references: [A], codes: ["FSABCDEF"], paise: 150000, date: "2026-12-23" },
      { references: [B], codes: [], paise: -50000, date: "2026-12-24" },
    ]);
  });

  it("reads a PDF table whose narration wraps, with zeros in front of the number", () => {
    const lines = page(
      [30, 100, "Date"], [80, 100, "Narration"], [250, 100, "Chq./Ref.No."], [350, 100, "Withdrawal Amt."], [430, 100, "Deposit Amt."], [510, 100, "Closing Balance"],
      [30, 120, "23/12/26"], [80, 120, "UPI-ASHA RAO-ASHA@OKAXIS-"], [250, 120, `0000${A}`], [450, 120, "500.00"], [520, 120, "9,500.00"],
      [80, 130, `UTIB0000001-${A}-FSABCDEF`],
      [30, 150, "24/12/26"], [80, 150, "UPI-SHOP"], [250, 150, `0000${B}`], [370, 150, "500.00"], [520, 150, "9,000.00"]
    );
    expect(readStatement(lines, [A, B]).entries).toEqual([
      { references: [A], codes: ["FSABCDEF"], paise: 50000, date: "2026-12-23" },
      { references: [B], codes: [], paise: -50000, date: "2026-12-24" },
    ]);
  });

  it("reads a UPI app's list", () => {
    const lines = page(
      [30, 100, "Date"], [150, 100, "Transaction Details"], [400, 100, "Type"], [480, 100, "Amount"],
      [30, 120, "Dec 23, 2026"], [150, 120, "Received from Asha"], [400, 120, "CREDIT"], [480, 120, "₹500"],
      [30, 130, "10:15 am"], [150, 130, "Transaction ID T2612231015"], [150, 140, `UTR No. ${A}`],
      [30, 160, "Dec 24, 2026"], [150, 160, "Paid to Shop"], [400, 160, "DEBIT"], [480, 160, "₹500"], [150, 170, `UTR No. ${B}`]
    );
    expect(readStatement(lines, [A, B]).entries).toEqual([
      { references: [A], codes: [], paise: 50000, date: "2026-12-23" },
      { references: [B], codes: [], paise: -50000, date: "2026-12-24" },
    ]);
  });

  it("reads an Excel file with real dates and shared text", async () => {
    const cell = (r: string, v: string, extra = "") => `<c r="${r}"${extra}><v>${v}</v></c>`;
    const text = ["Date", "Details", "Credit", "Debit", `UPI ${A}`];
    const sheet = `<worksheet><sheetData><row>${["A1", "B1", "C1", "D1"].map((r, i) => cell(r, String(i), ' t="s"')).join("")}</row>
      <row>${cell("A2", "46379.5", ' s="1"')}${cell("B2", "4", ' t="s"')}${cell("C2", "500")}</row></sheetData></worksheet>`;
    const bytes = zipSync({
      "xl/worksheets/sheet1.xml": strToU8(sheet),
      "xl/sharedStrings.xml": strToU8(`<sst>${text.map((t) => `<si><t>${t}</t></si>`).join("")}</sst>`),
      "xl/styles.xml": strToU8(`<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`),
    });
    expect(readStatement(await readXlsx(bytes), [A]).entries).toEqual([
      { references: [A], codes: [], paise: 50000, date: "2026-12-23" },
    ]);
  });

  it("keeps everyone else's payments on the device", () => {
    const csv = `Date,Details,Credit,Debit\n23/12/2026,UPI ${A} RENT,9000.00,\n24/12/2026,UPI ${B},500.00,`;
    expect(readStatement(readDelimited(csv), [B]).entries).toEqual([
      { references: [B], codes: [], paise: 50000, date: "2026-12-24" },
    ]);
  });

  it("does not guess when the direction, amount or place of a number is not clear", () => {
    const noDirection = `Date,Details,Amount\n23/12/2026,UPI ${A},500.00`;
    expect(readStatement(readDelimited(noDirection), [A]).entries[0].paise).toBeNull();
    const outside = `Search result ${A}\nDate,Details,Credit,Debit\n23/12/2026,UPI ${B},500.00,`;
    expect(readStatement(readDelimited(outside), [A]).entries).toEqual([
      { references: [A], codes: [], paise: null, date: null },
    ]);
  });

  it("notices a bank that leaves the numbers out", () => {
    const csv = `Date,Details,Credit,Debit\n23/12/2026,UPI ASHA,500.00,\n24/12/2026,UPI RAVI,500.00,`;
    expect(readStatement(readDelimited(csv), [A]).showsReferences).toBe(false);
  });

  it("finds the number in a pasted message, but never picks between two", () => {
    expect(readUpiReference(`Paid ₹500. UTR: ${A}. 23 Dec 2026`)).toBe(A);
    expect(readUpiReference("6358 1234 5678")).toBe(A);
    expect(readUpiReference(`${A} or ${B}`)).toBeNull();
    expect(readUpiReference("9876543210")).toBeNull();
  });
});
