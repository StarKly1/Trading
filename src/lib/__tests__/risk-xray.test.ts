import { describe, expect, it } from "vitest";
import { computePortfolioRiskXRay } from "../risk-xray";
import type { EnrichedPosition, PortfolioSnapshot } from "../types";

function makePos(overrides: Partial<EnrichedPosition>): EnrichedPosition {
  return {
    id: overrides.id ?? "p1",
    source: "t212_api",
    t212Ticker: overrides.t212Ticker ?? overrides.yahooSymbol ?? "VWCEd_EQ",
    yahooSymbol: overrides.yahooSymbol ?? "VWCE.DE",
    isin: overrides.isin ?? "IE00BK5BQT80",
    name: overrides.name ?? "Vanguard FTSE All-World UCITS ETF",
    assetType: overrides.assetType ?? "ETF",
    distribution: "Acc",
    currency: overrides.currency ?? "EUR",
    ter: overrides.ter ?? 0.22,
    sector: overrides.sector ?? "Broad Market",
    region: overrides.region ?? "Global",
    quantity: 100,
    avgCostEur: 100,
    currentPriceEur: 120,
    prevCloseEur: 119,
    fxRate: 1,
    updatedAt: "2026-11-24T00:00:00Z",
    investedEur: 10000,
    marketValueEur: overrides.marketValueEur ?? 12000,
    unrealizedPnlEur: 2000,
    unrealizedPnlPct: 20,
    dayChangeEur: 100,
    dayChangePct: 0.84,
    weightPct: overrides.weightPct ?? 60,
    liveQuoteStatus: "live",
  };
}

function makeSnapshot(positions: EnrichedPosition[], freeCashEur = 1000): PortfolioSnapshot {
  const posVal = positions.reduce((s, p) => s + p.marketValueEur, 0);
  return {
    dataSource: "t212_api",
    t212Env: "live",
    t212Configured: true,
    geminiConfigured: true,
    lastSyncAt: "2026-11-24T00:00:00Z",
    rateLimit: null,
    kpis: {
      totalValueEur: posVal + freeCashEur,
      investedEur: posVal * 0.9,
      freeCashEur,
      positionsValueEur: posVal,
      unrealizedPnlEur: posVal * 0.1,
      unrealizedPnlPct: 11.1,
      dayChangeEur: 50,
      dayChangePct: 0.25,
      weightedTerPct: 0.35,
    },
    positions,
    allocations: {
      byHolding: [],
      byAssetType: [],
      bySector: [],
      byRegion: [],
      byCurrency: [],
    },
    topMovers: { gainers: [], losers: [] },
    watchlist: [],
  };
}

describe("Portfolio Overlap, Correlation & Hidden Risk X-Ray", () => {
  it("detects true decorrelation across VWCE + DBMFE + CATB and uncovers hidden USD FX risk", () => {
    const snap = makeSnapshot(
      [
        makePos({
          id: "1",
          yahooSymbol: "VWCE.DE",
          isin: "IE00BK5BQT80",
          name: "Vanguard FTSE All-World UCITS ETF",
          marketValueEur: 12000,
          weightPct: 60,
        }),
        makePos({
          id: "2",
          yahooSymbol: "DBMFE.PA",
          isin: "IE0006224777",
          name: "iMGP DBi Managed Futures UCITS ETF",
          marketValueEur: 4000,
          weightPct: 20,
        }),
        makePos({
          id: "3",
          yahooSymbol: "CATB.MI",
          isin: "IE0001234567",
          name: "King Ridge UCITS Catastrophe Bond ETF",
          marketValueEur: 4000,
          weightPct: 20,
        }),
      ],
      1000
    );

    const xray = computePortfolioRiskXRay(snap, []);

    // All listed in EUR, yet underlying economic USD exposure is high (>55%)
    expect(xray.listingCurrencyExposure[0].label).toBe("EUR");
    expect(xray.listingCurrencyExposure[0].weightPct).toBe(100);
    expect(xray.unhedgedUsdPct).toBeGreaterThan(55);

    // Correlation across Equities / Managed Futures / Cat Bonds is near-zero / negative
    expect(xray.correlation.weightedAvgPairwiseCorr).toBeLessThan(0.1);
    expect(xray.concentration.diversificationScore).toBeGreaterThanOrEqual(70);

    // All 4 stress scenarios computed
    expect(xray.stressTests).toHaveLength(4);
    const eqCrash = xray.stressTests.find((s) => s.id === "equity_crash");
    expect(eqCrash).toBeDefined();
    // Equity crash impact (-30% of 12k = -3600, +10% of 4k CTA = +400, -1% of 4k Cat = -40 -> -3240)
    expect(eqCrash?.estimatedImpactEur).toBe(-3240);
  });

  it("flags equity overlap when holding VWCE alongside S&P 500 VUAA", () => {
    const snap = makeSnapshot([
      makePos({ id: "1", yahooSymbol: "VWCE.DE", marketValueEur: 5000, weightPct: 50 }),
      makePos({
        id: "2",
        yahooSymbol: "VUAA.DE",
        isin: "IE00BFMXXD54",
        name: "Vanguard S&P 500 UCITS ETF",
        marketValueEur: 5000,
        weightPct: 50,
      }),
    ]);

    const xray = computePortfolioRiskXRay(snap, []);
    expect(xray.correlation.weightedAvgPairwiseCorr).toBeGreaterThan(0.9);
    expect(
      xray.overlapFlags.some((f) => f.title.toLowerCase().includes("overlap"))
    ).toBe(true);
  });
});
