import { describe, expect, it } from "vitest";
import type { OpenFifoHoldingGroup } from "../types";
import {
  findUpcomingHoldingMilestones,
  simulateHypotheticalSale,
} from "../what-if-sell-math";

const SAMPLE_ETF_HOLDING: OpenFifoHoldingGroup = {
  isin: "IE00BK5BQT80",
  t212Ticker: "VWCEd_EQ",
  yahooSymbol: "VWCE.DE",
  name: "Vanguard FTSE All-World UCITS ETF",
  assetType: "ETF",
  countryIso2: "IE",
  countryCodePt: "372",
  countryNamePt: "Irlanda",
  totalQty: 20,
  avgCostEur: 105,
  currentPriceEur: 140,
  marketValueEur: 2800,
  lots: [
    {
      lotId: "lot-old",
      isin: "IE00BK5BQT80",
      t212Ticker: "VWCEd_EQ",
      yahooSymbol: "VWCE.DE",
      name: "Vanguard FTSE All-World UCITS ETF",
      assetType: "ETF",
      countryIso2: "IE",
      countryCodePt: "372",
      countryNamePt: "Irlanda",
      acquiredAt: "2024-06-15T12:00:00Z",
      acquiredDateStr: "2024-06-15",
      remainingQty: 10,
      unitCostEur: 100,
      unitBuyFeeEur: 0,
    },
    {
      lotId: "lot-new",
      isin: "IE00BK5BQT80",
      t212Ticker: "VWCEd_EQ",
      yahooSymbol: "VWCE.DE",
      name: "Vanguard FTSE All-World UCITS ETF",
      assetType: "ETF",
      countryIso2: "IE",
      countryCodePt: "372",
      countryNamePt: "Irlanda",
      acquiredAt: "2026-01-10T12:00:00Z",
      acquiredDateStr: "2026-01-10",
      remainingQty: 10,
      unitCostEur: 110,
      unitBuyFeeEur: 0,
    },
  ],
};

describe("What-If Sell FIFO Simulator & Wait-Clock Alerts", () => {
  it("consumes oldest FIFO lot first and flags imminent 2Y 10% exclusion wait-clock alert", () => {
    // Selling 10 shares on 2026-06-01: lot-old is 15 days shy of 2Y+1d (2026-06-16)
    const res = simulateHypotheticalSale({
      holding: SAMPLE_ETF_HOLDING,
      mode: "shares",
      amount: 10,
      saleDateStr: "2026-06-01",
      salePriceEur: 140,
      taxRatePct: 28,
    });

    expect(res.matchedLots).toHaveLength(1);
    expect(res.matchedLots[0].lotId).toBe("lot-old");
    expect(res.matchedLots[0].exclusionRatePct).toBe(0);
    expect(res.totalGrossGainLossEur).toBe(400);
    expect(res.estimatedTaxEur).toBe(112); // 400 * 28%

    // Wait-clock alert should point to 2026-06-16 (15 days wait, saving €11.20)
    const twoYearAlert = res.waitAlerts.find((a) => a.milestoneLabel === "2Y (10% Exclusion)");
    expect(twoYearAlert).toBeDefined();
    expect(twoYearAlert?.targetDateStr).toBe("2026-06-16");
    expect(twoYearAlert?.daysToWait).toBe(15);
    expect(twoYearAlert?.estimatedTaxSavedEur).toBe(11.2);
  });

  it("applies 10% Art. 43.º exclusion once strictly > 2 calendar years have elapsed", () => {
    const res = simulateHypotheticalSale({
      holding: SAMPLE_ETF_HOLDING,
      mode: "shares",
      amount: 10,
      saleDateStr: "2026-06-16",
      salePriceEur: 140,
      taxRatePct: 28,
    });

    expect(res.matchedLots[0].exclusionRatePct).toBe(10);
    expect(res.totalExcludedEur).toBe(40);
    expect(res.totalTaxableGainLossEur).toBe(360);
    expect(res.estimatedTaxEur).toBe(100.8);
    expect(res.hasArt50Adjustment).toBe(false); // ETFs excluded from Art. 50.º
  });

  it("applies Art. 50.º monetary devaluation ONLY to corporate STOCK held >24m and flags <365d short-term", () => {
    const stockHolding: OpenFifoHoldingGroup = {
      ...SAMPLE_ETF_HOLDING,
      isin: "US5949181045",
      yahooSymbol: "MSFT",
      name: "Microsoft Corp",
      assetType: "STOCK",
      countryIso2: "US",
      countryCodePt: "840",
      countryNamePt: "Estados Unidos da América",
      lots: [
        {
          ...SAMPLE_ETF_HOLDING.lots[0],
          isin: "US5949181045",
          yahooSymbol: "MSFT",
          assetType: "STOCK",
          acquiredAt: "2021-03-01T12:00:00Z",
          acquiredDateStr: "2021-03-01",
          remainingQty: 5,
          unitCostEur: 200,
        },
        {
          ...SAMPLE_ETF_HOLDING.lots[1],
          isin: "US5949181045",
          yahooSymbol: "MSFT",
          assetType: "STOCK",
          acquiredAt: "2026-03-01T12:00:00Z",
          acquiredDateStr: "2026-03-01",
          remainingQty: 5,
          unitCostEur: 300,
        },
      ],
    };

    const res = simulateHypotheticalSale({
      holding: stockHolding,
      mode: "shares",
      amount: 8,
      saleDateStr: "2026-06-01",
      salePriceEur: 400,
      applyInflationCoeff: true,
      taxRatePct: 28,
    });

    expect(res.matchedLots).toHaveLength(2);
    expect(res.matchedLots[0].inflationEligible).toBe(true);
    expect(res.matchedLots[0].inflationCoefficient).toBeGreaterThan(1);
    expect(res.matchedLots[0].exclusionRatePct).toBe(20); // >= 5y
    expect(res.matchedLots[1].shortTermEnglobamentoFlag).toBe(true); // < 365d
    expect(res.hasShortTermRisk).toBe(true);
    expect(res.hasArt50Adjustment).toBe(true);
  });

  it("discovers upcoming 90-day holding-period milestones across open lots", () => {
    const milestones = findUpcomingHoldingMilestones([SAMPLE_ETF_HOLDING], "2026-06-01", 90);
    expect(milestones.some((m) => m.targetDateStr === "2026-06-16" && m.daysUntil === 15)).toBe(
      true
    );
  });
});
