export type BankAmountMode = "SEPARATE" | "SINGLE";

export interface BankColumnMapping {
  dateCol: string;
  descriptionCol: string;
  referenceCol: string;
  amountMode: BankAmountMode;
  debitCol: string;
  creditCol: string;
  amountCol: string;
  typeCol: string;
}

export interface ParsedBankLine {
  txDate: string;
  description: string;
  referenceNo?: string;
  debit: number;
  credit: number;
}

const MONTH_MAP: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

const HEADER_KEYWORDS = [
  "date",
  "txn",
  "value",
  "narration",
  "description",
  "particular",
  "remark",
  "debit",
  "withdrawal",
  "credit",
  "deposit",
  "amount",
  "balance",
  "ref",
  "utr",
  "cheque",
  "chq",
];

/**
 * Scans the first 30 rows of a spreadsheet to locate the table header row,
 * skipping bank metadata banners (account number, branch, period, etc.).
 */
export function detectHeaderRowIndex(rows: unknown[][]): number {
  const scanLimit = Math.min(rows.length, 30);
  let bestIdx = 0;
  let bestScore = 0;

  for (let i = 0; i < scanLimit; i++) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const nonEmpty = row.map((c) => String(c ?? "").trim()).filter(Boolean);
    if (nonEmpty.length < 3) continue;

    let score = 0;
    for (const cell of nonEmpty) {
      const lower = cell.toLowerCase();
      if (HEADER_KEYWORDS.some((kw) => lower.includes(kw))) {
        score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestScore >= 2 ? bestIdx : 0;
}

/**
 * Fuzzy-matches bank statement column headers to Kalki's expected fields.
 */
export function suggestBankColumnMapping(headers: string[]): BankColumnMapping {
  const lowerHeaders = headers.map((h) => h.toLowerCase().trim());

  const findCol = (patterns: string[], exclude: string[] = []): string => {
    const idx = lowerHeaders.findIndex(
      (h) =>
        patterns.some((p) => h.includes(p)) &&
        !exclude.some((ex) => h.includes(ex)),
    );
    return idx !== -1 ? String(idx) : "";
  };

  const dateCol = findCol(
    ["txn date", "tx date", "transaction date", "posting date", "date", "value dt"],
    ["update"],
  );
  const descriptionCol = findCol([
    "narration",
    "description",
    "particulars",
    "transaction remarks",
    "remarks",
    "details",
  ]);
  const referenceCol = findCol([
    "utr",
    "ref no",
    "reference",
    "chq",
    "cheque",
    "tran id",
    "ref",
  ]);
  const debitCol = findCol(
    ["debit", "withdrawal", "dr amt", "dr.", "paid out"],
    ["credit", "card"],
  );
  const creditCol = findCol(
    ["credit", "deposit", "cr amt", "cr.", "paid in"],
    ["debit", "card"],
  );
  const amountCol = findCol(["amount", "amt"], ["balance", "total"]);
  const typeCol = findCol(["dr/cr", "cr/dr", "type", "d/c"]);

  const amountMode: BankAmountMode =
    debitCol || creditCol ? "SEPARATE" : amountCol ? "SINGLE" : "SEPARATE";

  return {
    dateCol,
    descriptionCol,
    referenceCol,
    amountMode,
    debitCol,
    creditCol,
    amountCol,
    typeCol,
  };
}

/**
 * Normalizes Excel serial dates, DD/MM/YYYY, DD-MMM-YYYY, and ISO dates to YYYY-MM-DD.
 */
export function normalizeBankDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }

  if (typeof raw === "number" && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    const utcMs = Date.UTC(1899, 11, 30) + Math.floor(raw) * 86400000;
    return new Date(utcMs).toISOString().slice(0, 10);
  }

  const s = String(raw).trim();
  if (!s) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return formatValidatedDate(Number(y), Number(m), Number(d));
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s|$)/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    let y = Number(dmyMatch[3]);
    if (y < 100) y += 2000;
    return formatValidatedDate(y, m, d);
  }

  // DD-MMM-YYYY or DD MMM YYYY (e.g. 28-Dec-2026)
  const mmmMatch = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{2,4})/);
  if (mmmMatch) {
    const d = Number(mmmMatch[1]);
    const monthStr = MONTH_MAP[mmmMatch[2].toLowerCase()];
    let y = Number(mmmMatch[3]);
    if (y < 100) y += 2000;
    if (monthStr) {
      return formatValidatedDate(y, Number(monthStr), d);
    }
  }

  return null;
}

function formatValidatedDate(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Parses currency strings like "₹ 4,500.00", "(1,200.50)", or numbers into a finite number.
 */
export function parseBankAmount(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;

  let s = String(raw).trim();
  if (!s || s === "-" || s === "--") return 0;

  let negative = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negative = true;
    s = s.slice(1, -1);
  }

  s = s.replace(/[₹$,\s]|rs\.?|inr/gi, "").replace(/\b(dr|cr)\b/gi, "");
  const num = Number(s);
  if (!Number.isFinite(num)) return 0;
  return negative ? -Math.abs(num) : num;
}

/**
 * Extracts normalized statement lines from spreadsheet rows using the user's column mapping.
 */
export function extractMappedBankLines(
  dataRows: unknown[][],
  mapping: BankColumnMapping,
): { lines: ParsedBankLine[]; skippedCount: number } {
  const dateIdx = mapping.dateCol !== "" ? Number(mapping.dateCol) : -1;
  const descIdx = mapping.descriptionCol !== "" ? Number(mapping.descriptionCol) : -1;
  const refIdx = mapping.referenceCol !== "" ? Number(mapping.referenceCol) : -1;
  const debitIdx = mapping.debitCol !== "" ? Number(mapping.debitCol) : -1;
  const creditIdx = mapping.creditCol !== "" ? Number(mapping.creditCol) : -1;
  const amountIdx = mapping.amountCol !== "" ? Number(mapping.amountCol) : -1;
  const typeIdx = mapping.typeCol !== "" ? Number(mapping.typeCol) : -1;

  const lines: ParsedBankLine[] = [];
  let skippedCount = 0;

  for (const row of dataRows) {
    if (!Array.isArray(row) || row.every((c) => c === null || c === undefined || String(c).trim() === "")) {
      continue;
    }

    const txDate = dateIdx >= 0 ? normalizeBankDate(row[dateIdx]) : null;
    if (!txDate) {
      skippedCount++;
      continue;
    }

    const description =
      descIdx >= 0 ? String(row[descIdx] ?? "").trim() || "Bank Transaction" : "Bank Transaction";
    const referenceNo =
      refIdx >= 0 ? String(row[refIdx] ?? "").trim() || undefined : undefined;

    let debit = 0;
    let credit = 0;

    if (mapping.amountMode === "SEPARATE") {
      debit = debitIdx >= 0 ? Math.abs(parseBankAmount(row[debitIdx])) : 0;
      credit = creditIdx >= 0 ? Math.abs(parseBankAmount(row[creditIdx])) : 0;
    } else if (amountIdx >= 0) {
      const rawAmt = parseBankAmount(row[amountIdx]);
      const typeVal = typeIdx >= 0 ? String(row[typeIdx] ?? "").trim().toLowerCase() : "";
      if (typeVal.includes("cr") || typeVal.includes("deposit")) {
        credit = Math.abs(rawAmt);
      } else if (typeVal.includes("dr") || typeVal.includes("debit") || typeVal.includes("withdraw")) {
        debit = Math.abs(rawAmt);
      } else if (rawAmt < 0) {
        debit = Math.abs(rawAmt);
      } else {
        credit = rawAmt;
      }
    }

    if (debit === 0 && credit === 0) {
      skippedCount++;
      continue;
    }

    lines.push({
      txDate,
      description,
      referenceNo,
      debit: Number(debit.toFixed(2)),
      credit: Number(credit.toFixed(2)),
    });
  }

  return { lines, skippedCount };
}

/**
 * Parses pasted CSV or tab-separated lines, automatically skipping header rows.
 */
export function parsePastedBankCsv(text: string): {
  lines: ParsedBankLine[];
  skippedCount: number;
} {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .map((r) => r.trim())
    .filter(Boolean);

  const lines: ParsedBankLine[] = [];
  let skippedCount = 0;

  for (const row of rows) {
    const delimiter = row.includes("\t") ? "\t" : ",";
    const parts = row.split(delimiter).map((s) => s.trim());
    const txDate = normalizeBankDate(parts[0]);
    if (!txDate) {
      skippedCount++;
      continue;
    }

    const description = parts[1] || "Bank Transaction";
    const referenceNo = parts[2] || undefined;
    const debit = Math.abs(parseBankAmount(parts[3]));
    const credit = Math.abs(parseBankAmount(parts[4]));

    if (debit === 0 && credit === 0) {
      skippedCount++;
      continue;
    }

    lines.push({
      txDate,
      description,
      referenceNo,
      debit: Number(debit.toFixed(2)),
      credit: Number(credit.toFixed(2)),
    });
  }

  return { lines, skippedCount };
}
