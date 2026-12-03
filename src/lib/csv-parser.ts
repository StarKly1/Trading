import crypto from "node:crypto";
import { getPtCountryByIso2, getPtCountryFromIsin } from "./country-codes";
import { getDataSourceMode, getDb, withTransaction } from "./db";
import { KNOWN_UCITS_CATALOG } from "./seed";
import { resolveYahooSymbolByIsin } from "./yahoo";

export interface CsvImportSummary {
  rowsProcessed: number;
  buysImported: number;
  sellsImported: number;
  dividendsImported: number;
  interestImported: number;
  splitsImported: number;
  cashEventsImported?: number;
  positionsRebuilt: number;
  skippedRows: number;
  warnings: string[];
  taxYearsCovered: number[];
}

function detectDelimiter(headerLine: string): "," | ";" {
  let inQuotes = false;
  let commas = 0;
  let semicolons = 0;
  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') {
      if (inQuotes && headerLine[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ",") commas++;
      else if (ch === ";") semicolons++;
    }
  }
  return semicolons > commas ? ";" : ",";
}

/**
 * RFC-4180 compliant CSV parser handling auto-detected ',' or ';' delimiters,
 * quoted fields, and escaped double quotes.
 */
export function parseCsvMatrix(content: string): string[][] {
  const text = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const firstNewline = text.indexOf("\n");
  const firstLine = firstNewline >= 0 ? text.slice(0, firstNewline) : text;
  const delimiter = detectDelimiter(firstLine);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = "";
      } else if (ch === "\n") {
        row.push(field.trim());
        if (row.some((cell) => cell.length > 0)) {
          rows.push(row);
        }
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) {
      rows.push(row);
    }
  }
  return rows;
}

/**
 * Locale-aware number parser supporting both US/UK (1,234.56) and European (1.234,56 / 74,20) formats.
 */
export function parseNumber(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^\d.,-]/g, "").trim();
  if (!cleaned || cleaned === "-" || cleaned === "." || cleaned === ",") return 0;

  const hasDot = cleaned.includes(".");
  const hasComma = cleaned.includes(",");
  let normalized = cleaned;

  if (hasDot && hasComma) {
    const lastDot = cleaned.lastIndexOf(".");
    const lastComma = cleaned.lastIndexOf(",");
    if (lastComma > lastDot) {
      // European format: 1.234,56 -> 1234.56
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      // US/UK format: 1,234.56 -> 1234.56
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (hasComma) {
    const commaCount = (cleaned.match(/,/g) || []).length;
    if (commaCount === 1 && /^-?\d+,\d{1,6}$/.test(cleaned)) {
      normalized = cleaned.replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (hasDot) {
    const dotCount = (cleaned.match(/\./g) || []).length;
    if (dotCount > 1) {
      normalized = cleaned.replace(/\./g, "");
    }
  }

  const val = Number(normalized);
  return Number.isFinite(val) ? val : 0;
}

function normalizeDate(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return new Date().toISOString();
  // T212 exports timestamps like "2024-05-12 10:15:32" or "2024-05-12 10:15:32.123"
  const isoCandidate = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T") + "Z";
  const parsed = new Date(isoCandidate);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }
  const fallback = new Date(trimmed);
  return Number.isNaN(fallback.getTime()) ? new Date().toISOString() : fallback.toISOString();
}

function findColumn(headers: string[], candidates: string[]): number {
  const lower = headers.map((h) => h.toLowerCase().trim());
  for (const cand of candidates) {
    const idx = lower.indexOf(cand.toLowerCase());
    if (idx !== -1) return idx;
  }
  for (const cand of candidates) {
    const idx = lower.findIndex((h) => h.startsWith(cand.toLowerCase()));
    if (idx !== -1) return idx;
  }
  return -1;
}

interface ParsedOrderRow {
  id: string;
  action: "BUY" | "SELL";
  executedAt: string;
  isin: string;
  ticker: string;
  name: string;
  shares: number;
  priceNative: number;
  currency: string;
  fxRate: number;
  totalEur: number;
  feeEur: number;
  notes: string | null;
}

interface ParsedDividendRow {
  id: string;
  paidAt: string;
  isin: string;
  ticker: string;
  name: string;
  shares: number;
  grossEur: number;
  whtEur: number;
  netEur: number;
  currency: string;
  countryCode: string;
}

interface ParsedInterestRow {
  id: string;
  paidAt: string;
  grossEur: number;
  whtEur: number;
  netEur: number;
  currency: string;
  countryCode: string;
  description: string | null;
}

interface RawSplitRow {
  kind: "close" | "open";
  executedAt: string;
  timestampMs: number;
  isin: string;
  ticker: string;
  name: string;
  shares: number;
  notes: string | null;
}

interface ParsedSplitAction {
  id: string;
  executedAt: string;
  isin: string;
  ticker: string;
  ratio: number;
  oldQuantity: number;
  newQuantity: number;
  notes: string | null;
}

interface ParsedCashEventRow {
  id: string;
  occurredAt: string;
  eventType: "DEPOSIT" | "WITHDRAWAL" | "CARD_DEBIT" | "CARD_CREDIT" | "CASHBACK" | "PROMO";
  amountEur: number;
  merchant: string | null;
  notes: string | null;
}

export async function importTrading212Csv(csvContent: string): Promise<CsvImportSummary> {
  const matrix = parseCsvMatrix(csvContent);
  if (matrix.length < 2) {
    throw new Error("CSV file appears empty or missing data rows.");
  }

  const headers = matrix[0];
  const col = {
    action: findColumn(headers, ["Action"]),
    time: findColumn(headers, ["Time", "Date"]),
    isin: findColumn(headers, ["ISIN"]),
    ticker: findColumn(headers, ["Ticker"]),
    name: findColumn(headers, ["Name"]),
    shares: findColumn(headers, ["No. of shares", "Shares", "Quantity"]),
    price: findColumn(headers, ["Price / share", "Price"]),
    priceCur: findColumn(headers, ["Currency (Price / share)"]),
    fxRate: findColumn(headers, ["Exchange rate"]),
    total: findColumn(headers, ["Total (EUR)", "Total"]),
    totalCur: findColumn(headers, ["Currency (Total)"]),
    wht: findColumn(headers, ["Withholding tax"]),
    whtCur: findColumn(headers, ["Currency (Withholding tax)"]),
    fxFee: findColumn(headers, ["Currency conversion fee (EUR)", "Currency conversion fee"]),
    stampDuty: findColumn(headers, ["Stamp duty reserve tax (EUR)", "Stamp duty reserve tax"]),
    txFee: findColumn(headers, ["Transaction fee (EUR)", "Transaction fee", "French transaction tax"]),
    finraFee: findColumn(headers, ["Finra fee (EUR)", "Finra fee"]),
    id: findColumn(headers, ["ID"]),
    notes: findColumn(headers, ["Notes"]),
    merchant: findColumn(headers, ["Merchant name", "Merchant"]),
  };

  if (col.action === -1 || col.time === -1) {
    throw new Error(
      "Unrecognized CSV format. Expected Trading 212 export headers including 'Action' and 'Time'."
    );
  }

  const brokerCountryIso2 = process.env.T212_BROKER_COUNTRY_ISO2?.trim() || "CY";
  const brokerCountry = getPtCountryByIso2(brokerCountryIso2);

  const parsedOrders: ParsedOrderRow[] = [];
  const parsedDividends: ParsedDividendRow[] = [];
  const parsedInterests: ParsedInterestRow[] = [];
  const parsedCashEvents: ParsedCashEventRow[] = [];
  const splitCloses: RawSplitRow[] = [];
  const splitOpens: RawSplitRow[] = [];
  const warnings: string[] = [];

  const occurrenceCounter = new Map<string, number>();
  const nextDeterministicId = (rawId: string, tuple: string): string => {
    if (rawId) return `csv-${rawId}`;
    const count = (occurrenceCounter.get(tuple) ?? 0) + 1;
    occurrenceCounter.set(tuple, count);
    const hash = crypto
      .createHash("sha1")
      .update(`${tuple}|#${count}`)
      .digest("hex")
      .slice(0, 14);
    return `csv-${hash}`;
  };

  let skippedRows = 0;
  let runningCashEur = 0;
  let hasCashFundingRows = false;
  const years = new Set<number>();

  for (let i = 1; i < matrix.length; i++) {
    const r = matrix[i];
    const actionRaw = (r[col.action] || "").trim().toLowerCase();
    const timeRaw = (r[col.time] || "").trim();
    if (!actionRaw && !timeRaw) {
      skippedRows++;
      continue;
    }

    const executedAt = normalizeDate(timeRaw);
    const year = new Date(executedAt).getUTCFullYear();
    const isin = (col.isin >= 0 ? r[col.isin] : "").trim().toUpperCase();
    const ticker = (col.ticker >= 0 ? r[col.ticker] : "").trim();
    const name = (col.name >= 0 ? r[col.name] : ticker || isin).trim();
    const shares = Math.abs(parseNumber(col.shares >= 0 ? r[col.shares] : ""));
    const priceNative = Math.abs(parseNumber(col.price >= 0 ? r[col.price] : ""));
    const currency = ((col.priceCur >= 0 ? r[col.priceCur] : "") || "EUR").toUpperCase();
    const fxRateRaw = parseNumber(col.fxRate >= 0 ? r[col.fxRate] : "");
    const fxRate = fxRateRaw > 0 ? fxRateRaw : 1;
    const totalSigned = parseNumber(col.total >= 0 ? r[col.total] : "");
    const totalRaw = Math.abs(totalSigned);
    const totalEur =
      totalRaw > 0
        ? totalRaw
        : currency === "EUR"
          ? shares * priceNative
          : (shares * priceNative) / fxRate;

    const feeEur =
      Math.abs(parseNumber(col.fxFee >= 0 ? r[col.fxFee] : "")) +
      Math.abs(parseNumber(col.stampDuty >= 0 ? r[col.stampDuty] : "")) +
      Math.abs(parseNumber(col.txFee >= 0 ? r[col.txFee] : "")) +
      Math.abs(parseNumber(col.finraFee >= 0 ? r[col.finraFee] : ""));

    const rawId = col.id >= 0 && r[col.id] ? r[col.id].trim() : "";
    const notes = col.notes >= 0 && r[col.notes] ? r[col.notes].trim() : null;
    const merchant = col.merchant >= 0 && r[col.merchant] ? r[col.merchant].trim() : null;
    const tuple = `${actionRaw}|${executedAt}|${isin}|${ticker}|${shares.toFixed(6)}|${totalEur.toFixed(4)}|${feeEur.toFixed(4)}`;

    if (actionRaw.includes("stock split close") && shares > 0) {
      splitCloses.push({
        kind: "close",
        executedAt,
        timestampMs: new Date(executedAt).getTime(),
        isin: isin || ticker,
        ticker: ticker || isin,
        name,
        shares,
        notes,
      });
    } else if (actionRaw.includes("stock split open") && shares > 0) {
      splitOpens.push({
        kind: "open",
        executedAt,
        timestampMs: new Date(executedAt).getTime(),
        isin: isin || ticker,
        ticker: ticker || isin,
        name,
        shares,
        notes,
      });
    } else if (actionRaw.includes("interest on cash") || actionRaw.includes("lending interest")) {
      const whtNative = Math.abs(parseNumber(col.wht >= 0 ? r[col.wht] : ""));
      const whtCur = ((col.whtCur >= 0 ? r[col.whtCur] : "") || "EUR").toUpperCase();
      const whtEur = whtCur === "EUR" ? whtNative : whtNative / (fxRate > 0 ? fxRate : 1);
      const netEur = totalEur;
      const grossEur = netEur + whtEur;
      if (grossEur > 0) {
        parsedInterests.push({
          id: nextDeterministicId(rawId, tuple),
          paidAt: executedAt,
          grossEur: Number(grossEur.toFixed(4)),
          whtEur: Number(whtEur.toFixed(4)),
          netEur: Number(netEur.toFixed(4)),
          currency: ((col.totalCur >= 0 ? r[col.totalCur] : "") || "EUR").toUpperCase(),
          countryCode: brokerCountry.codePt,
          description: notes || (r[col.action] || "Interest on cash").trim(),
        });
        runningCashEur += netEur;
        years.add(year);
      } else {
        skippedRows++;
      }
    } else if (actionRaw.includes("buy") && shares > 0) {
      const grossCostEur = Math.max(0, totalEur - feeEur);
      parsedOrders.push({
        id: nextDeterministicId(rawId, tuple),
        action: "BUY",
        executedAt,
        isin: isin || ticker,
        ticker: ticker || isin,
        name,
        shares,
        priceNative,
        currency,
        fxRate,
        totalEur: Number(grossCostEur.toFixed(4)),
        feeEur: Number(feeEur.toFixed(4)),
        notes,
      });
      runningCashEur -= totalEur;
      years.add(year);
    } else if (actionRaw.includes("sell") && shares > 0) {
      const grossProceedsEur = totalEur + feeEur;
      parsedOrders.push({
        id: nextDeterministicId(rawId, tuple),
        action: "SELL",
        executedAt,
        isin: isin || ticker,
        ticker: ticker || isin,
        name,
        shares,
        priceNative,
        currency,
        fxRate,
        totalEur: Number(grossProceedsEur.toFixed(4)),
        feeEur: Number(feeEur.toFixed(4)),
        notes,
      });
      runningCashEur += totalEur;
      years.add(year);
    } else if (actionRaw.includes("dividend")) {
      const whtNative = Math.abs(parseNumber(col.wht >= 0 ? r[col.wht] : ""));
      const whtCur = ((col.whtCur >= 0 ? r[col.whtCur] : "") || currency).toUpperCase();
      const whtEur = whtCur === "EUR" ? whtNative : whtNative / (fxRate > 0 ? fxRate : 1);
      const netEur = totalEur;
      const grossEur = netEur + whtEur;
      const country = getPtCountryFromIsin(isin);

      parsedDividends.push({
        id: nextDeterministicId(rawId, tuple),
        paidAt: executedAt,
        isin: isin || ticker,
        ticker: ticker || isin,
        name,
        shares,
        grossEur: Number(grossEur.toFixed(4)),
        whtEur: Number(whtEur.toFixed(4)),
        netEur: Number(netEur.toFixed(4)),
        currency,
        countryCode: country.codePt,
      });
      runningCashEur += netEur;
      years.add(year);
    } else if (actionRaw.includes("deposit")) {
      hasCashFundingRows = true;
      const amt = Math.abs(totalEur);
      runningCashEur += amt;
      const isPromo = Boolean(notes && /free shares|promotion/i.test(notes));
      if (amt > 0) {
        parsedCashEvents.push({
          id: nextDeterministicId(rawId, `cash|${tuple}|${notes ?? ""}`),
          occurredAt: executedAt,
          eventType: isPromo ? "PROMO" : "DEPOSIT",
          amountEur: Number(amt.toFixed(4)),
          merchant,
          notes,
        });
      }
    } else if (actionRaw.includes("withdrawal")) {
      hasCashFundingRows = true;
      const amt = Math.abs(totalEur);
      runningCashEur -= amt;
      if (amt > 0) {
        parsedCashEvents.push({
          id: nextDeterministicId(rawId, `cash|${tuple}|${notes ?? ""}`),
          occurredAt: executedAt,
          eventType: "WITHDRAWAL",
          amountEur: -Number(amt.toFixed(4)),
          merchant,
          notes,
        });
      }
    } else if (actionRaw.includes("card debit")) {
      hasCashFundingRows = true;
      const amt = Math.abs(totalEur);
      runningCashEur -= amt;
      if (amt > 0) {
        parsedCashEvents.push({
          id: nextDeterministicId(rawId, `cash|${tuple}|${merchant ?? ""}`),
          occurredAt: executedAt,
          eventType: "CARD_DEBIT",
          amountEur: -Number(amt.toFixed(4)),
          merchant,
          notes,
        });
      }
    } else if (actionRaw.includes("card credit")) {
      hasCashFundingRows = true;
      const amt = Math.abs(totalEur);
      runningCashEur += amt;
      if (amt > 0) {
        parsedCashEvents.push({
          id: nextDeterministicId(rawId, `cash|${tuple}|${merchant ?? ""}`),
          occurredAt: executedAt,
          eventType: "CARD_CREDIT",
          amountEur: Number(amt.toFixed(4)),
          merchant,
          notes,
        });
      }
    } else if (actionRaw.includes("spending cashback") || actionRaw === "cashback") {
      hasCashFundingRows = true;
      const amt = Math.abs(totalEur);
      runningCashEur += amt;
      if (amt > 0) {
        parsedCashEvents.push({
          id: nextDeterministicId(rawId, `cash|${tuple}`),
          occurredAt: executedAt,
          eventType: "CASHBACK",
          amountEur: Number(amt.toFixed(4)),
          merchant,
          notes,
        });
      }
    } else {
      skippedRows++;
    }
  }

  // Pair Stock split close + Stock split open rows by (isin, nearest timestamp <= 60s)
  const parsedSplits: ParsedSplitAction[] = [];
  const usedOpenIndices = new Set<number>();

  for (const closeRow of splitCloses) {
    let bestIdx = -1;
    let bestDelta = Infinity;
    for (let j = 0; j < splitOpens.length; j++) {
      if (usedOpenIndices.has(j)) continue;
      const openRow = splitOpens[j];
      if (openRow.isin !== closeRow.isin) continue;
      const delta = Math.abs(openRow.timestampMs - closeRow.timestampMs);
      if (delta <= 60_000 && delta < bestDelta) {
        bestDelta = delta;
        bestIdx = j;
      }
    }

    if (bestIdx !== -1) {
      usedOpenIndices.add(bestIdx);
      const openRow = splitOpens[bestIdx];
      const ratio = openRow.shares / closeRow.shares;
      const splitTuple = `split|${closeRow.executedAt}|${closeRow.isin}|${closeRow.shares.toFixed(6)}|${openRow.shares.toFixed(6)}`;
      parsedSplits.push({
        id: nextDeterministicId("", splitTuple),
        executedAt: closeRow.executedAt,
        isin: closeRow.isin,
        ticker: closeRow.ticker || openRow.ticker,
        ratio,
        oldQuantity: closeRow.shares,
        newQuantity: openRow.shares,
        notes: closeRow.notes || openRow.notes || `Stock split ${closeRow.shares} -> ${openRow.shares} (${ratio.toFixed(4)}x)`,
      });
    } else {
      warnings.push(
        `Unpaired 'Stock split close' row for ${closeRow.isin} on ${closeRow.executedAt.slice(0, 10)} (missing matching open row within 60s).`
      );
    }
  }

  for (let j = 0; j < splitOpens.length; j++) {
    if (!usedOpenIndices.has(j)) {
      const openRow = splitOpens[j];
      warnings.push(
        `Unpaired 'Stock split open' row for ${openRow.isin} on ${openRow.executedAt.slice(0, 10)} (missing matching close row within 60s).`
      );
    }
  }

  const importedAnyData =
    parsedOrders.length + parsedDividends.length + parsedInterests.length + parsedSplits.length > 0;

  if (!importedAnyData && !hasCashFundingRows) {
    throw new Error(
      "No valid Trading 212 transactions (buys, sells, dividends, cash interest, or stock splits) were found in this CSV."
    );
  }

  // Pre-resolve Yahoo symbols outside the synchronous SQLite transaction
  const dbBefore = getDb();
  const previousMode = getDataSourceMode();
  const existingCsvOrders = dbBefore
    .prepare("SELECT isin, t212_ticker FROM orders WHERE source = 'csv'")
    .all() as Array<{ isin: string; t212_ticker: string }>;

  const symbolCandidates = new Map<string, string>();
  for (const row of existingCsvOrders) {
    const key = row.isin || row.t212_ticker;
    if (key) symbolCandidates.set(key, row.t212_ticker || key);
  }
  for (const ord of parsedOrders) {
    const key = ord.isin || ord.ticker;
    if (key) symbolCandidates.set(key, ord.ticker || key);
  }

  const resolvedYahooSymbols = new Map<string, string>();
  for (const [isinKey, ticker] of symbolCandidates.entries()) {
    const known = KNOWN_UCITS_CATALOG.find(
      (k) => k.isin === isinKey || k.t212Ticker.toLowerCase() === ticker.toLowerCase()
    );
    if (known?.yahooSymbol) {
      resolvedYahooSymbols.set(isinKey, known.yahooSymbol);
    } else {
      try {
        const resolved = await resolveYahooSymbolByIsin(isinKey, ticker);
        resolvedYahooSymbols.set(isinKey, resolved);
      } catch {
        resolvedYahooSymbols.set(isinKey, ticker || isinKey);
      }
    }
  }

  const now = new Date().toISOString();

  // Execute all DB mutations atomically in a single SQLite transaction
  const positionsRebuilt = withTransaction((db) => {
    // Clear demo rows once real user CSV is uploaded
    db.exec(`
      DELETE FROM orders WHERE source = 'demo';
      DELETE FROM dividends WHERE source = 'demo';
      DELETE FROM positions WHERE source = 'demo';
      DELETE FROM corporate_actions WHERE source = 'demo';
      DELETE FROM cash_interest WHERE source = 'demo';
      DELETE FROM t212_cash_events WHERE source = 'demo';
    `);

    const insertOrder = db.prepare(`
      INSERT OR REPLACE INTO orders (
        id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur, notes
      ) VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `);

    for (const o of parsedOrders) {
      insertOrder.run(
        o.id,
        o.action,
        o.executedAt,
        o.isin,
        o.ticker,
        o.name,
        o.shares,
        o.priceNative,
        o.currency,
        o.fxRate,
        o.totalEur,
        o.feeEur,
        o.notes
      );
    }

    const insertDividend = db.prepare(`
      INSERT OR REPLACE INTO dividends (
        id, source, paid_at, isin, t212_ticker, name, quantity, gross_eur, withholding_tax_eur, net_eur, currency, country_code
      ) VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const d of parsedDividends) {
      insertDividend.run(
        d.id,
        d.paidAt,
        d.isin,
        d.ticker,
        d.name,
        d.shares,
        d.grossEur,
        d.whtEur,
        d.netEur,
        d.currency,
        d.countryCode
      );
    }

    const insertInterest = db.prepare(`
      INSERT OR REPLACE INTO cash_interest (
        id, source, paid_at, gross_eur, withholding_tax_eur, net_eur, currency, country_code, description
      ) VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const item of parsedInterests) {
      insertInterest.run(
        item.id,
        item.paidAt,
        item.grossEur,
        item.whtEur,
        item.netEur,
        item.currency,
        item.countryCode,
        item.description
      );
    }

    const insertSplit = db.prepare(`
      INSERT OR REPLACE INTO corporate_actions (
        id, source, executed_at, isin, t212_ticker, action_type, ratio, old_quantity, new_quantity, notes
      ) VALUES (?, 'csv', ?, ?, ?, 'STOCK_SPLIT', ?, ?, ?, ?)
    `);

    for (const sp of parsedSplits) {
      insertSplit.run(
        sp.id,
        sp.executedAt,
        sp.isin,
        sp.ticker,
        sp.ratio,
        sp.oldQuantity,
        sp.newQuantity,
        sp.notes
      );
    }

    if (parsedCashEvents.length > 0) {
      const insertCashEvent = db.prepare(`
        INSERT OR REPLACE INTO t212_cash_events (
          id, source, occurred_at, event_type, amount_eur, merchant, notes
        ) VALUES (?, 'csv', ?, ?, ?, ?, ?)
      `);
      for (const ce of parsedCashEvents) {
        insertCashEvent.run(
          ce.id,
          ce.occurredAt,
          ce.eventType,
          ce.amountEur,
          ce.merchant,
          ce.notes
        );
      }
    }

    // Rebuild open positions via chronological FIFO replay of orders + corporate_actions
    const allCsvOrders = db
      .prepare("SELECT * FROM orders WHERE source = 'csv' ORDER BY executed_at ASC")
      .all() as Array<{
      action: "BUY" | "SELL";
      executed_at: string;
      isin: string;
      t212_ticker: string;
      name: string;
      quantity: number;
      currency: string;
      total_eur: number;
      fee_eur: number;
      price_native: number;
    }>;

    const allCsvSplits = db
      .prepare(
        "SELECT executed_at, isin, t212_ticker, ratio FROM corporate_actions WHERE source = 'csv' AND action_type = 'STOCK_SPLIT' ORDER BY executed_at ASC"
      )
      .all() as Array<{
      executed_at: string;
      isin: string;
      t212_ticker: string;
      ratio: number;
    }>;

    type ReplayEvent =
      | { kind: "BUY" | "SELL"; executedAt: string; priority: number; order: (typeof allCsvOrders)[number] }
      | { kind: "SPLIT"; executedAt: string; priority: number; split: (typeof allCsvSplits)[number] };

    const events: ReplayEvent[] = [
      ...allCsvOrders.map((order) => ({
        kind: order.action,
        executedAt: order.executed_at,
        priority: order.action === "BUY" ? 0 : 2,
        order,
      })),
      ...allCsvSplits.map((split) => ({
        kind: "SPLIT" as const,
        executedAt: split.executed_at,
        priority: 1,
        split,
      })),
    ];

    events.sort((a, b) => {
      const cmp = a.executedAt.localeCompare(b.executedAt);
      return cmp !== 0 ? cmp : a.priority - b.priority;
    });

    type OpenLot = { qty: number; unitCostEur: number };
    const lotMap = new Map<string, OpenLot[]>();
    const metaMap = new Map<
      string,
      { ticker: string; name: string; currency: string; lastPriceEur: number }
    >();

    for (const ev of events) {
      if (ev.kind === "SPLIT") {
        const key = ev.split.isin || ev.split.t212_ticker;
        const lots = lotMap.get(key);
        if (lots && ev.split.ratio > 0) {
          for (const lot of lots) {
            lot.qty *= ev.split.ratio;
            lot.unitCostEur /= ev.split.ratio;
          }
          const meta = metaMap.get(key);
          if (meta && meta.lastPriceEur > 0) {
            meta.lastPriceEur /= ev.split.ratio;
          }
        }
        continue;
      }

      const o = ev.order;
      const key = o.isin || o.t212_ticker;
      const lots = lotMap.get(key) ?? [];
      const unitEur = o.quantity > 0 ? o.total_eur / o.quantity : 0;
      metaMap.set(key, {
        ticker: o.t212_ticker,
        name: o.name,
        currency: o.currency,
        lastPriceEur: unitEur,
      });

      if (o.action === "BUY") {
        lots.push({ qty: o.quantity, unitCostEur: (o.total_eur + o.fee_eur) / o.quantity });
      } else {
        let rem = o.quantity;
        while (rem > 1e-8 && lots.length > 0) {
          if (lots[0].qty <= rem + 1e-8) {
            rem -= lots[0].qty;
            lots.shift();
          } else {
            lots[0].qty -= rem;
            rem = 0;
          }
        }
      }
      lotMap.set(key, lots);
    }

    db.prepare("DELETE FROM positions WHERE source = 'csv'").run();
    const insertPos = db.prepare(`
      INSERT OR REPLACE INTO positions (
        id, source, t212_ticker, yahoo_symbol, isin, name, asset_type, distribution, currency, ter, sector, region, quantity, avg_cost_eur, current_price_eur, prev_close_eur, fx_rate, updated_at
      ) VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    let rebuilt = 0;
    for (const [isinKey, lots] of lotMap.entries()) {
      const qty = lots.reduce((s, l) => s + l.qty, 0);
      if (qty <= 1e-6) continue;
      const totalCost = lots.reduce((s, l) => s + l.qty * l.unitCostEur, 0);
      const avgCostEur = totalCost / qty;
      const info = metaMap.get(isinKey)!;
      const known = KNOWN_UCITS_CATALOG.find(
        (k) => k.isin === isinKey || k.t212Ticker.toLowerCase() === info.ticker.toLowerCase()
      );
      const yahooSymbol = resolvedYahooSymbols.get(isinKey) ?? info.ticker;
      const isEtf =
        known ? known.assetType !== "STOCK" : /etf|ucits|vanguard|ishares|xtrackers|spdr|amundi/i.test(info.name);
      const dist =
        known?.distribution ?? (/dist|\(d\)/i.test(info.name) ? "Dist" : isEtf ? "Acc" : "Dist");

      insertPos.run(
        `csv-pos-${isinKey}`,
        info.ticker,
        yahooSymbol,
        isinKey,
        info.name,
        known?.assetType ?? (isEtf ? "ETF" : "STOCK"),
        dist,
        info.currency,
        known?.ter ?? null,
        known?.sector ?? (isEtf ? "Broad Market" : "Equities"),
        known?.region ?? "Global",
        Number(qty.toFixed(6)),
        Number(avgCostEur.toFixed(4)),
        Number(info.lastPriceEur.toFixed(4)),
        Number(info.lastPriceEur.toFixed(4)),
        now
      );
      rebuilt++;
    }

    const upsertMeta = db.prepare(`
      INSERT INTO app_meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `);

    if (importedAnyData) {
      upsertMeta.run("data_source", "csv");
      upsertMeta.run("last_sync_at", now);
    }

    if (hasCashFundingRows) {
      upsertMeta.run("free_cash_eur", Math.max(0, runningCashEur).toFixed(2));
    } else if (previousMode === "demo") {
      upsertMeta.run("free_cash_eur", "0.00");
      warnings.push(
        "No deposit or withdrawal rows were present in this CSV; free cash balance was reset to €0.00 instead of retaining Demo Mode cash."
      );
    }

    return rebuilt;
  });

  const buysImported = parsedOrders.filter((o) => o.action === "BUY").length;
  const sellsImported = parsedOrders.filter((o) => o.action === "SELL").length;

  return {
    rowsProcessed: matrix.length - 1,
    buysImported,
    sellsImported,
    dividendsImported: parsedDividends.length,
    interestImported: parsedInterests.length,
    splitsImported: parsedSplits.length,
    cashEventsImported: parsedCashEvents.length,
    positionsRebuilt,
    skippedRows,
    warnings,
    taxYearsCovered: Array.from(years).sort((a, b) => b - a),
  };
}
