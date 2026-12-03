import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "../db";
import {
  applyFundDocumentToHoldings,
  deleteFundDocument,
  getFundDocumentByHash,
  listFundDocuments,
  MAX_PDF_SIZE_BYTES,
  saveFundDocument,
  sha256Hex,
  validatePdfBuffer,
} from "../fund-documents";

describe("UCITS PRIIPs KID & Factsheet Document Vault", () => {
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

  it("validates PDF magic bytes and size limits", () => {
    expect(validatePdfBuffer(Buffer.from(""))).toEqual({
      ok: false,
      error: "Uploaded file is empty.",
    });
    expect(validatePdfBuffer(Buffer.from("not a pdf file"))).toEqual({
      ok: false,
      error: "File does not appear to be a valid PDF document.",
    });
    expect(validatePdfBuffer(Buffer.from("%PDF-1.7\n1 0 obj\nendobj\n"))).toEqual({
      ok: true,
    });
    const oversized = Buffer.alloc(MAX_PDF_SIZE_BYTES + 1, 0x20);
    oversized.write("%PDF-1.7", 0);
    expect(validatePdfBuffer(oversized).ok).toBe(false);
  });

  it("deduplicates by SHA-256 hash and safely applies metadata without touching quantity or cost basis", () => {
    tmpDbPath = path.join(os.tmpdir(), `t212-docs-test-${Date.now()}.sqlite`);
    process.env.SQLITE_DB_PATH = tmpDbPath;

    const db = getDb();
    // Insert a custom test holding with unknown TER
    db.prepare(
      `INSERT INTO positions (
        id, source, t212_ticker, yahoo_symbol, isin, name, asset_type, distribution,
        currency, ter, sector, region, quantity, avg_cost_eur, current_price_eur,
        prev_close_eur, fx_rate, updated_at
      ) VALUES (?, 'csv', ?, ?, ?, ?, 'ETF', 'Acc', 'EUR', NULL, 'Unknown', 'Global', 42.5, 21.15, 24.0, 23.8, 1, ?)`
    ).run(
      "pos-dbmfe",
      "DBMFE_EQ",
      "DBMFE.PA",
      "LU2951555407",
      "iMGP DBi Managed Futures UCITS ETF",
      new Date().toISOString()
    );

    const buf = Buffer.from("%PDF-1.7\nManaged Futures KID\n");
    const hash = sha256Hex(buf);

    const saved = saveFundDocument({
      fileName: "dbmfe-kid.pdf",
      fileHash: hash,
      fileSizeBytes: buf.length,
      matchedSymbol: "DBMFE.PA",
      isin: "LU2951555407",
      fundName: "iMGP DBi Managed Futures Fund R EUR",
      docType: "KID",
      issuer: "iMGP",
      domicile: "Luxembourg",
      terPct: 0.75,
      distributionPolicy: "Acc",
      replicationMethod: "Active Futures",
      currency: "EUR",
      assetClass: "Managed Futures",
      benchmark: "SG CTA Index",
      sriRiskScore: 4,
      recommendedHoldingYears: 5,
      topHoldings: [{ name: "US Treasury Bills", weightPct: 68.5 }],
      sectorWeights: [{ name: "Managed Futures / CTA", weightPct: 100 }],
      regionWeights: [{ name: "Global Multi-Asset", weightPct: 100 }],
      keyRisks: ["Trend-reversal whipsaw risk", "Derivative margin risk"],
      summaryMd: "- Institutional CTA replication UCITS ETF with 0.75% TER.",
      modelUsed: "gemini-4-neon",
      configured: true,
    });

    expect(getFundDocumentByHash(hash)?.id).toBe(saved.id);
    expect(listFundDocuments({ symbol: "DBMFE.PA" })).toHaveLength(1);

    const applied = applyFundDocumentToHoldings(saved.id);
    expect(applied.updatedPositions).toBe(1);
    expect(applied.document.appliedAt).toBeTruthy();

    const posRow = db
      .prepare("SELECT ter, distribution, sector, region, quantity, avg_cost_eur FROM positions WHERE id = 'pos-dbmfe'")
      .get() as Record<string, unknown>;
    expect(posRow.ter).toBe(0.75);
    expect(posRow.distribution).toBe("Acc");
    expect(posRow.sector).toBe("Managed Futures / CTA");
    expect(posRow.region).toBe("Global Multi-Asset");
    // Strictly untouched!
    expect(posRow.quantity).toBe(42.5);
    expect(posRow.avg_cost_eur).toBe(21.15);

    expect(deleteFundDocument(saved.id)).toBe(true);
    expect(listFundDocuments({ symbol: "DBMFE.PA" })).toHaveLength(0);
  });
});
