import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb, getMeta } from "../db";
import { importTrading212Csv, parseNumber } from "../csv-parser";

vi.mock("../yahoo", () => ({
  resolveYahooSymbolByIsin: vi.fn(async (_isin: string, ticker: string) => ticker),
}));

let tmpDbPath = "";

function cleanupDb(dbPath: string) {
  closeDb();
  for (const suffix of ["", "-wal", "-shm"]) {
    const p = `${dbPath}${suffix}`;
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  }
}

beforeEach(() => {
  tmpDbPath = path.join(
    os.tmpdir(),
    `t212-csv-test-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`
  );
  process.env.SQLITE_DB_PATH = tmpDbPath;
  getDb(); // initializes schema + demo seed
});

afterEach(() => {
  cleanupDb(tmpDbPath);
  delete process.env.SQLITE_DB_PATH;
});

describe("csv-parser", () => {
  it("parses both US/UK and European decimal formats accurately", () => {
    expect(parseNumber("1,234.56")).toBeCloseTo(1234.56, 4);
    expect(parseNumber("1.234,56")).toBeCloseTo(1234.56, 4);
    expect(parseNumber("74,20")).toBeCloseTo(74.2, 4);
    expect(parseNumber("0,123456")).toBeCloseTo(0.123456, 6);
    expect(parseNumber("€ 1.234,56")).toBeCloseTo(1234.56, 4);
    expect(parseNumber("1,234,567")).toBe(1234567);
  });

  it("imports standard comma-delimited T212 CSV (buys, sells, dividends with WHT, fees, deposits)", async () => {
    const csv = [
      "Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total (EUR),Withholding tax,Currency (Withholding tax),Currency conversion fee (EUR),ID",
      "Deposit,2024-01-05 09:00:00,,,,,,,,5000.00,,,,dep-1",
      "Market buy,2024-01-10 10:00:00,US5949181045,MSFT,Microsoft Corporation,10,350.00,USD,1.10,3186.82,,,5.00,ord-1",
      "Market sell,2026-03-10 15:00:00,US5949181045,MSFT,Microsoft Corporation,4,440.00,USD,1.10,1597.00,,,3.00,ord-2",
      "Dividend (Ordinary),2026-03-15 12:00:00,US5949181045,MSFT,Microsoft Corporation,6,0.75,USD,1.10,3.48,0.61,USD,,div-1",
    ].join("\n");

    const summary = await importTrading212Csv(csv);
    expect(summary.buysImported).toBe(1);
    expect(summary.sellsImported).toBe(1);
    expect(summary.dividendsImported).toBe(1);
    expect(summary.positionsRebuilt).toBe(1);

    const db = getDb();
    const pos = db
      .prepare("SELECT quantity, avg_cost_eur FROM positions WHERE isin = 'US5949181045'")
      .get() as { quantity: number; avg_cost_eur: number };
    expect(pos.quantity).toBeCloseTo(6, 4);
    // Buy grossCost = 3186.82 - 5 = 3181.82; cost basis including fee = 3186.82 / 10 = 318.682
    expect(pos.avg_cost_eur).toBeCloseTo(318.682, 2);

    const div = db
      .prepare("SELECT gross_eur, withholding_tax_eur, net_eur, country_code FROM dividends WHERE source = 'csv'")
      .get() as { gross_eur: number; withholding_tax_eur: number; net_eur: number; country_code: string };
    expect(div.country_code).toBe("840");
    expect(div.net_eur).toBeCloseTo(3.48, 2);
    expect(div.withholding_tax_eur).toBeCloseTo(0.61 / 1.1, 2);
    expect(div.gross_eur).toBeCloseTo(div.net_eur + div.withholding_tax_eur, 2);

    // Free cash = 5000 - 3186.82 + 1597.00 + 3.48 = 3413.66
    expect(Number(getMeta("free_cash_eur"))).toBeCloseTo(3413.66, 2);
  });

  it("imports European semicolon-delimited CSV with comma decimals without 100x inflation", async () => {
    const csv = [
      "Action;Time;ISIN;Ticker;Name;No. of shares;Price / share;Currency (Price / share);Exchange rate;Total (EUR);ID",
      "Market buy;2025-02-01 09:30:00;IE00BFMXXD54;VUAA;Vanguard S&P 500 UCITS ETF;10;74,20;EUR;1;742,00;eu-1",
      "Market buy;2025-03-01 09:30:00;IE00BK5BQT80;VWCE;Vanguard FTSE All-World UCITS ETF;10;123,456;EUR;1;1.234,56;eu-2",
    ].join("\n");

    const summary = await importTrading212Csv(csv);
    expect(summary.buysImported).toBe(2);
    expect(summary.positionsRebuilt).toBe(2);

    const db = getDb();
    const vuaa = db
      .prepare("SELECT avg_cost_eur FROM positions WHERE isin = 'IE00BFMXXD54'")
      .get() as { avg_cost_eur: number };
    const vwce = db
      .prepare("SELECT avg_cost_eur FROM positions WHERE isin = 'IE00BK5BQT80'")
      .get() as { avg_cost_eur: number };

    expect(vuaa.avg_cost_eur).toBeCloseTo(74.2, 2);
    expect(vwce.avg_cost_eur).toBeCloseTo(123.456, 2);
    // No deposits -> demo cash reset to 0 with warning
    expect(Number(getMeta("free_cash_eur"))).toBe(0);
    expect(summary.warnings.length).toBeGreaterThan(0);
  });

  it("pairs stock split close + open and rebuilds split-adjusted open position", async () => {
    const csv = [
      "Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total (EUR)",
      "Market buy,2023-05-01 14:00:00,US67066G1040,NVDA,NVIDIA Corporation,5,1000.00,EUR,1,5000.00",
      "Stock split close,2024-06-10 08:00:00,US67066G1040,NVDA,NVIDIA Corporation,5,0,EUR,1,0",
      "Stock split open,2024-06-10 08:00:02,US67066G1040,NVDA,NVIDIA Corporation,50,0,EUR,1,0",
      "Market sell,2026-07-01 14:00:00,US67066G1040,NVDA,NVIDIA Corporation,10,140.00,EUR,1,1400.00",
    ].join("\n");

    const summary = await importTrading212Csv(csv);
    expect(summary.splitsImported).toBe(1);
    expect(summary.positionsRebuilt).toBe(1);

    const db = getDb();
    const pos = db
      .prepare("SELECT quantity, avg_cost_eur FROM positions WHERE isin = 'US67066G1040'")
      .get() as { quantity: number; avg_cost_eur: number };
    // 5 -> 50 after 10:1 split, sell 10 -> 40 remaining; unitCost = 1000 / 10 = 100
    expect(pos.quantity).toBeCloseTo(40, 4);
    expect(pos.avg_cost_eur).toBeCloseTo(100, 2);
  });

  it("imports Interest on cash into cash_interest table (E21)", async () => {
    const csv = [
      "Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total (EUR),Notes",
      "Interest on cash,2026-04-30 23:55:00,,,,,,,,18.75,EUR daily cash interest",
      "Lending interest,2026-05-31 23:55:00,,,,,,,,4.25,Share lending",
    ].join("\n");

    const summary = await importTrading212Csv(csv);
    expect(summary.interestImported).toBe(2);

    const db = getDb();
    const rows = db
      .prepare("SELECT gross_eur, net_eur, country_code FROM cash_interest WHERE source = 'csv'")
      .all() as Array<{ gross_eur: number; net_eur: number; country_code: string }>;
    expect(rows).toHaveLength(2);
    expect(rows[0].country_code).toBe("196"); // Cyprus default
    expect(rows.reduce((s, r) => s + r.gross_eur, 0)).toBeCloseTo(23.0, 2);
  });

  it("is idempotent when re-uploading the same CSV without ID column", async () => {
    const csv = [
      "Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total (EUR)",
      "Market buy,2025-01-10 10:00:00,IE00BK5BQT80,VWCE,Vanguard FTSE All-World UCITS ETF,10,120.00,EUR,1,1200.00",
      "Interest on cash,2025-02-28 23:55:00,,,,,,,,12.50",
    ].join("\n");

    await importTrading212Csv(csv);
    await importTrading212Csv(csv);

    const db = getDb();
    const ordCount = (db.prepare("SELECT COUNT(*) as c FROM orders WHERE source = 'csv'").get() as { c: number }).c;
    const intCount = (db.prepare("SELECT COUNT(*) as c FROM cash_interest WHERE source = 'csv'").get() as { c: number }).c;
    expect(ordCount).toBe(1);
    expect(intCount).toBe(1);
  });

  it("leaves existing DB rows intact when a malformed CSV is uploaded", async () => {
    const db = getDb();
    const beforeCount = (db.prepare("SELECT COUNT(*) as c FROM orders").get() as { c: number }).c;
    expect(beforeCount).toBeGreaterThan(0);

    await expect(importTrading212Csv("Foo,Bar\n1,2\n")).rejects.toThrow(/Unrecognized CSV format/);

    const afterCount = (db.prepare("SELECT COUNT(*) as c FROM orders").get() as { c: number }).c;
    expect(afterCount).toBe(beforeCount);
    expect(getMeta("data_source")).toBe("demo");
  });
});
