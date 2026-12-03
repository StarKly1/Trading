import { getPtCountryFromIsin } from "./country-codes";
import {
  getDb,
  getMeta,
  getRateLimitMap,
  setEndpointRateLimit,
  withTransaction,
} from "./db";
import { KNOWN_UCITS_CATALOG } from "./seed";
import type { RateLimitState } from "./types";
import { resolveYahooSymbolByIsin } from "./yahoo";

export function isT212Configured(): boolean {
  return Boolean(process.env.T212_API_KEY?.trim() && process.env.T212_API_SECRET?.trim());
}

export function getT212Env(): "demo" | "live" {
  return process.env.T212_ENV?.trim().toLowerCase() === "live" ? "live" : "demo";
}

function getBaseUrl(): string {
  return getT212Env() === "live"
    ? "https://live.trading212.com/api/v0"
    : "https://demo.trading212.com/api/v0";
}

function getAuthHeader(): string {
  const key = process.env.T212_API_KEY?.trim() ?? "";
  const secret = process.env.T212_API_SECRET?.trim() ?? "";
  return `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}`;
}

function getEndpointKey(endpointPath: string): string {
  const qIdx = endpointPath.indexOf("?");
  return qIdx >= 0 ? endpointPath.slice(0, qIdx) : endpointPath;
}

function normalizeNextPagePath(nextPagePath: string | null | undefined): string | null {
  if (!nextPagePath || !nextPagePath.trim()) return null;
  let cleaned = nextPagePath.trim();
  // Handle full URLs if returned by T212
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const u = new URL(cleaned);
      cleaned = `${u.pathname}${u.search}`;
    } catch {
      return null;
    }
  }
  cleaned = cleaned.replace(/^\/api\/v0/, "");
  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}

interface T212GetResponse<T> {
  data: T;
  rateLimit: RateLimitState | null;
}

/**
 * Strictly READ-ONLY HTTP GET wrapper for Trading 212 Public API v0.
 * Never exposes or calls any order execution / POST / DELETE endpoints.
 * Tracks per-endpoint rate limits in SQLite app_meta ('t212_rate_limits').
 */
async function t212Get<T>(endpointPath: string): Promise<T212GetResponse<T>> {
  const endpointKey = getEndpointKey(endpointPath);
  const rlMap = getRateLimitMap();
  const rl = rlMap[endpointKey];

  if (
    rl &&
    typeof rl.remaining === "number" &&
    rl.remaining <= 0 &&
    typeof rl.resetAt === "number" &&
    rl.resetAt * 1000 > Date.now()
  ) {
    const waitSec = Math.ceil((rl.resetAt * 1000 - Date.now()) / 1000);
    throw new Error(`Trading 212 rate limit active for ${endpointKey}. Retry in ${waitSec}s.`);
  }

  const url = `${getBaseUrl()}${endpointPath}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: getAuthHeader(),
      Accept: "application/json",
    },
    cache: "no-store",
  });

  const limit = res.headers.get("x-ratelimit-limit");
  const remaining = res.headers.get("x-ratelimit-remaining");
  const reset = res.headers.get("x-ratelimit-reset");
  const period = res.headers.get("x-ratelimit-period");

  let rateLimit: RateLimitState | null = null;
  if (limit || remaining || reset) {
    rateLimit = {
      limit: limit ? Number(limit) : undefined,
      remaining: remaining ? Number(remaining) : undefined,
      resetAt: reset ? Number(reset) : undefined,
      period: period ? Number(period) : undefined,
      endpoint: endpointKey,
      updatedAt: new Date().toISOString(),
    };
    setEndpointRateLimit(endpointKey, rateLimit);
  }

  if (res.status === 429) {
    throw new Error(
      `Trading 212 rate limit exceeded (429) on ${endpointKey}. Cached SQLite data remains active.`
    );
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Trading 212 API error ${res.status} on ${endpointKey}: ${body.slice(0, 200)}`);
  }

  return {
    data: (await res.json()) as T,
    rateLimit,
  };
}

interface T212Instrument {
  ticker: string;
  isin?: string;
  name?: string;
  shortName?: string;
  type?: string;
  currencyCode?: string;
}

interface T212Position {
  ticker: string;
  quantity: number;
  averagePrice?: number;
  averagePricePaid?: number;
  currentPrice?: number;
  ppl?: number;
  fxPpl?: number;
  instrument?: {
    ticker?: string;
    isin?: string;
    name?: string;
    currency?: string;
  };
  walletImpact?: {
    currency?: string;
    totalCost?: number;
    currentValue?: number;
    unrealizedProfitLoss?: number;
  };
}

interface T212OrderHistoryItem {
  id?: string | number;
  order?: {
    id?: string | number;
    ticker?: string;
    side?: string;
    type?: string;
    filledQuantity?: number;
    quantity?: number;
    filledValue?: number;
    createdAt?: string;
    instrument?: {
      ticker?: string;
      isin?: string;
      name?: string;
      currency?: string;
    };
  };
  fill?: {
    id?: string | number;
    quantity?: number;
    price?: number;
    filledAt?: string;
    walletImpact?: {
      currency?: string;
      netValue?: number;
      fxRate?: number;
      taxes?: Array<{ chargedAmount?: number }>;
    };
  };
  // Legacy flat format support
  ticker?: string;
  type?: string;
  filledQuantity?: number;
  fillPrice?: number;
  dateModified?: string;
  dateCreated?: string;
  fillCost?: number;
}

interface T212DividendItem {
  reference?: string;
  ticker?: string;
  instrument?: { ticker?: string; isin?: string; name?: string; currency?: string };
  paidOn?: string;
  amount?: number;
  amountInEuro?: number;
  grossAmountPerShare?: number;
  quantity?: number;
  type?: string;
}

export interface T212SyncResult {
  syncedAt: string;
  env: "demo" | "live";
  positionsCount: number;
  ordersCount: number;
  dividendsCount: number;
  freeCashEur: number;
  hasMoreHistory: boolean;
  retryAfterSec?: number;
  warnings: string[];
}

const MAX_SAFETY_PAGES_PER_SYNC = 200;

function computeRetryAfterSec(rl: RateLimitState | null): number | undefined {
  if (!rl || typeof rl.resetAt !== "number") return undefined;
  const delta = Math.ceil((rl.resetAt * 1000 - Date.now()) / 1000);
  return delta > 0 ? delta : undefined;
}

export async function syncFromTrading212(): Promise<T212SyncResult> {
  if (!isT212Configured()) {
    throw new Error("T212_API_KEY and T212_API_SECRET are not configured in .env.local.");
  }

  const dbRead = getDb();
  const warnings: string[] = [];
  const now = new Date().toISOString();

  // Check if user has CSV tax history so we can surface reconciliation note cleanly
  const csvOrderCount = (
    dbRead.prepare("SELECT COUNT(*) as c FROM orders WHERE source = 'csv'").get() as { c: number }
  ).c;

  // 1. Fetch Account Summary (free cash) — read-only
  let freeCashEur: number | null = null;
  try {
    const { data: summary } = await t212Get<Record<string, unknown>>("/equity/account/summary");
    const cashObj = (summary.cash ?? summary) as Record<string, unknown>;
    freeCashEur = Number(cashObj.availableToTrade ?? cashObj.free ?? 0);
  } catch (err) {
    warnings.push(`Account summary fetch warning: ${(err as Error).message}`);
  }

  // 2. Fetch Instruments metadata (only if stale > 24h)
  const instCountRow = dbRead.prepare("SELECT COUNT(*) as cnt FROM instruments").get() as { cnt: number };
  const lastInstSync = getMeta("instruments_synced_at");
  const shouldSyncInstruments =
    instCountRow.cnt < 20 ||
    !lastInstSync ||
    Date.now() - new Date(lastInstSync).getTime() > 24 * 60 * 60 * 1000;

  let fetchedInstruments: T212Instrument[] | null = null;
  if (shouldSyncInstruments) {
    try {
      const { data: instruments } = await t212Get<T212Instrument[]>("/equity/metadata/instruments");
      if (Array.isArray(instruments)) {
        fetchedInstruments = instruments;
      }
    } catch (err) {
      warnings.push(`Instruments metadata warning: ${(err as Error).message}`);
    }
  }

  // 3. Fetch Open Positions BEFORE mutating SQLite (if this fails with 401/429/5xx, DB stays untouched!)
  const { data: rawPositions } = await t212Get<T212Position[]>("/equity/positions");
  const posArray = Array.isArray(rawPositions) ? rawPositions : [];

  // Build in-memory instrument lookup combining existing DB rows + newly fetched instruments
  const instLookup = new Map<
    string,
    {
      isin: string | null;
      yahooSymbol: string | null;
      name: string | null;
      assetType: string | null;
      distribution: string | null;
      currency: string | null;
      ter: number | null;
      sector: string | null;
      region: string | null;
    }
  >();

  const existingInsts = dbRead.prepare("SELECT * FROM instruments").all() as Array<Record<string, unknown>>;
  for (const r of existingInsts) {
    instLookup.set(String(r.t212_ticker), {
      isin: r.isin ? String(r.isin) : null,
      yahooSymbol: r.yahoo_symbol ? String(r.yahoo_symbol) : null,
      name: r.name ? String(r.name) : null,
      assetType: r.asset_type ? String(r.asset_type) : null,
      distribution: r.distribution ? String(r.distribution) : null,
      currency: r.currency ? String(r.currency) : null,
      ter: r.ter !== null && r.ter !== undefined ? Number(r.ter) : null,
      sector: r.sector ? String(r.sector) : null,
      region: r.region ? String(r.region) : null,
    });
  }

  if (fetchedInstruments) {
    for (const inst of fetchedInstruments) {
      const prev = instLookup.get(inst.ticker);
      const known = KNOWN_UCITS_CATALOG.find(
        (k) => k.isin === inst.isin || k.t212Ticker === inst.ticker
      );
      const isEtf =
        (inst.type || "").toUpperCase().includes("ETF") ||
        Boolean(known && known.assetType !== "STOCK");
      instLookup.set(inst.ticker, {
        isin: inst.isin ?? prev?.isin ?? null,
        yahooSymbol: prev?.yahooSymbol ?? known?.yahooSymbol ?? null,
        name: inst.name || inst.shortName || prev?.name || inst.ticker,
        assetType: known?.assetType ?? prev?.assetType ?? (isEtf ? "ETF" : "STOCK"),
        distribution:
          known?.distribution ??
          prev?.distribution ??
          ((inst.name || "").includes("(Acc)") ? "Acc" : "Dist"),
        currency: inst.currencyCode || prev?.currency || "EUR",
        ter: known?.ter ?? prev?.ter ?? null,
        sector: known?.sector ?? prev?.sector ?? (isEtf ? "Broad Market" : "Equities"),
        region: known?.region ?? prev?.region ?? "Global",
      });
    }
  }

  // Pre-resolve Yahoo symbols for all open positions outside SQLite transaction
  const resolvedPositionSymbols = new Map<string, string>();
  for (const pos of posArray) {
    const ticker = pos.ticker || pos.instrument?.ticker || "";
    if (!ticker || !pos.quantity || pos.quantity <= 0) continue;
    const instRow = instLookup.get(ticker);
    const isin = pos.instrument?.isin || instRow?.isin || "";
    const existingYahoo = instRow?.yahooSymbol;
    if (existingYahoo) {
      resolvedPositionSymbols.set(ticker, existingYahoo);
    } else {
      try {
        const yahooSym = await resolveYahooSymbolByIsin(isin, ticker);
        resolvedPositionSymbols.set(ticker, yahooSym);
      } catch {
        resolvedPositionSymbols.set(ticker, ticker);
      }
    }
  }

  // 4. Resumable Full-History / Incremental Pagination for Orders
  const backfillComplete = getMeta("t212_history_backfill_complete") === "true";
  const existingApiOrderIds = new Set(
    (
      dbRead.prepare("SELECT id FROM orders WHERE source = 't212_api'").all() as Array<{ id: string }>
    ).map((r) => r.id)
  );
  const existingApiDivIds = new Set(
    (
      dbRead.prepare("SELECT id FROM dividends WHERE source = 't212_api'").all() as Array<{ id: string }>
    ).map((r) => r.id)
  );

  interface PreparedOrder {
    id: string;
    action: "BUY" | "SELL";
    executedAt: string;
    isin: string;
    ticker: string;
    name: string;
    qty: number;
    priceNative: number;
    currency: string;
    fxRate: number;
    totalEur: number;
    feeEur: number;
  }

  const fetchedOrders: PreparedOrder[] = [];
  let ordersNextCursor: string | null = backfillComplete
    ? "/equity/history/orders?limit=50"
    : getMeta("t212_orders_next_path") || "/equity/history/orders?limit=50";
  let ordersPausedByRateLimit = false;
  let ordersFetchSucceeded = false;
  let retryAfterSec: number | undefined;

  try {
    let page = 0;
    while (ordersNextCursor && page < MAX_SAFETY_PAGES_PER_SYNC) {
      page++;
      const { data: resp, rateLimit } = await t212Get<{
        items?: T212OrderHistoryItem[];
        nextPagePath?: string | null;
      }>(ordersNextCursor);
      ordersFetchSucceeded = true;

      const items = resp.items ?? [];
      let hitExisting = false;

      for (const item of items) {
        const orderObj = item.order;
        const fillObj = item.fill;
        const ticker = orderObj?.instrument?.ticker || orderObj?.ticker || item.ticker || "";
        const sideRaw = String(orderObj?.side || orderObj?.type || item.type || "").toUpperCase();
        const action: "BUY" | "SELL" = sideRaw.includes("SELL") ? "SELL" : "BUY";
        const qty = Math.abs(
          Number(fillObj?.quantity ?? orderObj?.filledQuantity ?? item.filledQuantity ?? 0)
        );
        if (!ticker || qty <= 0) continue;

        const executedAt =
          fillObj?.filledAt || item.order?.createdAt || item.dateModified || item.dateCreated || now;
        const id = `t212-ord-${fillObj?.id ?? item.order?.id ?? item.id ?? `${ticker}-${executedAt}`}`;

        if (backfillComplete && existingApiOrderIds.has(id)) {
          hitExisting = true;
          continue;
        }

        const instRow = instLookup.get(ticker);
        const isin = orderObj?.instrument?.isin || instRow?.isin || ticker;
        const name = orderObj?.instrument?.name || instRow?.name || ticker;
        const currency = orderObj?.instrument?.currency || instRow?.currency || "EUR";
        const priceNative = Number(fillObj?.price ?? item.fillPrice ?? 0);
        const fxRate = Number(fillObj?.walletImpact?.fxRate ?? 1) || 1;
        const totalEur = Math.abs(
          Number(fillObj?.walletImpact?.netValue ?? item.fillCost ?? (qty * priceNative) / fxRate)
        );
        const feeEur = (fillObj?.walletImpact?.taxes ?? []).reduce(
          (acc, t) => acc + Math.abs(Number(t.chargedAmount ?? 0)),
          0
        );

        fetchedOrders.push({
          id,
          action,
          executedAt,
          isin,
          ticker,
          name,
          qty,
          priceNative,
          currency,
          fxRate,
          totalEur,
          feeEur,
        });
      }

      if (hitExisting) {
        ordersNextCursor = null;
        break;
      }

      ordersNextCursor = normalizeNextPagePath(resp.nextPagePath);

      if (
        ordersNextCursor &&
        rateLimit &&
        typeof rateLimit.remaining === "number" &&
        rateLimit.remaining <= 1
      ) {
        ordersPausedByRateLimit = true;
        const wait = computeRetryAfterSec(rateLimit);
        if (wait !== undefined) {
          retryAfterSec = Math.max(retryAfterSec ?? 0, wait);
        }
        break;
      }
    }
  } catch (err) {
    warnings.push(`Order history sync warning: ${(err as Error).message}`);
    // Preserve cursor if we didn't finish backfill
    if (ordersNextCursor && !backfillComplete) {
      ordersPausedByRateLimit = true;
    }
  }

  // 5. Resumable Full-History / Incremental Pagination for Dividends
  interface PreparedDividend {
    id: string;
    paidOn: string;
    isin: string;
    ticker: string;
    name: string;
    quantity: number;
    netEur: number;
    currency: string;
    countryCode: string;
  }

  const fetchedDividends: PreparedDividend[] = [];
  let dividendsNextCursor: string | null = backfillComplete
    ? "/equity/history/dividends?limit=50"
    : getMeta("t212_dividends_next_path") || "/equity/history/dividends?limit=50";
  let dividendsPausedByRateLimit = false;
  let dividendsFetchSucceeded = false;

  try {
    let page = 0;
    while (dividendsNextCursor && page < MAX_SAFETY_PAGES_PER_SYNC) {
      page++;
      const { data: resp, rateLimit } = await t212Get<{
        items?: T212DividendItem[];
        nextPagePath?: string | null;
      }>(dividendsNextCursor);
      dividendsFetchSucceeded = true;

      const items = resp.items ?? [];
      let hitExisting = false;

      for (const div of items) {
        const ticker = div.instrument?.ticker || div.ticker || "";
        if (!ticker || !div.paidOn) continue;

        const id = `t212-div-${div.reference ?? `${ticker}-${div.paidOn}`}`;
        if (backfillComplete && existingApiDivIds.has(id)) {
          hitExisting = true;
          continue;
        }

        const instRow = instLookup.get(ticker);
        const isin = div.instrument?.isin || instRow?.isin || "";
        const country = getPtCountryFromIsin(isin);
        const netEur = Math.abs(Number(div.amountInEuro ?? div.amount ?? 0));

        fetchedDividends.push({
          id,
          paidOn: div.paidOn,
          isin: isin || ticker,
          ticker,
          name: div.instrument?.name || instRow?.name || ticker,
          quantity: Number(div.quantity ?? 0),
          netEur,
          currency: div.instrument?.currency || "EUR",
          countryCode: country.codePt,
        });
      }

      if (hitExisting) {
        dividendsNextCursor = null;
        break;
      }

      dividendsNextCursor = normalizeNextPagePath(resp.nextPagePath);

      if (
        dividendsNextCursor &&
        rateLimit &&
        typeof rateLimit.remaining === "number" &&
        rateLimit.remaining <= 1
      ) {
        dividendsPausedByRateLimit = true;
        const wait = computeRetryAfterSec(rateLimit);
        if (wait !== undefined) {
          retryAfterSec = Math.max(retryAfterSec ?? 0, wait);
        }
        break;
      }
    }
  } catch (err) {
    warnings.push(`Dividends sync warning: ${(err as Error).message}`);
    if (dividendsNextCursor && !backfillComplete) {
      dividendsPausedByRateLimit = true;
    }
  }

  // 5b. Best-effort Cash Transactions sync (/equity/history/transactions) for T212 savings-rate telemetry
  interface PreparedCashTx {
    id: string;
    occurredAt: string;
    eventType: "DEPOSIT" | "WITHDRAWAL";
    amountEur: number;
    notes: string | null;
  }
  const fetchedCashTxs: PreparedCashTx[] = [];
  let cashTxFetchSucceeded = false;
  try {
    const { data: txResp } = await t212Get<{
      items?: Array<{
        reference?: string;
        dateTime?: string;
        type?: string;
        amount?: number;
      }>;
    }>("/equity/history/transactions?limit=50");
    cashTxFetchSucceeded = true;
    for (const tx of txResp?.items ?? []) {
      const t = String(tx.type || "").toUpperCase();
      const rawAmt = Math.abs(Number(tx.amount ?? 0));
      if (!tx.dateTime || rawAmt <= 0) continue;
      if (t.includes("DEPOSIT")) {
        fetchedCashTxs.push({
          id: `t212-tx-${tx.reference ?? `${tx.dateTime}-${rawAmt}`}`,
          occurredAt: tx.dateTime,
          eventType: "DEPOSIT",
          amountEur: rawAmt,
          notes: "Synced from Trading 212 API",
        });
      } else if (t.includes("WITHDRAW")) {
        fetchedCashTxs.push({
          id: `t212-tx-${tx.reference ?? `${tx.dateTime}-${rawAmt}`}`,
          occurredAt: tx.dateTime,
          eventType: "WITHDRAWAL",
          amountEur: -rawAmt,
          notes: "Synced from Trading 212 API",
        });
      }
    }
  } catch {
    // Non-fatal: older keys or mock tests without /equity/history/transactions continue seamlessly
  }

  const hasMoreHistory = Boolean(
    ordersPausedByRateLimit ||
      dividendsPausedByRateLimit ||
      (!backfillComplete && (ordersNextCursor !== null || dividendsNextCursor !== null))
  );

  // 6. Commit all SQLite updates atomically in a single transaction
  // Never wipes source = 'csv' orders/dividends/splits/interest so CSV tax history coexists safely.
  const effectiveFreeCash =
    freeCashEur !== null ? freeCashEur : Number(getMeta("free_cash_eur") || "0");

  withTransaction((db) => {
    const upsertMeta = db.prepare(`
      INSERT INTO app_meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `);
    const removeMeta = db.prepare("DELETE FROM app_meta WHERE key = ?");

    // Upsert fetched instruments metadata
    if (fetchedInstruments && fetchedInstruments.length > 0) {
      const stmt = db.prepare(`
        INSERT INTO instruments (t212_ticker, isin, yahoo_symbol, name, asset_type, distribution, currency, ter, sector, region, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(t212_ticker) DO UPDATE SET
          isin = COALESCE(excluded.isin, instruments.isin),
          name = COALESCE(excluded.name, instruments.name),
          currency = COALESCE(excluded.currency, instruments.currency),
          updated_at = excluded.updated_at
      `);
      for (const inst of fetchedInstruments) {
        const known = KNOWN_UCITS_CATALOG.find(
          (k) => k.isin === inst.isin || k.t212Ticker === inst.ticker
        );
        const isEtf =
          (inst.type || "").toUpperCase().includes("ETF") ||
          Boolean(known && known.assetType !== "STOCK");
        stmt.run(
          inst.ticker,
          inst.isin ?? null,
          known?.yahooSymbol ?? null,
          inst.name || inst.shortName || inst.ticker,
          known?.assetType ?? (isEtf ? "ETF" : "STOCK"),
          known?.distribution ?? ((inst.name || "").includes("(Acc)") ? "Acc" : "Dist"),
          inst.currencyCode || "EUR",
          known?.ter ?? null,
          known?.sector ?? (isEtf ? "Broad Market" : "Equities"),
          known?.region ?? "Global",
          now
        );
      }
      upsertMeta.run("instruments_synced_at", now);
    }

    // Replace open positions cleanly with live T212 positions
    db.prepare("DELETE FROM positions").run();
    const insertPos = db.prepare(`
      INSERT INTO positions (
        id, source, t212_ticker, yahoo_symbol, isin, name, asset_type, distribution, currency, ter, sector, region, quantity, avg_cost_eur, current_price_eur, prev_close_eur, fx_rate, updated_at
      ) VALUES (?, 't212_api', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateInstYahoo = db.prepare(
      "UPDATE instruments SET yahoo_symbol = ? WHERE t212_ticker = ? AND yahoo_symbol IS NULL"
    );

    for (const pos of posArray) {
      const ticker = pos.ticker || pos.instrument?.ticker || "";
      if (!ticker || !pos.quantity || pos.quantity <= 0) continue;

      const instRow = instLookup.get(ticker);
      const isin = pos.instrument?.isin || instRow?.isin || "";
      const yahooSymbol = resolvedPositionSymbols.get(ticker) ?? ticker;

      updateInstYahoo.run(yahooSymbol, ticker);

      const totalCostEur =
        pos.walletImpact?.totalCost ??
        pos.quantity * (pos.averagePricePaid ?? pos.averagePrice ?? 0);
      const currentValueEur =
        pos.walletImpact?.currentValue ?? pos.quantity * (pos.currentPrice ?? 0);
      const avgCostEur = pos.quantity > 0 ? totalCostEur / pos.quantity : 0;
      const currentPriceEur =
        pos.quantity > 0 ? currentValueEur / pos.quantity : pos.currentPrice ?? avgCostEur;

      const known = KNOWN_UCITS_CATALOG.find((k) => k.isin === isin || k.t212Ticker === ticker);

      insertPos.run(
        `t212-pos-${ticker}`,
        ticker,
        yahooSymbol,
        isin || ticker,
        pos.instrument?.name || instRow?.name || known?.name || ticker,
        instRow?.assetType || known?.assetType || "ETF",
        instRow?.distribution || known?.distribution || "Acc",
        pos.instrument?.currency || instRow?.currency || "EUR",
        instRow?.ter ?? known?.ter ?? null,
        instRow?.sector || known?.sector || "Broad Market",
        instRow?.region || known?.region || "Global",
        pos.quantity,
        avgCostEur,
        currentPriceEur,
        currentPriceEur,
        1,
        now
      );
    }

    // Clear demo tax rows once real API data syncs (never touching source = 'csv')
    if (ordersFetchSucceeded) {
      db.prepare("DELETE FROM orders WHERE source = 'demo'").run();
      db.prepare("DELETE FROM corporate_actions WHERE source = 'demo'").run();
    }
    if (dividendsFetchSucceeded) {
      db.prepare("DELETE FROM dividends WHERE source = 'demo'").run();
      db.prepare("DELETE FROM cash_interest WHERE source = 'demo'").run();
    }
    if (cashTxFetchSucceeded) {
      db.prepare("DELETE FROM t212_cash_events WHERE source = 'demo'").run();
    }
    if (fetchedCashTxs.length > 0) {
      const insertCashTx = db.prepare(`
        INSERT OR REPLACE INTO t212_cash_events (
          id, source, occurred_at, event_type, amount_eur, merchant, notes
        ) VALUES (?, 't212_api', ?, ?, ?, NULL, ?)
      `);
      for (const ct of fetchedCashTxs) {
        insertCashTx.run(ct.id, ct.occurredAt, ct.eventType, ct.amountEur, ct.notes);
      }
    }

    // Upsert synced API orders
    if (fetchedOrders.length > 0) {
      const insertOrder = db.prepare(`
        INSERT OR REPLACE INTO orders (
          id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur, notes
        ) VALUES (?, 't212_api', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `);
      for (const o of fetchedOrders) {
        insertOrder.run(
          o.id,
          o.action,
          o.executedAt,
          o.isin,
          o.ticker,
          o.name,
          o.qty,
          o.priceNative,
          o.currency,
          o.fxRate,
          o.totalEur,
          o.feeEur,
          "Synced from Trading 212 API"
        );
      }
    }

    // Upsert synced API dividends
    if (fetchedDividends.length > 0) {
      const insertDiv = db.prepare(`
        INSERT OR REPLACE INTO dividends (
          id, source, paid_at, isin, t212_ticker, name, quantity, gross_eur, withholding_tax_eur, net_eur, currency, country_code
        ) VALUES (?, 't212_api', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const d of fetchedDividends) {
        insertDiv.run(
          d.id,
          d.paidOn,
          d.isin,
          d.ticker,
          d.name,
          d.quantity,
          d.netEur,
          0,
          d.netEur,
          d.currency,
          d.countryCode
        );
      }
    }

    // Persist pagination cursors / completion flag
    if (ordersNextCursor) {
      upsertMeta.run("t212_orders_next_path", ordersNextCursor);
    } else if (ordersFetchSucceeded) {
      removeMeta.run("t212_orders_next_path");
    }

    if (dividendsNextCursor) {
      upsertMeta.run("t212_dividends_next_path", dividendsNextCursor);
    } else if (dividendsFetchSucceeded) {
      removeMeta.run("t212_dividends_next_path");
    }

    if (!hasMoreHistory && ordersFetchSucceeded && dividendsFetchSucceeded) {
      upsertMeta.run("t212_history_backfill_complete", "true");
    }

    upsertMeta.run("data_source", "t212_api");
    upsertMeta.run("free_cash_eur", effectiveFreeCash.toFixed(2));
    upsertMeta.run("last_sync_at", now);
  });

  // Always remind user about T212 API WHT omission when using API tax data
  if (csvOrderCount > 0) {
    warnings.push(
      "Live positions & free cash refreshed from Trading 212 API. Your previously uploaded CSV remains intact and authoritative for Portugal IRS FIFO & Quadro 8 tax calculations."
    );
  } else {
    warnings.push(
      "Trading 212 API omits foreign dividend withholding tax (WHT) and stock split details. Upload a Trading 212 CSV in the Portugal IRS Tax Center before filing Quadro 8."
    );
  }

  return {
    syncedAt: now,
    env: getT212Env(),
    positionsCount: posArray.length,
    ordersCount: fetchedOrders.length,
    dividendsCount: fetchedDividends.length,
    freeCashEur: effectiveFreeCash,
    hasMoreHistory,
    retryAfterSec,
    warnings,
  };
}
