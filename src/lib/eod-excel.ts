import * as xlsx from "xlsx";
import type { EodPdfInput } from "./eod-pdf";

/**
 * Generates an Excel (.xlsx) buffer for the End of Day (EOD) Financial Report.
 */
export function generateEodExcelBuffer(input: EodPdfInput): Buffer {
  const wb = xlsx.utils.book_new();

  const varianceLabel = (v: number) =>
    Math.abs(v) < 0.01 ? "Balanced (0.00)" : v < 0 ? `Shortage (${v.toFixed(2)})` : `Overage (+${v.toFixed(2)})`;

  const summaryRows: (string | number)[][] = [
    ["END OF DAY (EOD) FINANCIAL REPORT"],
    ["Organization", input.organizationName],
    ["Location", input.locationName],
    ["Date", input.date],
    ["Generated At", new Date().toLocaleString("en-IN")],
    [],
    ["Metric", "Amount (INR)", "Status / Notes"],
    ["Opening Cash Float", Number(input.openingCash || 0), ""],
    ["Physical Cash Counted", Number(input.actualDeclaredCash || 0), ""],
    ["Declared UPI / Digital", Number(input.declaredUpi || 0), ""],
    ["Cash Expenses (Spot / Petty)", Number(input.cashExpenses || 0), ""],
    ["UPI Expenses (Spot / Petty)", Number(input.upiExpenses || 0), ""],
    ["Net Calculated Sales", Number(input.netCalculatedSales || 0), ""],
    ["System Sales (POS / TMBill)", Number(input.totalSystemSales || 0), ""],
    ["Cash Variance", Number(input.cashVariance || 0), varianceLabel(input.cashVariance)],
    ["UPI Variance", Number(input.upiVariance || 0), varianceLabel(input.upiVariance)],
    ["Overall EOD Variance", Number(input.overallVariance || 0), varianceLabel(input.overallVariance)],
  ];

  const summarySheet = xlsx.utils.aoa_to_sheet(summaryRows);
  summarySheet["!cols"] = [{ wch: 30 }, { wch: 18 }, { wch: 24 }];
  xlsx.utils.book_append_sheet(wb, summarySheet, "EOD Summary");

  const denoms = (input.denominations || []).filter((d) => d.count > 0);
  const denomRows: (string | number)[][] = [
    ["Denomination (INR)", "Count", "Subtotal (INR)"],
    ...denoms.map((d) => [d.denomination, d.count, d.denomination * d.count]),
  ];
  const totalCash = denoms.reduce((sum, d) => sum + d.denomination * d.count, 0);
  denomRows.push(["Total Physical Cash", "", totalCash]);

  const denomSheet = xlsx.utils.aoa_to_sheet(denomRows);
  denomSheet["!cols"] = [{ wch: 22 }, { wch: 12 }, { wch: 18 }];
  xlsx.utils.book_append_sheet(wb, denomSheet, "Cash Denominations");

  const out = xlsx.write(wb, { type: "buffer", bookType: "xlsx" });
  return Buffer.from(out);
}
