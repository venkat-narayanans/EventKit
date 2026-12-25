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

  it("reads one column that has both directions, with a balance", () => {
    const lines = page(
      [30, 100, "Date"], [90, 100, "Narration"], [280, 100, "Chq/Ref No"], [360, 100, "Withdrawal (Dr) / Deposit (Cr)"], [520, 100, "Balance"],
      [30, 120, "23-12-2026"], [90, 120, `UPI/ASHA/${A}/FSABCDEF`], [420, 120, "500.00(Cr)"], [515, 120, "9,500.00(Cr)"],
      [30, 140, "24-12-2026"], [90, 140, `UPI/SHOP/${B}/PAY`], [420, 140, "500.00(Dr)"], [515, 140, "9,000.00(Cr)"]
    );
    expect(readStatement(lines, [A, B]).entries.map((e) => e.paise)).toEqual([50000, -50000]);
  });

  it("uses the balance when the header cannot be read, and only when the whole file agrees", () => {
    const row = (y: number, date: string, ref: string, amount: string, balance: string): Array<[number, number, string]> => [
      [30, y, date], [90, y, `UPI/${ref}`], [400, y, amount], [500, y, balance],
    ];
    const oldestFirst = [
      ...row(120, "22/12/2026", "635800000001", "100.00", "9,000.00"),
      ...row(140, "23/12/2026", A, "500.00", "9,500.00"),
      ...row(160, "24/12/2026", B, "750.00", "8,750.00"),
    ];
    expect(readStatement(page(...oldestFirst), [A, B]).entries.map((e) => e.paise)).toEqual([50000, -75000]);
    // Two equal amounts fit both orders, so nothing is decided.
    const both = [...row(120, "23/12/2026", A, "500.00", "9,000.00"), ...row(140, "24/12/2026", B, "500.00", "8,500.00")];
    expect(readStatement(page(...both), [A, B]).entries.map((e) => e.paise)).toEqual([null, null]);
    const broken = [...oldestFirst, ...row(180, "24/12/2026", "635800000009", "1.00", "77.00")];
    expect(readStatement(page(...broken), [A]).entries[0].paise).toBeNull();
  });

  it("finds the year of short dates, also around New Year", () => {
    const list = (title: string) =>
      page([30, 60, title], [30, 120, "23 Dec"], [150, 120, "Received from Asha"], [480, 120, "+ Rs.500"], [150, 130, `UPI Ref No: ${A}`]);
    expect(readStatement(list("1 DEC'25 - 24 DEC'25"), [A]).entries).toEqual([
      { references: [A], codes: [], paise: 50000, date: "2025-12-23" },
    ]);
    expect(readStatement(list("20 Dec 2025 - 10 Jan 2026"), [A]).entries[0].date).toBe("2025-12-23");
    expect(readStatement(list("Statement"), [A]).entries[0].date).toBeNull();
  });

  it("does not mix totals into the last payment, and follows a payment over the page", () => {
    const head: Array<[number, number, string]> = [[30, 100, "Date"], [90, 100, "Details"], [400, 100, "Debit"], [460, 100, "Credit"], [530, 100, "Balance"]];
    const first = page(...head, [30, 120, "23/12/2026"], [90, 120, "UPI/CR/ASHA"], [460, 120, "500.00"], [530, 120, "9,500.00"], [400, 780, "10.00"], [460, 780, "500.00"]);
    const second = page([90, 40, `${A}/FSABCDEF`], ...head, [30, 120, "24/12/2026"], [90, 120, `UPI/${B}`], [460, 120, "500.00"], [530, 120, "10,000.00"], [90, 160, "Total"], [400, 160, "10.00"], [460, 160, "1,000.00"]);
    expect(readStatement([...first, ...second], [A, B]).entries).toEqual([
      { references: [A], codes: ["FSABCDEF"], paise: 50000, date: "2026-12-23" },
      { references: [B], codes: [], paise: 50000, date: "2026-12-24" },
    ]);
  });

  it("joins a number that a narrow column cuts in two", () => {
    const lines = page(
      [30, 100, "Txn Date"], [90, 100, "Description"], [400, 100, "Debit"], [460, 100, "Credit"], [530, 100, "Balance"],
      [30, 120, "23 Dec 2026"], [90, 120, `UPI/CR/${A.slice(0, 7)}`], [460, 120, "500.00"], [530, 120, "9,500.00"],
      [90, 130, `${A.slice(7)}/ASHA/FSABCDEF`]
    );
    expect(readStatement(lines, [A]).entries).toEqual([{ references: [A], codes: ["FSABCDEF"], paise: 50000, date: "2026-12-23" }]);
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

describe("numbers that are not the payment's own", () => {
  const row = (narration: string) =>
    readDelimited(`Date,Narration,Debit,Credit,Balance\n24/12/2026,${narration},,500.00,1500.00`);

  it("does not take a phone number in a UPI ID for a payment number", () => {
    const lines = row(`UPI-ASHA-919876543210@waicici-ICIC0001-${A}-fees`);
    expect(readStatement(lines, ["919876543210"]).entries).toEqual([]);
    expect(readStatement(lines, ["919876543210", A]).entries[0].references).toEqual([A]);
  });

  it("does not confirm an account number that stands next to the real one", () => {
    const lines = row(`UPI/919876543210/ASHA/${A}/fees`);
    expect(readStatement(lines, ["919876543210"]).entries).toMatchObject([{ paise: null }]);
    expect(readStatement(lines, [A]).entries).toMatchObject([{ references: [A], paise: 50000 }]);
  });
});

describe("the layouts of Indian banks and apps", () => {
  const layouts: Record<string, string> = {
    HDFC: `Statement From : 20/12/2026 To : 24/12/2026\nDate,Narration,Value Dat,Debit Amount,Credit Amount,Chq/Ref Number,Closing Balance\n24/12/26,UPI-ASHA RAO-ASHA@OKHDFCBANK-HDFC0000001-${A}-FEES,24/12/26,0.00,500.00,0000${A},10500.00`,
    SBI: `Txn Date\tValue Date\tDescription\tRef No./Cheque No.\tDebit\tCredit\tBalance\n24 Dec 2026\t24 Dec 2026\tBY TRANSFER-UPI/CR/${A}/ASHA RAO/HDFC/asha@okhd/UPI--\tTRANSFER FROM 4897691162092\t \t500.00\t10,500.00`,
    ICICI: `S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount(INR),Deposit Amount(INR),Balance(INR)\n1,24/12/2026,24/12/2026,-,UPI/${A}/Fees/asha@okicici/State Bank Of I/ICI123abc/,0,500,10500`,
    Axis: `Tran Date,CHQNO,PARTICULARS,DR,CR,BAL,SOL\n24-12-2026,-,UPI/P2A/${A}/ASHA RAO/HDFC BANK/Fees, ,500.00,10500.00,123`,
    Kotak: `Sl. No.,Transaction Date,Value Date,Description,Chq / Ref No.,Amount,Dr / Cr,Balance,Dr / Cr\n1,24-12-2026 10:11:12,24-12-2026,UPI/ASHA RAO/${A}/Fees,UPI-635800000001,500.00,CR,"10,500.00",CR`,
    Canara: `Txn Date,Value Date,Cheque No.,Description,Branch Code,Debit,Credit,Balance\n24-12-2026 10:11:12,24 Dec 2026,,UPI/CR/${A}/ASHA/HDFC/**HA@OKHDFC/Fees//24/12/2026 10:11:12,33,,500.00,"10,500.00"`,
    Union: `Date,Tran Id,Remarks,Amount(Rs.),Balance(Rs.)\n24/12/2026,S12345,UPIAR/${A}/CR/ASHA/HDFC/asha@ok,500.0 (Cr),10500.0 (Cr)`,
    Baroda: `DATE,NARRATION,CHQ.NO.,WITHDRAWAL (DR),DEPOSIT (CR),BALANCE (INR)\n24-12-26,UPI/${A}/10:11:12/UPI/asha@okhdfc/Fees,,,500.00,10500.00 Cr`,
    Indian: `Date,Transaction Details,Debits,Credits,Balance\n24 Dec 2026,HDFC BANK/${A}/ASHA RAO /BRANCH : ATM, - ,INR 500.00,INR 10500.00`,
    IDFC: `Transaction Date,Value Date,Particulars,Cheque No.,Debit,Credit,Balance\n24-Dec-2026,24-Dec-2026,UPI/MOB/${A}/Fees,,,500.00,10500.00`,
    PhonePe: `Date,Time,Transaction Details,Other Details,Transaction ID,UTR,Account,Type,Amount\n"Dec 24, 2026",10:11 am,Received from ASHA,,T2612241011,${A},XX1234,CREDIT,INR 500.00`,
    Paytm: `Date,Time,Transaction Details,Other Transaction Details (UPI ID or A/c No),Your Account,Amount,UPI Ref No.,Order ID,Remarks\n24/12/2026,10:11:12,Received from Asha,asha@okhdfc,SBI - 12,+500.00,${A},,Fees`,
  };
  it.each(Object.entries(layouts))("reads %s", (_name, csv) => {
    const result = readStatement(readDelimited(csv), [A]);
    expect(result.entries).toEqual([{ references: [A], codes: [], paise: 50000, date: "2026-12-24" }]);
    expect(result.showsReferences).toBe(true);
  });
});
