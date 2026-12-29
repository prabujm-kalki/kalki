import { describe, expect, it } from "vitest";
import {
  detectHeaderRowIndex,
  extractMappedBankLines,
  normalizeBankDate,
  parseBankAmount,
  parsePastedBankCsv,
  suggestBankColumnMapping,
} from "./bank-statement-parser";

describe("bank-statement-parser", () => {
  it("normalizes ISO, DD/MM/YYYY, DD-MMM-YYYY, and Excel serial dates", () => {
    expect(normalizeBankDate("2026-12-28")).toBe("2026-12-28");
    expect(normalizeBankDate("28/12/2026")).toBe("2026-12-28");
    expect(normalizeBankDate("28-Dec-2026")).toBe("2026-12-28");
    expect(normalizeBankDate(46384)).toBe("2026-12-28");
    expect(normalizeBankDate("YYYY-MM-DD")).toBeNull();
  });

  it("parses formatted currency strings and parenthesized negatives", () => {
    expect(parseBankAmount("₹ 4,500.50")).toBe(4500.5);
    expect(parseBankAmount("(1,200.00)")).toBe(-1200);
    expect(parseBankAmount("-")).toBe(0);
  });

  it("detects header row past bank metadata banners and auto-maps columns", () => {
    const rows = [
      ["HDFC Bank Statement"],
      ["Account No: 1234567890"],
      [],
      ["Txn Date", "Narration", "Chq / Ref No", "Withdrawal Amt", "Deposit Amt", "Closing Balance"],
      ["28/12/2026", "NEFT Vendor", "UTR001", "4,500.00", "", "50,000.00"],
      ["29/12/2026", "Customer UPI", "UTR002", "", "12,000.00", "62,000.00"],
    ];

    const headerIdx = detectHeaderRowIndex(rows);
    expect(headerIdx).toBe(3);

    const mapping = suggestBankColumnMapping(rows[headerIdx]);
    expect(mapping.amountMode).toBe("SEPARATE");
    expect(mapping.dateCol).toBe("0");
    expect(mapping.descriptionCol).toBe("1");
    expect(mapping.referenceCol).toBe("2");
    expect(mapping.debitCol).toBe("3");
    expect(mapping.creditCol).toBe("4");

    const extracted = extractMappedBankLines(rows.slice(headerIdx + 1), mapping);
    expect(extracted.lines).toEqual([
      {
        txDate: "2026-12-28",
        description: "NEFT Vendor",
        referenceNo: "UTR001",
        debit: 4500,
        credit: 0,
      },
      {
        txDate: "2026-12-29",
        description: "Customer UPI",
        referenceNo: "UTR002",
        debit: 0,
        credit: 12000,
      },
    ]);
  });

  it("skips header rows when parsing pasted CSV/TSV lines", () => {
    const text = `YYYY-MM-DD, Description, ReferenceNo, Debit, Credit
2026-12-28, Vendor NEFT, UTR001, 4500, 0
28/12/2026\tCustomer UPI\tUTR002\t0\t12500`;
    const res = parsePastedBankCsv(text);
    expect(res.skippedCount).toBe(1);
    expect(res.lines).toHaveLength(2);
    expect(res.lines[0].debit).toBe(4500);
    expect(res.lines[1].credit).toBe(12500);
  });
});
