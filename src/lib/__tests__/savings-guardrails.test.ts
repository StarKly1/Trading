import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importTrading212Csv } from "../csv-parser";
import { closeDb, getDb } from "../db";
import { buildSavingsGuardrailTelemetry, saveTelemetrySettings } from "../savings-guardrails";

vi.mock("../yahoo", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../yahoo")>();
  return {
    ...actual,
    resolveYahooSymbolByIsin: vi.fn(async (_isin: string, ticker: string) => ticker),
  };
});

let tmpDbPath = "";

beforeEach(() => {
  tmpDbPath = path.join(
    os.tmpdir(),
    `t212-telemetry-test-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`
  );
  process.env.SQLITE_DB_PATH = tmpDbPath;
  getDb();
});

afterEach(() => {
  closeDb();
  for (const suffix of ["", "-wal", "-shm"]) {
    const p = `${tmpDbPath}${suffix}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  delete process.env.SQLITE_DB_PATH;
});

describe("savings-guardrails telemetry", () => {
  it("separates pre-cutoff seed capital, recognizes internal savings transfers, and tracks zero-sell window", async () => {
    const csv = [
      "Action,Time (UTC),ISIN,Ticker,Name,Notes,ID,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total,Currency (Total),Merchant name",
      "Deposit,2026-01-05 10:00:00+00:00,,,,Initial transfer,dep-seed,0,0,EUR,1,3000.00,EUR,",
      "Deposit,2026-01-10 12:00:00+00:00,,,,Free Shares Promotion,dep-promo,0,0,EUR,1,15.00,EUR,",
      "Deposit,2026-01-28 10:00:00+00:00,,,,Bank Transfer,dep-jan,0,0,EUR,1,900.00,EUR,",
      "Card debit,2026-01-29 12:00:00+00:00,,,,,cd-jan,0,0,EUR,1,-50.00,EUR,Supermarket",
      "Deposit,2026-02-27 10:00:00+00:00,,,,Bank Transfer,dep-feb,0,0,EUR,1,1800.00,EUR,",
      "Withdrawal,2026-02-15 10:00:00+00:00,,,,Sent to bank,wd-feb,0,0,EUR,1,-100.00,EUR,",
      "Card debit,2026-02-18 12:00:00+00:00,,,,,cd-feb,0,0,EUR,1,-120.00,EUR,Grocery Store",
      "Spending cashback,2026-02-20 12:00:00+00:00,,,,,cb-feb,0,0,EUR,1,2.00,EUR,",
      "Deposit,2026-03-27 10:00:00+00:00,,,,Bank Transfer,dep-mar,0,0,EUR,1,1900.00,EUR,",
      "Card debit,2026-03-21 12:00:00+00:00,,,,,cd-mar,0,0,EUR,1,-100.00,EUR,Bookstore",
      "Deposit,2026-04-28 10:00:00+00:00,,,,Bank Transfer,dep-apr,0,0,EUR,1,2000.00,EUR,",
      "Withdrawal,2026-04-10 10:00:00+00:00,,,,Sweep to savings,wd-apr,0,0,EUR,1,-150.00,EUR,",
      "Card debit,2026-04-14 12:00:00+00:00,,,,,cd-rev,0,0,EUR,1,-200.00,EUR,Revolut",
      "Card debit,2026-04-22 12:00:00+00:00,,,,,cd-apr,0,0,EUR,1,-80.00,EUR,Electronics Shop",
      "Spending cashback,2026-04-25 12:00:00+00:00,,,,,cb-apr,0,0,EUR,1,3.00,EUR,",
      "Market buy,2026-05-02 10:00:00+00:00,LU0290358497,XEON,Xtrackers II EUR Overnight Rate Swap,,buy-xeon,3.42,146.20,EUR,1,500.00,EUR,",
    ].join("\n");

    const summary = await importTrading212Csv(csv);
    expect(summary.cashEventsImported).toBe(15);

    saveTelemetrySettings({
      monthlyNetBaseEur: 2200,
      monthlyMealAllowanceEur: 200,
      seedCutoffDate: "2026-01-15",
      zeroSellStartDate: "2026-05-01",
      zeroSellTargetDate: "2026-11-01",
      internalTransferDates: "2026-04-10",
      externalBufferEur: 1000,
      houseGoalTargetEur: 50000,
    });

    const telemetry = await buildSavingsGuardrailTelemetry({
      now: new Date("2026-06-01T12:00:00Z"),
    });

    expect(telemetry.seedCapital.prePaycheckSeedEur).toBeCloseTo(3000.0, 2);
    expect(telemetry.seedCapital.promoSharesEur).toBeCloseTo(15.0, 2);
    expect(telemetry.savings.steadyStateMonths).toEqual(["2026-02", "2026-03", "2026-04"]);
    // Steady months net in T212:
    // Feb: 1800 - 100 - 120 + 2 = 1582
    // Mar: 1900 - 100 = 1800
    // Apr: 2000 - 150 - 200 - 80 + 3 = 1573 -> avg = 4955 / 3 = 1651.67 (68.8% of 2400)
    // True saved adds internal transfers in Apr (+150 sweep + 200 Revolut = +350 -> +116.67/mo -> 1768.33/mo = 73.7%)
    expect(telemetry.savings.avgNetKeptInT212Eur).toBeCloseTo(1651.67, 2);
    expect(telemetry.savings.steadyT212SavingsRatePct).toBeCloseTo(68.8, 1);
    expect(telemetry.savings.steadyTrueSavingsRatePct).toBeCloseTo(73.7, 1);
    expect(telemetry.guardrails.ruleIntact).toBe(true);
    expect(telemetry.guardrails.daysRemaining).toBe(153);
    expect(telemetry.shieldsAndGoals.xeonCurrentEur).toBeCloseTo(500.0, 0);
    expect(telemetry.shieldsAndGoals.totalEmergencyShieldEur).toBeCloseTo(1500.0, 0);
    expect(telemetry.pieBenchmark.satelliteUnlocked).toBe(false);
  });
});
