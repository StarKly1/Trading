import {
  getDataSourceMode,
  getDb,
  getMeta,
  getRateLimitState,
} from "./db";
import { isGeminiConfigured } from "./gemini";
import { getT212Env, isT212Configured, syncFromTrading212 } from "./t212";
import type {
  AllocationSlice,
  EnrichedPosition,
  PortfolioSnapshot,
  PositionRecord,
  WatchlistItem,
} from "./types";
import { getFxRatesToEur, getQuotesBatch } from "./yahoo";

const PALETTE = [
  "#111110", // ink-1
  "#3d3c38", // ink-2
  "#68665f", // ink-3
  "#8e8b82", // ink-4
  "#b2aea4", // ink-5
  "#cec9be", // ink-6
  "#e5482e", // vermilion accent
  "#15803d", // forest
  "#57534e", // warm charcoal
];

function groupToSlices(
  items: Array<{ label: string; value: number; sublabel?: string }>,
  total: number
): AllocationSlice[] {
  const map = new Map<string, { value: number; sublabel?: string }>();
  for (const item of items) {
    const cur = map.get(item.label) ?? { value: 0, sublabel: item.sublabel };
    cur.value += item.value;
    map.set(item.label, cur);
  }
  return Array.from(map.entries())
    .sort((a, b) => b[1].value - a[1].value)
    .map(([name, info], idx) => ({
      name,
      valueEur: Number(info.value.toFixed(2)),
      weightPct: total > 0 ? Number(((info.value / total) * 100).toFixed(2)) : 0,
      color: PALETTE[idx % PALETTE.length],
      sublabel: info.sublabel,
    }));
}

let autoSyncAttempted = false;

export async function getPortfolioSnapshot(options?: {
  refreshLiveQuotes?: boolean;
}): Promise<PortfolioSnapshot> {
  const db = getDb();
  let dataSource = getDataSourceMode();

  // Auto-switch from demo mode to live T212 API once keys are added
  if (isT212Configured() && dataSource === "demo" && !autoSyncAttempted) {
    autoSyncAttempted = true;
    try {
      await syncFromTrading212();
      dataSource = getDataSourceMode();
    } catch {
      // Fall back gracefully to existing SQLite rows if T212 is temporarily unreachable
    }
  }

  const rawPositions = db
    .prepare("SELECT * FROM positions WHERE quantity > 0 ORDER BY (quantity * current_price_eur) DESC")
    .all() as Array<Record<string, unknown>>;

  const basePositions: PositionRecord[] = rawPositions.map((r) => ({
    id: String(r.id),
    source: r.source as PositionRecord["source"],
    t212Ticker: String(r.t212_ticker),
    yahooSymbol: String(r.yahoo_symbol),
    isin: String(r.isin),
    name: String(r.name),
    assetType: (r.asset_type as PositionRecord["assetType"]) || "ETF",
    distribution: (r.distribution as PositionRecord["distribution"]) || "Acc",
    currency: String(r.currency || "EUR"),
    ter: r.ter !== null && r.ter !== undefined ? Number(r.ter) : null,
    sector: String(r.sector || "Broad Market"),
    region: String(r.region || "Global"),
    quantity: Number(r.quantity),
    avgCostEur: Number(r.avg_cost_eur),
    currentPriceEur: Number(r.current_price_eur),
    prevCloseEur: Number(r.prev_close_eur),
    fxRate: Number(r.fx_rate || 1),
    updatedAt: String(r.updated_at),
  }));

  const rawWatchlist = db
    .prepare("SELECT yahoo_symbol, name, isin, asset_type, added_at FROM watchlist ORDER BY added_at ASC")
    .all() as Array<Record<string, unknown>>;

  const watchlistBase: WatchlistItem[] = rawWatchlist.map((w) => ({
    yahooSymbol: String(w.yahoo_symbol),
    name: String(w.name),
    isin: w.isin ? String(w.isin) : null,
    assetType: String(w.asset_type || "ETF"),
    addedAt: String(w.added_at),
  }));

  // Fetch live/cached quotes via Yahoo Finance for positions + watchlist
  const allSymbols = [
    ...basePositions.map((p) => p.yahooSymbol),
    ...watchlistBase.map((w) => w.yahooSymbol),
  ];

  const quoteMap =
    options?.refreshLiveQuotes === false ? new Map() : await getQuotesBatch(allSymbols);

  const currenciesNeeded: string[] = [];
  for (const q of quoteMap.values()) {
    if (q.currency && q.currency !== "EUR") {
      currenciesNeeded.push(q.currency);
    }
  }
  const fxRates = await getFxRatesToEur(currenciesNeeded);

  const updatePriceStmt = db.prepare(
    "UPDATE positions SET current_price_eur = ?, prev_close_eur = ?, updated_at = ? WHERE id = ?"
  );
  const nowIso = new Date().toISOString();

  // Enrich positions
  const enrichedPreWeight: Array<Omit<EnrichedPosition, "weightPct">> = basePositions.map((pos) => {
    const q = quoteMap.get(pos.yahooSymbol);
    let currentPriceEur = pos.currentPriceEur;
    let prevCloseEur = pos.prevCloseEur;
    let liveQuoteStatus: "live" | "cached" | "fallback" = "fallback";

    if (q && q.source !== "fallback" && q.price > 0) {
      const divisor = fxRates[q.currency] || 1;
      currentPriceEur = Number((q.price / divisor).toFixed(4));
      prevCloseEur = Number((q.prevClose / divisor).toFixed(4));
      liveQuoteStatus = q.source;

      // Persist latest EUR mark so Tax-Loss Harvesting uses fresh prices
      try {
        updatePriceStmt.run(currentPriceEur, prevCloseEur, nowIso, pos.id);
      } catch {
        // non-fatal
      }
    }

    const investedEur = pos.quantity * pos.avgCostEur;
    const marketValueEur = pos.quantity * currentPriceEur;
    const unrealizedPnlEur = marketValueEur - investedEur;
    const unrealizedPnlPct = investedEur > 0 ? (unrealizedPnlEur / investedEur) * 100 : 0;
    const dayChangeEur = pos.quantity * (currentPriceEur - prevCloseEur);
    const dayChangePct =
      prevCloseEur > 0 ? ((currentPriceEur - prevCloseEur) / prevCloseEur) * 100 : 0;

    return {
      ...pos,
      currentPriceEur: Number(currentPriceEur.toFixed(2)),
      prevCloseEur: Number(prevCloseEur.toFixed(2)),
      investedEur: Number(investedEur.toFixed(2)),
      marketValueEur: Number(marketValueEur.toFixed(2)),
      unrealizedPnlEur: Number(unrealizedPnlEur.toFixed(2)),
      unrealizedPnlPct: Number(unrealizedPnlPct.toFixed(2)),
      dayChangeEur: Number(dayChangeEur.toFixed(2)),
      dayChangePct: Number(dayChangePct.toFixed(2)),
      liveQuoteStatus,
    };
  });

  const positionsValueEur = enrichedPreWeight.reduce((s, p) => s + p.marketValueEur, 0);
  const investedEur = enrichedPreWeight.reduce((s, p) => s + p.investedEur, 0);
  const freeCashEur = Number(getMeta("free_cash_eur") || "0");
  const totalValueEur = positionsValueEur + freeCashEur;
  const unrealizedPnlEur = positionsValueEur - investedEur;
  const unrealizedPnlPct = investedEur > 0 ? (unrealizedPnlEur / investedEur) * 100 : 0;
  const dayChangeEur = enrichedPreWeight.reduce((s, p) => s + p.dayChangeEur, 0);
  const prevPositionsValueEur = positionsValueEur - dayChangeEur;
  const dayChangePct = prevPositionsValueEur > 0 ? (dayChangeEur / prevPositionsValueEur) * 100 : 0;

  const positions: EnrichedPosition[] = enrichedPreWeight
    .map((p) => ({
      ...p,
      weightPct: positionsValueEur > 0 ? Number(((p.marketValueEur / positionsValueEur) * 100).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.marketValueEur - a.marketValueEur);

  // Weighted TER across ETFs (and portfolio-wide)
  const weightedTerPct =
    positionsValueEur > 0
      ? Number(
          (
            positions.reduce(
              (sum, p) => sum + (p.ter ?? 0) * (p.marketValueEur / positionsValueEur),
              0
            )
          ).toFixed(3)
        )
      : 0;

  // Allocations
  const topHoldingsRaw = positions.slice(0, 7).map((p) => ({
    label: p.yahooSymbol,
    value: p.marketValueEur,
    sublabel: p.name,
  }));
  const otherHoldingsVal = positions.slice(7).reduce((s, p) => s + p.marketValueEur, 0);
  if (otherHoldingsVal > 0) {
    topHoldingsRaw.push({ label: "Other", value: otherHoldingsVal, sublabel: "Remaining positions" });
  }

  const byHolding = groupToSlices(topHoldingsRaw, positionsValueEur);

  const byAssetType = groupToSlices(
    positions.map((p) => ({
      label:
        p.assetType === "STOCK"
          ? "Individual Stocks"
          : p.assetType === "BOND_ETF"
            ? `Bond ETF (${p.distribution})`
            : `Equity ETF (${p.distribution})`,
      value: p.marketValueEur,
    })),
    positionsValueEur
  );

  const bySector = groupToSlices(
    positions.map((p) => ({ label: p.sector, value: p.marketValueEur })),
    positionsValueEur
  );

  const byRegion = groupToSlices(
    positions.map((p) => ({ label: p.region, value: p.marketValueEur })),
    positionsValueEur
  );

  const byCurrency = groupToSlices(
    [
      ...positions.map((p) => ({ label: p.currency, value: p.marketValueEur })),
      ...(freeCashEur > 0 ? [{ label: "EUR", value: freeCashEur }] : []),
    ],
    totalValueEur
  );

  // Top movers
  const sortedByDay = [...positions].sort((a, b) => b.dayChangePct - a.dayChangePct);
  const gainers = sortedByDay.filter((p) => p.dayChangePct >= 0).slice(0, 4);
  const losers = [...sortedByDay].reverse().filter((p) => p.dayChangePct < 0).slice(0, 4);

  // Watchlist enrichment
  const watchlist: WatchlistItem[] = watchlistBase.map((w) => {
    const q = quoteMap.get(w.yahooSymbol);
    return {
      ...w,
      name: q?.name && q.source !== "fallback" ? q.name : w.name,
      price: q ? Number(q.price.toFixed(2)) : undefined,
      currency: q?.currency || "EUR",
      dayChangePct: q ? Number(q.changePct.toFixed(2)) : 0,
      dayChangeAbs: q ? Number(q.changeAbs.toFixed(2)) : 0,
    };
  });

  return {
    dataSource,
    t212Env: getT212Env(),
    t212Configured: isT212Configured(),
    geminiConfigured: isGeminiConfigured(),
    lastSyncAt: getMeta("last_sync_at"),
    rateLimit: getRateLimitState(),
    kpis: {
      totalValueEur: Number(totalValueEur.toFixed(2)),
      investedEur: Number(investedEur.toFixed(2)),
      freeCashEur: Number(freeCashEur.toFixed(2)),
      positionsValueEur: Number(positionsValueEur.toFixed(2)),
      unrealizedPnlEur: Number(unrealizedPnlEur.toFixed(2)),
      unrealizedPnlPct: Number(unrealizedPnlPct.toFixed(2)),
      dayChangeEur: Number(dayChangeEur.toFixed(2)),
      dayChangePct: Number(dayChangePct.toFixed(2)),
      weightedTerPct,
    },
    positions,
    allocations: {
      byHolding,
      byAssetType,
      bySector,
      byRegion,
      byCurrency,
    },
    topMovers: { gainers, losers },
    watchlist,
  };
}
