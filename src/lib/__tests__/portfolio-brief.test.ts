import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "../db";
import {
  buildPortfolioBriefMetrics,
  deletePortfolioBrief,
  listPortfolioBriefs,
  savePortfolioBrief,
} from "../portfolio-brief";
import type { PortfolioSnapshot } from "../types";

const MOCK_SNAPSHOT: PortfolioSnapshot = {
  dataSource: "demo",
  t212Env: "demo",
  t212Configured: false,
  geminiConfigured: false,
  lastSyncAt: null,
  rateLimit: null,
  kpis: {
    totalValueEur: 25000,
    investedEur: 20000,
    freeCashEur: 2500,
    positionsValueEur: 22500,
    unrealizedPnlEur: 2500,
    unrealizedPnlPct: 12.5,
    dayChangeEur: 120,
    dayChangePct: 0.48,
    weightedTerPct: 0.25,
  },
  positions: [],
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

describe("Weekly / Monthly Portfolio Brief Archive", () => {
  let tmpDbPath: string;
  const origEnv = process.env.SQLITE_DB_PATH;

  beforeEach(() => {
    tmpDbPath = path.join(os.tmpdir(), `t212-brief-test-${Date.now()}-${Math.random()}.sqlite`);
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

  it("saves briefs, computes net-worth delta against prior brief, and supports deletion", () => {
    const firstMetrics = buildPortfolioBriefMetrics(MOCK_SNAPSHOT, "weekly");
    expect(firstMetrics.cashDragPct).toBe(10);
    expect(firstMetrics.previousBriefValueEur).toBeNull();

    const saved1 = savePortfolioBrief({
      metrics: firstMetrics,
      briefMd: "### Brief 1",
      modelUsed: "gemini-4-neon",
      configured: true,
    });
    expect(saved1.id).toMatch(/^brief_/);

    // Second brief with +€1,500 portfolio growth
    const grownSnapshot: PortfolioSnapshot = {
      ...MOCK_SNAPSHOT,
      kpis: { ...MOCK_SNAPSHOT.kpis, totalValueEur: 26500 },
    };
    const secondMetrics = buildPortfolioBriefMetrics(grownSnapshot, "monthly");
    expect(secondMetrics.previousBriefValueEur).toBe(25000);
    expect(secondMetrics.deltaSinceLastBriefEur).toBe(1500);
    expect(secondMetrics.deltaSinceLastBriefPct).toBe(6);

    const list = listPortfolioBriefs();
    expect(list).toHaveLength(1);
    expect(deletePortfolioBrief(saved1.id)).toBe(true);
    expect(listPortfolioBriefs()).toHaveLength(0);
  });
});
