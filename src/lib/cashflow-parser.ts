import type {
  CashflowAnalytics,
  CashflowCategory,
  CashflowCategorySummary,
  CashflowMonthSummary,
  CashflowTransaction,
} from "./types";

export const ALL_CASHFLOW_CATEGORIES: CashflowCategory[] = [
  "Income",
  "Housing",
  "Groceries",
  "Dining",
  "Transport",
  "Utilities",
  "Health",
  "Subscriptions",
  "Shopping",
  "Investing",
  "Transfers",
  "Other",
];

const ESSENTIAL_CATEGORIES = new Set<CashflowCategory>([
  "Housing",
  "Groceries",
  "Utilities",
  "Health",
  "Transport",
]);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export interface ParsedBankRow {
  bookedDate: string; // YYYY-MM-DD
  description: string;
  merchant: string | null;
  amountEur: number;
  category: CashflowCategory;
  isEssential: boolean;
  isRecurring: boolean;
  sourceBank: string;
}

export interface BankCsvParseResult {
  detectedBank: string;
  rows: ParsedBankRow[];
  skippedRows: number;
  warnings: string[];
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

export function parseEuropeanNumber(raw: string): number | null {
  let cleaned = raw.replace(/[€$\s\u00A0]/g, "").trim();
  if (!cleaned) return null;

  // Handle parentheses negative format e.g. (45,20)
  let neg = false;
  if (cleaned.startsWith("(") && cleaned.endsWith(")")) {
    neg = true;
    cleaned = cleaned.slice(1, -1);
  }
  if (cleaned.startsWith("-")) {
    neg = true;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith("+")) {
    cleaned = cleaned.slice(1);
  }

  const hasComma = cleaned.includes(",");
  const hasDot = cleaned.includes(".");
  if (hasComma && hasDot) {
    // Whichever appears last is decimal separator
    if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
      cleaned = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      cleaned = cleaned.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = cleaned.split(",");
    if (parts.length === 2 && parts[1].length <= 2) {
      cleaned = `${parts[0]}.${parts[1]}`;
    } else {
      cleaned = cleaned.replace(/,/g, "");
    }
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return neg ? -Math.abs(num) : num;
}

export function parseBankDate(raw: string): string | null {
  const s = raw.trim().replace(/^"+|"+$/g, "");
  if (!s) return null;

  // YYYY-MM-DD (optionally with timestamp)
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, "0");
    const d = isoMatch[3].padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY (Portugal standard)
  const ptMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (ptMatch) {
    const d = ptMatch[1].padStart(2, "0");
    const m = ptMatch[2].padStart(2, "0");
    const y = ptMatch[3];
    return `${y}-${m}-${d}`;
  }

  return null;
}

export function heuristicCategorizeTransaction(
  description: string,
  amountEur: number
): {
  category: CashflowCategory;
  isEssential: boolean;
  isRecurring: boolean;
  merchant: string | null;
} {
  const d = description.toLowerCase();

  if (/trading\s*212|t212|interactive\s*brokers|ibkr|degiro|xtb|etoro|aforro|certificados/i.test(d)) {
    return { category: "Investing", isEssential: false, isRecurring: true, merchant: "Broker / Investing" };
  }
  if (/sal[aá]rio|vencimento|ordenado|payroll|remunera[cç][aã]o|freelance|reembolso\s*irs/i.test(d)) {
    return { category: "Income", isEssential: false, isRecurring: true, merchant: "Salary / Income" };
  }
  if (/renda|aluguer|hipoteca|cr[eé]dito\s*habita|condom[ií]nio|imi\b|senhorio|rent\b/i.test(d)) {
    return { category: "Housing", isEssential: true, isRecurring: true, merchant: "Housing" };
  }
  if (
    /continente|pingo\s*doce|lidl|mercadona|aldi|auchan|intermarch[eê]|minipre[cç]o|el\s*corte\s*ingl[eê]s\s*super|supermercado|celeiro/i.test(
      d
    )
  ) {
    return { category: "Groceries", isEssential: true, isRecurring: false, merchant: extractCleanMerchant(description) };
  }
  if (/edp\b|galp\s*energ|endesa|iberdrola|goldenergy|epal|aguas|[aá]guas|meo\b|nos\b|vodafone|digi\b|nowo/i.test(d)) {
    return { category: "Utilities", isEssential: true, isRecurring: true, merchant: extractCleanMerchant(description) };
  }
  if (/farm[aá]cia|cuf\b|luz\s*sa[uú]de|hospital|cl[ií]nica|m[eé]dis|multicare|dentista|sa[uú]de|well'?s/i.test(d)) {
    return { category: "Health", isEssential: true, isRecurring: false, merchant: extractCleanMerchant(description) };
  }
  if (/via\s*verde|galp\b|repsol|bp\b|prio\b|cepsa|cp\b|comboios|metro|carris|stcp|navegante|uber(?!\s*eats)|bolt(?!\s*food)|emels|estacionamento|combust/i.test(d)) {
    return { category: "Transport", isEssential: true, isRecurring: false, merchant: extractCleanMerchant(description) };
  }
  if (/uber\s*eats|glovo|bolt\s*food|restaurante|caf[eé]|pastelaria|padaria|mcdonald|burger|starbucks|sushi|pizza|tasca|bar\b/i.test(d)) {
    return { category: "Dining", isEssential: false, isRecurring: false, merchant: extractCleanMerchant(description) };
  }
  if (/netflix|spotify|apple\.com\/bill|icloud|google\s*one|youtube|prime\s*video|disney|chatgpt|openai|claude|github|gin[aá]sio|fitness\s*hut|holmes\s*place|solinca/i.test(d)) {
    return { category: "Subscriptions", isEssential: false, isRecurring: true, merchant: extractCleanMerchant(description) };
  }
  if (/amazon|worten|fnac|ikea|zara|decathlon|leroy\s*merlin|primark|bershka|pull&bear|h&m/i.test(d)) {
    return { category: "Shopping", isEssential: false, isRecurring: false, merchant: extractCleanMerchant(description) };
  }
  if (/mb\s*way|mbway|transfer[eê]ncia|revolut\s*top|top-up|poupan[cç]a|conta\s*ordem/i.test(d)) {
    return {
      category: amountEur > 0 ? "Income" : "Transfers",
      isEssential: false,
      isRecurring: false,
      merchant: extractCleanMerchant(description),
    };
  }

  if (amountEur > 0) {
    return {
      category: "Income",
      isEssential: false,
      isRecurring: false,
      merchant: extractCleanMerchant(description),
    };
  }

  return {
    category: "Other",
    isEssential: false,
    isRecurring: false,
    merchant: extractCleanMerchant(description),
  };
}

function extractCleanMerchant(description: string): string {
  const cleaned = description
    .replace(/\b(?:COMPRA|PAGAMENTO|TRF|MB\s*WAY|DEB\s*DIR|DD|POS|CARD)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || description).slice(0, 40);
}

/**
 * Parses Portuguese & European bank CSV exports (ActivoBank, Millennium BCP, CGD, Revolut, Moey, Generic).
 */
export function parseBankCsv(rawText: string, bankHint?: string): BankCsvParseResult {
  const cleanedText = rawText.replace(/^\uFEFF/, "").trim();
  const lines = cleanedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      detectedBank: bankHint || "Generic CSV",
      rows: [],
      skippedRows: 0,
      warnings: ["CSV must contain a header row and at least one transaction row."],
    };
  }

  // Locate actual header line (Portuguese banks like ActivoBank/Millennium/CGD often have 2-8 metadata lines above the header)
  let headerIdx = 0;
  let delimiter = ",";

  for (let i = 0; i < Math.min(lines.length, 15); i++) {
    const semiCount = (lines[i].match(/;/g) || []).length;
    const commaCount = (lines[i].match(/,/g) || []).length;
    const candDelim = semiCount > commaCount ? ";" : ",";
    const cols = splitDelimitedLine(lines[i], candDelim).map((c) => c.toLowerCase());
    const hasDate = cols.some((c) => /data|date|started|completed|mov/.test(c));
    const hasAmount = cols.some((c) => /montante|valor|amount|d[eé]bito|cr[eé]dito|import/.test(c));
    if (hasDate && hasAmount) {
      headerIdx = i;
      delimiter = candDelim;
      break;
    }
  }

  const headerCols = splitDelimitedLine(lines[headerIdx], delimiter).map((c) =>
    c.toLowerCase().trim()
  );

  // Auto-detect bank
  const fullHeaderStr = headerCols.join(" | ");
  const sampleTop = lines.slice(0, Math.min(5, lines.length)).join(" ").toLowerCase();
  let detectedBank = bankHint || "Generic CSV";
  if (!bankHint) {
    if (fullHeaderStr.includes("started date") && fullHeaderStr.includes("product")) {
      detectedBank = "Revolut";
    } else if (sampleTop.includes("activobank")) {
      detectedBank = "ActivoBank";
    } else if (sampleTop.includes("millennium")) {
      detectedBank = "Millennium BCP";
    } else if (sampleTop.includes("caixa geral") || sampleTop.includes("cgd")) {
      detectedBank = "CGD";
    } else if (sampleTop.includes("moey")) {
      detectedBank = "Moey";
    } else if (delimiter === ";" && fullHeaderStr.includes("data")) {
      detectedBank = "Portuguese Bank CSV";
    }
  }

  const findCol = (patterns: RegExp[]): number => {
    for (const pat of patterns) {
      const idx = headerCols.findIndex((h) => pat.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const dateCol = findCol([/^data\s*mov/, /^started\s*date/, /^completed\s*date/, /^data\s*lan/, /^data$/, /date/, /data/]);
  const descCol = findCol([/^descri[cç][aã]o$/, /^descritivo$/, /^description$/, /^movimento$/, /descri/, /merchant/, /detalhe/]);
  const amountCol = findCol([/^amount$/, /^montante$/, /^valor$/, /^import[aâ]ncia$/, /amount/, /montante/, /valor/]);
  const debitCol = findCol([/^d[eé]bito$/, /d[eé]bito/, /debit/]);
  const creditCol = findCol([/^cr[eé]dito$/, /cr[eé]dito/, /credit/]);
  const stateCol = findCol([/^state$/, /^estado$/]);

  const warnings: string[] = [];
  if (dateCol === -1 || (amountCol === -1 && debitCol === -1 && creditCol === -1)) {
    return {
      detectedBank,
      rows: [],
      skippedRows: lines.length - 1,
      warnings: [
        "Could not locate required Date and Amount/Debit/Credit columns. Check your bank CSV headers.",
      ],
    };
  }

  const rows: ParsedBankRow[] = [];
  let skippedRows = 0;

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitDelimitedLine(lines[i], delimiter);
    if (cols.length < 2) {
      skippedRows += 1;
      continue;
    }

    // Skip reverted/pending Revolut rows
    if (stateCol !== -1) {
      const st = (cols[stateCol] || "").toLowerCase();
      if (st && /revert|failed|declined|cancel/.test(st)) {
        skippedRows += 1;
        continue;
      }
    }

    const bookedDate = parseBankDate(cols[dateCol] || "");
    if (!bookedDate) {
      skippedRows += 1;
      continue;
    }

    let amountEur: number | null = null;
    if (debitCol !== -1 || creditCol !== -1) {
      const deb = debitCol !== -1 ? parseEuropeanNumber(cols[debitCol] || "") : null;
      const cred = creditCol !== -1 ? parseEuropeanNumber(cols[creditCol] || "") : null;
      if (cred !== null && Math.abs(cred) > 0) {
        amountEur = Math.abs(cred);
      } else if (deb !== null && Math.abs(deb) > 0) {
        amountEur = -Math.abs(deb);
      } else if (amountCol !== -1) {
        amountEur = parseEuropeanNumber(cols[amountCol] || "");
      }
    } else if (amountCol !== -1) {
      amountEur = parseEuropeanNumber(cols[amountCol] || "");
    }

    if (amountEur === null || Math.abs(amountEur) < 0.005) {
      skippedRows += 1;
      continue;
    }

    const description =
      (descCol !== -1 ? cols[descCol] : cols.find((c, idx) => idx !== dateCol && idx !== amountCol)) ||
      "Bank transaction";

    const classified = heuristicCategorizeTransaction(description, amountEur);

    rows.push({
      bookedDate,
      description: description.trim().slice(0, 200),
      merchant: classified.merchant,
      amountEur: round2(amountEur),
      category: classified.category,
      isEssential: classified.isEssential,
      isRecurring: classified.isRecurring,
      sourceBank: detectedBank,
    });
  }

  if (rows.length === 0) {
    warnings.push("No valid transactions found after parsing CSV rows.");
  }

  return {
    detectedBank,
    rows,
    skippedRows,
    warnings,
  };
}

export function computeCashflowAnalytics(
  transactions: CashflowTransaction[],
  settings: {
    emergencyFundEur: number;
    emergencyTargetMonths: number;
  }
): CashflowAnalytics {
  const emergencyFundEur = Math.max(0, round2(settings.emergencyFundEur));
  const emergencyTargetMonths = Math.max(1, Math.min(24, Math.round(settings.emergencyTargetMonths || 6)));

  if (transactions.length === 0) {
    return {
      monthsAnalyzed: 0,
      transactionCount: 0,
      uncategorizedCount: 0,
      avgMonthlyIncomeEur: 0,
      avgMonthlyExpenseEur: 0,
      avgMonthlyEssentialEur: 0,
      avgMonthlyDiscretionaryEur: 0,
      avgMonthlyInvestingEur: 0,
      avgMonthlySurplusEur: 0,
      savingsRatePct: 0,
      emergencyFundEur,
      emergencyTargetMonths,
      emergencyTargetEur: 0,
      essentialRunwayMonths: null,
      totalRunwayMonths: null,
      emergencyGapEur: 0,
      safeMonthlyDcaSurplusEur: 0,
      monthlySeries: [],
      categoryBreakdown: [],
      recurringExpensesMonthlyEur: 0,
    };
  }

  const monthMap = new Map<
    string,
    {
      income: number;
      expense: number;
      essential: number;
      discretionary: number;
      investing: number;
    }
  >();

  const catMap = new Map<
    CashflowCategory,
    { total: number; count: number; isEssential: boolean }
  >();

  let uncategorizedCount = 0;
  let recurringExpenseTotal = 0;

  for (const tx of transactions) {
    if (tx.category === "Other") uncategorizedCount += 1;
    if (tx.category === "Transfers") continue;

    const month = tx.bookedDate.slice(0, 7);
    const bucket = monthMap.get(month) ?? {
      income: 0,
      expense: 0,
      essential: 0,
      discretionary: 0,
      investing: 0,
    };

    if (tx.amountEur > 0) {
      bucket.income += tx.amountEur;
    } else {
      const mag = Math.abs(tx.amountEur);
      if (tx.category === "Investing") {
        bucket.investing += mag;
      } else {
        bucket.expense += mag;
        if (tx.isEssential || ESSENTIAL_CATEGORIES.has(tx.category)) {
          bucket.essential += mag;
        } else {
          bucket.discretionary += mag;
        }
        if (tx.isRecurring) {
          recurringExpenseTotal += mag;
        }

        const catBucket = catMap.get(tx.category) ?? {
          total: 0,
          count: 0,
          isEssential: tx.isEssential || ESSENTIAL_CATEGORIES.has(tx.category),
        };
        catBucket.total += mag;
        catBucket.count += 1;
        catMap.set(tx.category, catBucket);
      }
    }

    monthMap.set(month, bucket);
  }

  const monthlySeries: CashflowMonthSummary[] = Array.from(monthMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, m]) => {
      const netSurplus = m.income - m.expense;
      const savingsRate = m.income > 0 ? (netSurplus / m.income) * 100 : 0;
      return {
        month,
        incomeEur: round2(m.income),
        expenseEur: round2(m.expense),
        essentialExpenseEur: round2(m.essential),
        discretionaryExpenseEur: round2(m.discretionary),
        investingOutflowEur: round2(m.investing),
        netSurplusEur: round2(netSurplus),
        savingsRatePct: round1(savingsRate),
      };
    });

  const monthsAnalyzed = Math.max(1, monthlySeries.length);
  const totalIncome = monthlySeries.reduce((s, m) => s + m.incomeEur, 0);
  const totalExpense = monthlySeries.reduce((s, m) => s + m.expenseEur, 0);
  const totalEssential = monthlySeries.reduce((s, m) => s + m.essentialExpenseEur, 0);
  const totalDiscretionary = monthlySeries.reduce((s, m) => s + m.discretionaryExpenseEur, 0);
  const totalInvesting = monthlySeries.reduce((s, m) => s + m.investingOutflowEur, 0);

  const avgMonthlyIncomeEur = round2(totalIncome / monthsAnalyzed);
  const avgMonthlyExpenseEur = round2(totalExpense / monthsAnalyzed);
  const avgMonthlyEssentialEur = round2(totalEssential / monthsAnalyzed);
  const avgMonthlyDiscretionaryEur = round2(totalDiscretionary / monthsAnalyzed);
  const avgMonthlyInvestingEur = round2(totalInvesting / monthsAnalyzed);
  const avgMonthlySurplusEur = round2(avgMonthlyIncomeEur - avgMonthlyExpenseEur);
  const savingsRatePct =
    avgMonthlyIncomeEur > 0 ? round1((avgMonthlySurplusEur / avgMonthlyIncomeEur) * 100) : 0;

  // Emergency target based on essential burn (falling back to total expense if no essential tagged yet)
  const runwayBase = avgMonthlyEssentialEur > 0 ? avgMonthlyEssentialEur : avgMonthlyExpenseEur;
  const emergencyTargetEur = round2(runwayBase * emergencyTargetMonths);
  const essentialRunwayMonths =
    runwayBase > 0 ? round1(emergencyFundEur / runwayBase) : null;
  const totalRunwayMonths =
    avgMonthlyExpenseEur > 0 ? round1(emergencyFundEur / avgMonthlyExpenseEur) : null;
  const emergencyGapEur = round2(emergencyTargetEur - emergencyFundEur);

  // Safe monthly DCA surplus: if emergency fund has a gap, allocate 30% of surplus to rebuild EF over time, 70% to DCA (otherwise 100% of positive surplus)
  const positiveSurplus = Math.max(0, avgMonthlySurplusEur);
  const safeMonthlyDcaSurplusEur =
    emergencyGapEur > 0
      ? round2(Math.max(0, positiveSurplus - Math.min(positiveSurplus * 0.3, emergencyGapEur / 6)))
      : round2(positiveSurplus);

  const categoryBreakdown: CashflowCategorySummary[] = Array.from(catMap.entries())
    .map(([category, c]) => ({
      category,
      totalEur: round2(c.total),
      monthlyAvgEur: round2(c.total / monthsAnalyzed),
      sharePct: totalExpense > 0 ? round1((c.total / totalExpense) * 100) : 0,
      txCount: c.count,
      isEssential: c.isEssential,
    }))
    .sort((a, b) => b.totalEur - a.totalEur);

  return {
    monthsAnalyzed,
    transactionCount: transactions.length,
    uncategorizedCount,
    avgMonthlyIncomeEur,
    avgMonthlyExpenseEur,
    avgMonthlyEssentialEur,
    avgMonthlyDiscretionaryEur,
    avgMonthlyInvestingEur,
    avgMonthlySurplusEur,
    savingsRatePct,
    emergencyFundEur,
    emergencyTargetMonths,
    emergencyTargetEur,
    essentialRunwayMonths,
    totalRunwayMonths,
    emergencyGapEur,
    safeMonthlyDcaSurplusEur,
    monthlySeries,
    categoryBreakdown,
    recurringExpensesMonthlyEur: round2(recurringExpenseTotal / monthsAnalyzed),
  };
}
