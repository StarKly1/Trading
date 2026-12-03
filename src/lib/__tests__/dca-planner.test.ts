import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeDb } from "../db";
import { computeDcaPlan } from "../dca-math";
import {
  getSavedMonthlyContributionEur,
  getSavedTargetAllocations,
  saveTargetAllocations,
} from "../dca-planner";

const SAMPLE_POSITIONS = [
  {
    yahooSymbol: "VWCE.DE",
    isin: "IE00BK5BQT80",
    name: "Vanguard FTSE All-World",
    assetType: "ETF" as const,
    currentPriceEur: 125,
    marketValueEur: 8000, // 80%
  },
  {
    yahooSymbol: "DBMFE.PA",
    isin: "LU2951555407",
    name: "iMGP DBi Managed Futures",
    assetType: "ETF" as const,
    currentPriceEur: 25,
    marketValueEur: 1500, // 15%
  },
  {
    yahooSymbol: "CATB.MI",
    isin: "IE000X0K0Q01",
    name: "King Ridge Catastrophe Bond",
    assetType: "BOND_ETF" as const,
    currentPriceEur: 10,
    marketValueEur: 500, // 5%
  },
];

describe("Smart Monthly DCA & Buy-Only Rebalance Planner", () => {
  let tmpDbPath: string | null = null;

  afterEach(() => {
    closeDb();
    delete process.env.SQLITE_DB_PATH;
    if (tmpDbPath && fs.existsSync(tmpDbPath)) {
      fs.rmSync(tmpDbPath, { force: true });
      fs.rmSync(`${tmpDbPath}-wal`, { force: true });
      fs.rmSync(`${tmpDbPath}-shm`, { force: true });
    }
    tmpDbPath = null;
  });

  it("allocates 100% of cash via water-filling to most underweight holdings with zero sells", () => {
    // Targets: 60% VWCE (currently 80% overweight), 25% DBMFE (15% under), 15% CATB (5% under)
    // Coverage ratios V_i / w_i:
    //   CATB:  500 / 0.15 = 3,333.33
    //   DBMFE: 1500 / 0.25 = 6,000.00
    //   VWCE:  8000 / 0.60 = 13,333.33
    // Cost to bring CATB up to DBMFE's ratio (6000): (6000 - 3333.3333) * 0.15 = €400.00
    // Remaining €600 splits across CATB (0.15) and DBMFE (0.25) -> 0.15/0.40 = 37.5% (€225) and 0.25/0.40 = 62.5% (€375)
    // Expected exact buy amounts: CATB €625.00, DBMFE €375.00, VWCE €0.00
    const plan = computeDcaPlan({
      positions: SAMPLE_POSITIONS,
      targets: [
        { symbol: "VWCE.DE", targetWeightPct: 60 },
        { symbol: "DBMFE.PA", targetWeightPct: 25 },
        { symbol: "CATB.MI", targetWeightPct: 15 },
      ],
      monthlyContributionEur: 1000,
      freeCashEur: 200,
      includeFreeCash: false,
    });

    const bySym = new Map(plan.rows.map((r) => [r.symbol, r]));
    expect(bySym.get("VWCE.DE")!.buyAmountEur).toBe(0);
    expect(bySym.get("CATB.MI")!.buyAmountEur).toBe(625);
    expect(bySym.get("DBMFE.PA")!.buyAmountEur).toBe(375);

    const totalBuy = plan.rows.reduce((s, r) => s + r.buyAmountEur, 0);
    expect(totalBuy).toBeCloseTo(1000, 2);
    expect(plan.totalDriftAfterPct).toBeLessThan(plan.totalDriftBeforePct);
    expect(plan.sellVolumeAvoidedEur).toBeGreaterThan(0);
    // Max coverage = 8000 / 0.60 = 13,333.33 -> cash needed = 3,333.33 -> ceil(3333.33 / 1000) = 4 months
    expect(plan.estimatedMonthsToZeroDrift).toBe(4);
  });

  it("includes free cash when toggled and computes exact fractional shares", () => {
    const plan = computeDcaPlan({
      positions: SAMPLE_POSITIONS,
      targets: [
        { symbol: "VWCE.DE", targetWeightPct: 60 },
        { symbol: "DBMFE.PA", targetWeightPct: 25 },
        { symbol: "CATB.MI", targetWeightPct: 15 },
      ],
      monthlyContributionEur: 500,
      freeCashEur: 500,
      includeFreeCash: true,
    });

    expect(plan.deployableCashEur).toBe(1000);
    const catb = plan.rows.find((r) => r.symbol === "CATB.MI")!;
    expect(catb.buyAmountEur).toBe(625);
    expect(catb.estimatedShares).toBe(62.5); // €625 / €10
  });

  it("returns null months-to-zero-drift when a held asset has 0% target", () => {
    const plan = computeDcaPlan({
      positions: SAMPLE_POSITIONS,
      targets: [
        { symbol: "VWCE.DE", targetWeightPct: 70 },
        { symbol: "DBMFE.PA", targetWeightPct: 30 },
        { symbol: "CATB.MI", targetWeightPct: 0 },
      ],
      monthlyContributionEur: 500,
      freeCashEur: 0,
    });
    expect(plan.estimatedMonthsToZeroDrift).toBeNull();
    expect(plan.rows.find((r) => r.symbol === "CATB.MI")!.buyAmountEur).toBe(0);
  });

  it("persists target allocations and monthly contribution in isolated SQLite", () => {
    tmpDbPath = path.join(os.tmpdir(), `t212-dca-test-${Date.now()}.sqlite`);
    process.env.SQLITE_DB_PATH = tmpDbPath;

    const saved = saveTargetAllocations(
      [
        { symbol: "vwce.de", isin: "IE00BK5BQT80", name: "Vanguard All-World", targetWeightPct: 65 },
        { symbol: "dbmfe.pa", isin: "LU2951555407", name: "DBi Managed Futures", targetWeightPct: 20 },
        { symbol: "catb.mi", isin: "IE000X0K0Q01", name: "Catastrophe Bond", targetWeightPct: 15 },
      ],
      750
    );

    expect(saved).toHaveLength(3);
    expect(getSavedTargetAllocations().map((t) => t.symbol)).toEqual([
      "VWCE.DE",
      "DBMFE.PA",
      "CATB.MI",
    ]);
    expect(getSavedMonthlyContributionEur()).toBe(750);
  });
});
