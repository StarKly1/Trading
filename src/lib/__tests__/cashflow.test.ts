import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getEmergencyFundSettings,
  importCashflowRows,
  listCashflowTransactions,
  saveEmergencyFundSettings,
} from "../cashflow";
import { computeCashflowAnalytics, parseBankCsv } from "../cashflow-parser";
import { closeDb, getDb } from "../db";

describe("Personal Cashflow PT Bank CSV Parser & Emergency Fund Runway", () => {
  let tmpDbPath: string;
  const origEnv = process.env.SQLITE_DB_PATH;

  beforeEach(() => {
    tmpDbPath = path.join(os.tmpdir(), `t212-cf-test-${Date.now()}-${Math.random()}.sqlite`);
    process.env.SQLITE_DB_PATH = tmpDbPath;
    closeDb();
    getDb();
  });

  afterEach(() => {
    closeDb();
    if (origEnv === undefined) delete process.env.SQLITE_DB_PATH;
    else process.env.SQLITE_DB_PATH = origEnv;
    for (const suffix of ["", "-wal", "-shm"]) {
      const f = `${tmpDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it("parses Portuguese semicolon bank CSV with European decimals, deduplicates, and computes runway", () => {
    const ptBankCsv = [
      "ActivoBank - Extrato de Movimentos",
      "Conta: PT50002300001234567890123",
      "Data Mov.;Data Valor;Descrição;Débito;Crédito",
      "01/10/2026;01/10/2026;SALARIO EMPRESA LDA;;3.000,00",
      "03/10/2026;03/10/2026;RENDA APARTAMENTO LISBOA;950,00;",
      "05/10/2026;05/10/2026;COMPRA CONTINENTE COLOMBO;185,40;",
      "08/10/2026;08/10/2026;EDP COMERCIAL ENERGIA;64,60;",
      "10/10/2026;10/10/2026;NETFLIX.COM;15,99;",
      "12/10/2026;12/10/2026;TRF TRADING 212;500,00;",
    ].join("\n");

    const parsed = parseBankCsv(ptBankCsv);
    expect(parsed.detectedBank).toBe("ActivoBank");
    expect(parsed.rows).toHaveLength(6);

    // Check heuristic categories
    const byDesc = (sub: string) => parsed.rows.find((r) => r.description.includes(sub));
    expect(byDesc("SALARIO")?.category).toBe("Income");
    expect(byDesc("SALARIO")?.amountEur).toBe(3000);
    expect(byDesc("RENDA")?.category).toBe("Housing");
    expect(byDesc("RENDA")?.isEssential).toBe(true);
    expect(byDesc("CONTINENTE")?.category).toBe("Groceries");
    expect(byDesc("EDP")?.category).toBe("Utilities");
    expect(byDesc("NETFLIX")?.category).toBe("Subscriptions");
    expect(byDesc("TRADING 212")?.category).toBe("Investing");

    // Import & verify deduplication on second pass
    const firstImport = importCashflowRows(parsed.rows);
    expect(firstImport.insertedCount).toBe(6);
    expect(firstImport.duplicateCount).toBe(0);

    const secondImport = importCashflowRows(parsed.rows);
    expect(secondImport.insertedCount).toBe(0);
    expect(secondImport.duplicateCount).toBe(6);

    // Save emergency fund settings & verify analytics
    saveEmergencyFundSettings({ emergencyFundEur: 7200, emergencyTargetMonths: 6 });
    const settings = getEmergencyFundSettings();
    const tx = listCashflowTransactions();
    const analytics = computeCashflowAnalytics(tx, settings);

    // Living expenses = 950 + 185.40 + 64.60 + 15.99 = 1215.99 (Trading 212 Investing excluded from living burn!)
    expect(analytics.avgMonthlyIncomeEur).toBe(3000);
    expect(analytics.avgMonthlyExpenseEur).toBe(1215.99);
    expect(analytics.avgMonthlyEssentialEur).toBe(1200);
    expect(analytics.avgMonthlyInvestingEur).toBe(500);
    expect(analytics.essentialRunwayMonths).toBe(6); // 7200 / 1200 = 6.0 months
    expect(analytics.emergencyGapEur).toBe(0);
    expect(analytics.safeMonthlyDcaSurplusEur).toBe(1784.01);
  });

  it("parses Revolut CSV format and ignores reverted rows", () => {
    const revCsv = [
      "Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance",
      "CARD_PAYMENT,Current,2026-10-04 12:30:00,2026-10-04 12:31:00,Pingo Doce,-42.50,0.00,EUR,COMPLETED,1000.00",
      "CARD_PAYMENT,Current,2026-10-04 13:00:00,2026-10-04 13:01:00,Reverted Coffee,-4.00,0.00,EUR,REVERTED,1000.00",
    ].join("\n");

    const parsed = parseBankCsv(revCsv);
    expect(parsed.detectedBank).toBe("Revolut");
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].bookedDate).toBe("2026-10-04");
    expect(parsed.rows[0].category).toBe("Groceries");
    expect(parsed.rows[0].amountEur).toBe(-42.5);
  });
});
