import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isPtBlacklistedJurisdiction } from "../country-codes";
import { closeDb, getDb } from "../db";
import {
  buildPortugalAnexoJCsv,
  classifyHoldingPeriod,
  computePortugalTaxReport,
} from "../portugal-tax";
import {
  getPortariaCitation,
  getPortugalInflationCoefficient,
} from "../pt-inflation-coefficients";
import {
  computeProgressiveTax,
  computeSolidaritySurcharge,
  simulatePortugalIrs,
} from "../pt-irs-simulator";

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

function clearAllTaxTables() {
  const db = getDb();
  db.exec(`
    DELETE FROM orders;
    DELETE FROM dividends;
    DELETE FROM positions;
    DELETE FROM corporate_actions;
    DELETE FROM cash_interest;
  `);
}

beforeEach(() => {
  tmpDbPath = path.join(
    os.tmpdir(),
    `t212-tax-test-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`
  );
  process.env.SQLITE_DB_PATH = tmpDbPath;
  getDb();
});

afterEach(() => {
  cleanupDb(tmpDbPath);
  delete process.env.SQLITE_DB_PATH;
});

describe("classifyHoldingPeriod (Lei n.º 31/2024)", () => {
  it("flags 364 days as <365d englobamento and 365 days as non-flagged", () => {
    const buy = new Date("2025-01-01T12:00:00Z");
    const sell364 = new Date("2025-12-31T12:00:00Z");
    const sell365 = new Date("2026-01-01T12:00:00Z");

    const r364 = classifyHoldingPeriod(buy, sell364);
    expect(r364.holdingDays).toBe(364);
    expect(r364.bucket).toBe("lte_2y");
    expect(r364.exclusionRatePct).toBe(0);
    expect(r364.shortTermEnglobamentoFlag).toBe(true);

    const r365 = classifyHoldingPeriod(buy, sell365);
    expect(r365.holdingDays).toBe(365);
    expect(r365.bucket).toBe("lte_2y");
    expect(r365.exclusionRatePct).toBe(0);
    expect(r365.shortTermEnglobamentoFlag).toBe(false);
  });

  it("handles exact 2y (0%), 2y+1d (10%), exact 5y (20%), exact 8y (30%), and leap-year boundary", () => {
    const buy = new Date("2020-06-15T10:00:00Z");

    const exact2y = classifyHoldingPeriod(buy, new Date("2022-06-15T10:00:00Z"));
    expect(exact2y.bucket).toBe("lte_2y");
    expect(exact2y.exclusionRatePct).toBe(0);

    const twoYPlus1d = classifyHoldingPeriod(buy, new Date("2022-06-16T10:00:00Z"));
    expect(twoYPlus1d.bucket).toBe("gt_2y_lt_5y");
    expect(twoYPlus1d.exclusionRatePct).toBe(10);

    const exact5y = classifyHoldingPeriod(buy, new Date("2025-06-15T10:00:00Z"));
    expect(exact5y.bucket).toBe("gte_5y_lt_8y");
    expect(exact5y.exclusionRatePct).toBe(20);

    const exact8y = classifyHoldingPeriod(buy, new Date("2028-06-15T10:00:00Z"));
    expect(exact8y.bucket).toBe("gte_8y");
    expect(exact8y.exclusionRatePct).toBe(30);

    const leap8y = classifyHoldingPeriod(
      new Date("2020-02-29T10:00:00Z"),
      new Date("2028-02-29T10:00:00Z")
    );
    expect(leap8y.bucket).toBe("gte_8y");
    expect(leap8y.exclusionRatePct).toBe(30);
  });
});

describe("Official Portaria monetary devaluation coefficients (Art. 50.º CIRS)", () => {
  it("matches Diário da República tables for 2024, 2025 (Portaria 382/2025/1), and 2026 (Portaria 457/2026/1)", () => {
    expect(getPortariaCitation(2025)).toContain("382/2025/1");
    expect(getPortariaCitation(2026)).toContain("457/2026/1");

    expect(getPortugalInflationCoefficient(2024, 2022).coefficient).toBe(1.04);
    expect(getPortugalInflationCoefficient(2024, 2020).coefficient).toBe(1.14);
    expect(getPortugalInflationCoefficient(2024, 2000).coefficient).toBe(1.63);

    expect(getPortugalInflationCoefficient(2025, 2023).coefficient).toBe(1.02);
    expect(getPortugalInflationCoefficient(2025, 2022).coefficient).toBe(1.06);
    expect(getPortugalInflationCoefficient(2025, 2021).coefficient).toBe(1.16);
    expect(getPortugalInflationCoefficient(2025, 2020).coefficient).toBe(1.17);
    expect(getPortugalInflationCoefficient(2025, 2000).coefficient).toBe(1.67);

    expect(getPortugalInflationCoefficient(2026, 2024).coefficient).toBe(1.02);
    expect(getPortugalInflationCoefficient(2026, 2023).coefficient).toBe(1.04);
    expect(getPortugalInflationCoefficient(2026, 2022).coefficient).toBe(1.08);
    expect(getPortugalInflationCoefficient(2026, 2021).coefficient).toBe(1.19);
    expect(getPortugalInflationCoefficient(2026, 2020).coefficient).toBe(1.2);
    expect(getPortugalInflationCoefficient(2026, 2000).coefficient).toBe(1.71);
  });
});

describe("computePortugalTaxReport", () => {
  it("matches multi-lot partial FIFO sell across different holding buckets", () => {
    clearAllTaxTables();
    const db = getDb();
    const ins = db.prepare(`
      INSERT INTO orders (id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur)
      VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, 'EUR', 1, ?, 0, 0)
    `);
    // Lot 1: 10 shares >= 8y (30% exclusion)
    ins.run("b1", "BUY", "2017-01-10T10:00:00Z", "US5949181045", "MSFT", "Microsoft", 10, 100, 1000);
    // Lot 2: 10 shares > 2y < 5y (10% exclusion)
    ins.run("b2", "BUY", "2023-01-10T10:00:00Z", "US5949181045", "MSFT", "Microsoft", 10, 200, 2000);
    // Sell 15 shares in 2026 @ 300 EUR
    ins.run("s1", "SELL", "2026-06-10T10:00:00Z", "US5949181045", "MSFT", "Microsoft", 15, 300, 4500);

    const report = computePortugalTaxReport({ year: 2026, applyInflationCoeff: false });
    expect(report.quadro92A).toHaveLength(2);

    const [lot1, lot2] = report.quadro92A;
    expect(lot1.quantity).toBe(10);
    expect(lot1.holdingBucket).toBe("gte_8y");
    expect(lot1.exclusionRatePct).toBe(30);
    expect(lot1.grossGainLossEur).toBe(2000);
    expect(lot1.excludedAmountEur).toBe(600);
    expect(lot1.taxableGainLossEur).toBe(1400);

    expect(lot2.quantity).toBe(5);
    expect(lot2.holdingBucket).toBe("gt_2y_lt_5y");
    expect(lot2.exclusionRatePct).toBe(10);
    expect(lot2.grossGainLossEur).toBe(500);
    expect(lot2.excludedAmountEur).toBe(50);
    expect(lot2.taxableGainLossEur).toBe(450);
  });

  it("applies Art. 43.º n.º 5 holding-period exclusion symmetrically to capital losses ('quando positivo ou negativo')", () => {
    clearAllTaxTables();
    const db = getDb();
    const ins = db.prepare(`
      INSERT INTO orders (id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur)
      VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, 'EUR', 1, ?, 0, 0)
    `);
    ins.run("b1", "BUY", "2017-01-10T10:00:00Z", "FR0000121014", "MC", "LVMH", 10, 500, 5000);
    ins.run("s1", "SELL", "2026-06-10T10:00:00Z", "FR0000121014", "MC", "LVMH", 10, 400, 4000);

    const report = computePortugalTaxReport({ year: 2026, applyInflationCoeff: false });
    expect(report.quadro92A).toHaveLength(1);
    const row = report.quadro92A[0];
    expect(row.holdingBucket).toBe("gte_8y");
    expect(row.exclusionRatePct).toBe(30);
    expect(row.grossGainLossEur).toBe(-1000);
    expect(row.excludedAmountEur).toBe(-300);
    expect(row.taxableGainLossEur).toBe(-700);
    expect(report.summary.estimatedCapitalGainsTax28Eur).toBe(0);
  });

  it("replays forward (10:1) and reverse (1:5) stock splits preserving acquisition date and total basis", () => {
    clearAllTaxTables();
    const db = getDb();
    const insOrd = db.prepare(`
      INSERT INTO orders (id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur)
      VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, 'EUR', 1, ?, 0, 0)
    `);
    const insSplit = db.prepare(`
      INSERT INTO corporate_actions (id, source, executed_at, isin, t212_ticker, action_type, ratio, old_quantity, new_quantity)
      VALUES (?, 'csv', ?, ?, ?, 'STOCK_SPLIT', ?, ?, ?)
    `);

    // 10:1 forward split
    insOrd.run("b1", "BUY", "2020-01-10T10:00:00Z", "US67066G1040", "NVDA", "NVIDIA", 5, 200, 1000);
    insSplit.run("sp1", "2024-06-10T08:00:00Z", "US67066G1040", "NVDA", 10, 5, 50);
    insOrd.run("s1", "SELL", "2026-05-10T10:00:00Z", "US67066G1040", "NVDA", "NVIDIA", 25, 100, 2500);

    // 1:5 reverse split
    insOrd.run("b2", "BUY", "2020-02-10T10:00:00Z", "US0000000001", "REV", "Reverse Corp", 50, 10, 500);
    insSplit.run("sp2", "2024-08-10T08:00:00Z", "US0000000001", "REV", 0.2, 50, 10);
    insOrd.run("s2", "SELL", "2026-05-10T10:00:00Z", "US0000000001", "REV", "Reverse Corp", 10, 80, 800);

    const report = computePortugalTaxReport({ year: 2026, applyInflationCoeff: false });
    const nvda = report.quadro92A.find((r) => r.isin === "US67066G1040")!;
    expect(nvda.acquisitionDate).toBe("2020-01-10");
    expect(nvda.holdingBucket).toBe("gte_5y_lt_8y");
    expect(nvda.acquisitionValueEur).toBeCloseTo(500, 2);
    expect(nvda.grossGainLossEur).toBeCloseTo(2000, 2);

    const rev = report.quadro92A.find((r) => r.isin === "US0000000001")!;
    expect(rev.acquisitionDate).toBe("2020-02-10");
    expect(rev.acquisitionValueEur).toBeCloseTo(500, 2);
    expect(rev.grossGainLossEur).toBeCloseTo(300, 2);
  });

  it("applies Art. 50.º inflation coefficient ONLY to STOCK held strictly > 24 months (NOT ETFs and NOT exact 24 months)", () => {
    clearAllTaxTables();
    const db = getDb();
    const ins = db.prepare(`
      INSERT INTO orders (id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur)
      VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, 'EUR', 1, ?, 0, 0)
    `);
    // 1. ETF held 6 years (2020 -> 2026): MUST NOT receive Art. 50.º adjustment
    ins.run("b-etf", "BUY", "2020-04-01T10:00:00Z", "IE00BK5BQT80", "VWCE", "Vanguard FTSE All-World UCITS ETF", 10, 100, 1000);
    ins.run("s-etf", "SELL", "2026-05-01T10:00:00Z", "IE00BK5BQT80", "VWCE", "Vanguard FTSE All-World UCITS ETF", 10, 200, 2000);

    // 2. STOCK held strictly > 24 months (2020 -> 2026): MUST receive official Portaria 457/2026/1 coeff 1.20
    ins.run("b-stk", "BUY", "2020-04-01T10:00:00Z", "US5949181045", "MSFT", "Microsoft", 10, 100, 1000);
    ins.run("s-stk", "SELL", "2026-05-01T10:00:00Z", "US5949181045", "MSFT", "Microsoft", 10, 200, 2000);

    // 3. STOCK held EXACTLY 24 calendar months (2024-05-01 -> 2026-05-01): NOT > 24m, coeff stays 1.00
    ins.run("b-exact", "BUY", "2024-05-01T10:00:00Z", "US0378331005", "AAPL", "Apple", 10, 100, 1000);
    ins.run("s-exact", "SELL", "2026-05-01T10:00:00Z", "US0378331005", "AAPL", "Apple", 10, 150, 1500);

    const withInf = computePortugalTaxReport({ year: 2026, applyInflationCoeff: true });
    const withoutInf = computePortugalTaxReport({ year: 2026, applyInflationCoeff: false });

    const vwceWith = withInf.quadro92A.find((r) => r.isin === "IE00BK5BQT80")!;
    const msftWith = withInf.quadro92A.find((r) => r.isin === "US5949181045")!;
    const msftWithout = withoutInf.quadro92A.find((r) => r.isin === "US5949181045")!;
    const aaplExact = withInf.quadro92A.find((r) => r.isin === "US0378331005")!;

    expect(vwceWith.inflationEligible).toBe(false);
    expect(vwceWith.inflationCoefficient).toBe(1.0);
    expect(vwceWith.adjustedAcquisitionValueEur).toBeCloseTo(1000, 2);

    expect(msftWith.inflationEligible).toBe(true);
    expect(msftWith.inflationCoefficient).toBe(1.2);
    expect(msftWith.adjustedAcquisitionValueEur).toBeCloseTo(1200, 2);
    expect(msftWith.grossGainLossEur).toBeCloseTo(800, 2);

    expect(msftWithout.inflationCoefficient).toBe(1.0);
    expect(msftWithout.adjustedAcquisitionValueEur).toBeCloseTo(1000, 2);

    expect(aaplExact.inflationEligible).toBe(false);
    expect(aaplExact.inflationCoefficient).toBe(1.0);

    // Warning emitted reminding user to enter unadjusted acquisition value on Portal das Finanças
    expect(withInf.summary.hasArt50StockAdjustment).toBe(true);
    expect(withInf.warnings?.some((w) => w.includes("ORIGINAL unadjusted"))).toBe(true);
  });

  it("routes PT ISIN disposals to anexoG and PT dividends to domesticDividendsPT, excluding them from foreign Anexo J", () => {
    clearAllTaxTables();
    const db = getDb();
    const insOrd = db.prepare(`
      INSERT INTO orders (id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur)
      VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, 'EUR', 1, ?, 0, 0)
    `);
    insOrd.run("b-pt", "BUY", "2024-01-10T10:00:00Z", "PTEDP0AM0009", "EDP", "EDP S.A.", 100, 4.0, 400);
    insOrd.run("s-pt", "SELL", "2026-06-10T10:00:00Z", "PTEDP0AM0009", "EDP", "EDP S.A.", 100, 5.0, 500);
    insOrd.run("b-us", "BUY", "2024-01-10T10:00:00Z", "US5949181045", "MSFT", "Microsoft", 1, 300, 300);
    insOrd.run("s-us", "SELL", "2026-06-10T10:00:00Z", "US5949181045", "MSFT", "Microsoft", 1, 400, 400);

    db.prepare(`
      INSERT INTO dividends (id, source, paid_at, isin, t212_ticker, name, quantity, gross_eur, withholding_tax_eur, net_eur, currency, country_code)
      VALUES ('d-pt', 'csv', '2026-05-01T08:00:00Z', 'PTEDP0AM0009', 'EDP', 'EDP S.A.', 100, 20, 5.6, 14.4, 'EUR', '620')
    `).run();

    const report = computePortugalTaxReport({ year: 2026, applyInflationCoeff: false });
    expect(report.quadro92A).toHaveLength(1);
    expect(report.quadro92A[0].isin).toBe("US5949181045");
    expect(report.anexoG).toHaveLength(1);
    expect(report.anexoG![0].isin).toBe("PTEDP0AM0009");
    expect(report.quadro8ByCountry).toHaveLength(0);
    expect(report.domesticDividendsPT).toHaveLength(1);

    const csv = buildPortugalAnexoJCsv(report, "all");
    expect(csv).toContain("# ANEXO G (VALORES MOBILIARIOS PORTUGUESES - ISIN PT)");
    expect(csv).toContain("Codigo_Pais_Contraparte_PT,Pais_Contraparte");
  });

  it("defaults UCITS ETFs to G20 while allowing G01 toggle, keeps stocks at G01, and includes País da Contraparte", () => {
    const reportDefault = computePortugalTaxReport({ year: 2026 });
    const reportG01 = computePortugalTaxReport({ year: 2026, etfIncomeCode: "G01" });

    const vwceDefault = reportDefault.quadro92A.find((r) => r.isin === "IE00BK5BQT80")!;
    const vwceG01 = reportG01.quadro92A.find((r) => r.isin === "IE00BK5BQT80")!;
    const msftDefault = reportDefault.quadro92A.find((r) => r.isin === "US5949181045")!;

    expect(vwceDefault.codigoRendimento).toBe("G20");
    expect(vwceDefault.counterpartyCountryCodePt).toBe("196");
    expect(vwceDefault.counterpartyCountryNamePt).toBe("Chipre");
    expect(vwceG01.codigoRendimento).toBe("G01");
    expect(msftDefault.codigoRendimento).toBe("G01");

    const csvDefault = buildPortugalAnexoJCsv(reportDefault, "quadro92a");
    expect(csvDefault).toContain(",196,Chipre,G20,IE00BK5BQT80");
    expect(csvDefault).toContain(",196,Chipre,G01,US5949181045");
  });

  it("flags Portaria n.º 150/2004 blacklisted jurisdictions (35% rate, 0% exclusion) and respects Portaria 292/2025/1 for 2026", () => {
    expect(isPtBlacklistedJurisdiction("KY", 2025)).toBe(true);
    expect(isPtBlacklistedJurisdiction("KY", 2026)).toBe(true);
    // Hong Kong, Liechtenstein, Uruguay removed effective Jan 1, 2026
    expect(isPtBlacklistedJurisdiction("HK", 2025)).toBe(true);
    expect(isPtBlacklistedJurisdiction("HK", 2026)).toBe(false);
    expect(isPtBlacklistedJurisdiction("LI", 2025)).toBe(true);
    expect(isPtBlacklistedJurisdiction("LI", 2026)).toBe(false);

    clearAllTaxTables();
    const db = getDb();
    const ins = db.prepare(`
      INSERT INTO orders (id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur)
      VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, 'EUR', 1, ?, 0, 0)
    `);
    // Cayman Islands stock held 9 years -> blacklisted: 0% Art. 43.º exclusion & 35% autonomous tax
    ins.run("b-ky", "BUY", "2017-01-10T10:00:00Z", "KYG017191142", "BABA", "Alibaba Group", 10, 100, 1000);
    ins.run("s-ky", "SELL", "2026-06-10T10:00:00Z", "KYG017191142", "BABA", "Alibaba Group", 10, 200, 2000);

    const report = computePortugalTaxReport({ year: 2026, applyInflationCoeff: false });
    const row = report.quadro92A[0];
    expect(row.isBlacklistedJurisdiction).toBe(true);
    expect(row.exclusionRatePct).toBe(0);
    expect(row.taxableGainLossEur).toBe(1000);
    expect(report.summary.hasBlacklistedJurisdiction).toBe(true);
    expect(report.summary.estimatedCapitalGainsTax28Eur).toBe(350); // 35% rate
    expect(report.warnings?.some((w) => w.includes("Portaria n.º 150/2004"))).toBe(true);
  });

  it("groups Quadro 8 E11 dividends and E21 cash interest accurately", () => {
    const report = computePortugalTaxReport({ year: 2026 });
    expect(report.quadro8ByCountry.length).toBeGreaterThanOrEqual(4);
    expect(report.quadro8ByCountry.every((r) => r.codigoRendimento === "E11")).toBe(true);

    expect(report.quadro8InterestByCountry).toHaveLength(1);
    const cyInterest = report.quadro8InterestByCountry![0];
    expect(cyInterest.countryCodePt).toBe("196");
    expect(cyInterest.codigoRendimento).toBe("E21");
    expect(cyInterest.paymentCount).toBe(3);
    expect(cyInterest.grossEur).toBeCloseTo(28.45 + 31.12 + 29.88, 2);

    const csv = buildPortugalAnexoJCsv(report, "quadro8");
    expect(csv).toContain(",196,Chipre,E21,3,89.45");
  });

  it("identifies per-lot underwater TLH candidates and reduces effective tax offset by Art. 43.º n.º 5 tier", () => {
    clearAllTaxTables();
    const db = getDb();
    const insOrd = db.prepare(`
      INSERT INTO orders (id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur)
      VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, 'EUR', 1, ?, 0, 0)
    `);
    // Lot 1 (old cheap lot): 10 shares @ 50 EUR = 500 EUR
    insOrd.run("lot-cheap", "BUY", "2020-01-10T10:00:00Z", "IE00BK5BQT80", "VWCE", "VWCE", 10, 50, 500);
    // Lot 2 (held >2y <5y -> 10% exclusion tier): 10 shares @ 150 EUR = 1500 EUR
    insOrd.run("lot-high", "BUY", "2024-01-10T10:00:00Z", "IE00BK5BQT80", "VWCE", "VWCE", 10, 150, 1500);

    db.prepare(`
      INSERT INTO positions (id, source, t212_ticker, yahoo_symbol, isin, name, asset_type, distribution, currency, ter, sector, region, quantity, avg_cost_eur, current_price_eur, prev_close_eur, fx_rate, updated_at)
      VALUES ('p1', 'csv', 'VWCE', 'VWCE.DE', 'IE00BK5BQT80', 'VWCE', 'ETF', 'Acc', 'EUR', 0.22, 'Broad Market', 'Global', 20, 100, 120, 120, 1, '2026-11-01T00:00:00Z')
    `).run();

    const report = computePortugalTaxReport({ year: 2026 });
    expect(report.taxLossHarvesting.candidates).toHaveLength(1);
    const cand = report.taxLossHarvesting.candidates[0];
    expect(cand.lotId).toBe("lot-high");
    expect(cand.lotAcquisitionDate).toBe("2024-01-10");
    expect(cand.unrealizedLossEur).toBeCloseTo(-300, 2);
    expect(cand.currentExclusionTierPct).toBe(10);
    // Only 90% of a >2y lot loss (-270) is deductible under Art. 43.º n.º 5
    expect(cand.effectiveDeductibleLossEur).toBeCloseTo(-270, 2);
    expect(cand.estimatedTaxOffset28Eur).toBeCloseTo(270 * 0.28, 2);
    expect(cand.resetsLongTermClock).toBe(true);
  });
});

describe("simulatePortugalIrs (Art. 68.º, 68.º-A, 72.º n.º 14, 81.º, 55.º CIRS)", () => {
  it("computes Art. 68.º-A Taxa Adicional de Solidariedade and year-specific 2025 vs 2026 brackets", () => {
    expect(computeSolidaritySurcharge(80000)).toBe(0);
    expect(computeSolidaritySurcharge(100000)).toBeCloseTo(500, 2); // 20k * 2.5%
    expect(computeSolidaritySurcharge(300000)).toBeCloseTo(170000 * 0.025 + 50000 * 0.05, 2);

    // 2026 brackets are slightly lower than 2025 for the same income
    const tax2025 = computeProgressiveTax(30000, 2025);
    const tax2026 = computeProgressiveTax(30000, 2026);
    expect(tax2026).toBeLessThan(tax2025);
  });

  it("triggers Art. 72.º n.º 14 mandatory englobamento at exact >= threshold (83696 in 2025, 86634 in 2026)", () => {
    clearAllTaxTables();
    const db = getDb();
    const ins = db.prepare(`
      INSERT INTO orders (id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur)
      VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, 'EUR', 1, ?, 0, 0)
    `);
    // Short-term (<365d) gain of 1,000 EUR in 2026
    ins.run("b-st", "BUY", "2026-01-10T10:00:00Z", "US5949181045", "MSFT", "Microsoft", 10, 100, 1000);
    ins.run("s-st", "SELL", "2026-06-10T10:00:00Z", "US5949181045", "MSFT", "Microsoft", 10, 200, 2000);

    const report2026 = computePortugalTaxReport({ year: 2026, applyInflationCoeff: false });
    // Base 85,634 + 1,000 short-term gain = 86,634 (>= 86,634 triggers!)
    const simAtThreshold = simulatePortugalIrs(report2026, 85634);
    expect(simAtThreshold.mandatoryShortTermTriggered).toBe(true);
    // Base 85,633 + 1,000 = 86,633 (< 86,634 does NOT trigger)
    const simBelowThreshold = simulatePortugalIrs(report2026, 85633);
    expect(simBelowThreshold.mandatoryShortTermTriggered).toBe(false);
  });

  it("caps per-country dividend WHT credit at bilateral CDT max (15% DE, 10% NL) per Art. 81.º CIRS", () => {
    clearAllTaxTables();
    const db = getDb();
    const insDiv = db.prepare(`
      INSERT INTO dividends (id, source, paid_at, isin, t212_ticker, name, quantity, gross_eur, withholding_tax_eur, net_eur, currency, country_code)
      VALUES (?, 'csv', '2026-05-01T08:00:00Z', ?, ?, ?, 10, ?, ?, ?, 'EUR', ?)
    `);
    // Germany: €1,000 gross, 26.375% (€263.75) withheld -> CDT caps credit at 15% (€150), excess €113.75 non-creditable
    insDiv.run("d-de", "DE0007164600", "SAP", "SAP SE", 1000, 263.75, 736.25, "276");
    // Netherlands: €1,000 gross, 15% (€150) withheld -> CDT caps credit at 10% (€100), excess €50 non-creditable
    insDiv.run("d-nl", "NL0010273215", "ASML", "ASML Holding", 1000, 150, 850, "528");

    const report = computePortugalTaxReport({ year: 2026 });
    const sim = simulatePortugalIrs(report, 45000, { englobarCatG: false, englobarCatE: false });

    // Total autonomous Cat E gross tax = 2000 * 28% = 560; CDT credit = 150 + 100 = 250 -> net tax = 310
    expect(sim.selected.whtCreditEur).toBeCloseTo(250, 2);
    expect(sim.selected.excessNonCreditableWhtEur).toBeCloseTo(163.75, 2);
    expect(sim.selected.catENetTaxEur).toBeCloseTo(310, 2);
  });

  it("supports independent Cat. G vs Cat. E englobamento and flags Art. 55.º loss carry-forward", () => {
    clearAllTaxTables();
    const db = getDb();
    const insOrd = db.prepare(`
      INSERT INTO orders (id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur)
      VALUES (?, 'csv', ?, ?, ?, ?, ?, ?, ?, 'EUR', 1, ?, 0, 0)
    `);
    insOrd.run("b-loss", "BUY", "2026-01-10T10:00:00Z", "US5949181045", "MSFT", "Microsoft", 10, 200, 2000);
    insOrd.run("s-loss", "SELL", "2026-06-10T10:00:00Z", "US5949181045", "MSFT", "Microsoft", 10, 150, 1500);

    const report = computePortugalTaxReport({ year: 2026, applyInflationCoeff: false });
    const sim = simulatePortugalIrs(report, 15000, { englobarCatG: true, englobarCatE: false });
    expect(sim.hasLossCarryForwardOption).toBe(true);
    expect(sim.netCapitalLossEur).toBeCloseTo(500, 2);
    expect(sim.strategies).toHaveLength(4);
  });
});
