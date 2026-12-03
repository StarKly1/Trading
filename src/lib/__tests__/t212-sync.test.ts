import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb, getMeta } from "../db";
import { importTrading212Csv } from "../csv-parser";
import { computePortugalTaxReport } from "../portugal-tax";
import { syncFromTrading212 } from "../t212";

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

function makeJsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

beforeEach(() => {
  tmpDbPath = path.join(
    os.tmpdir(),
    `t212-sync-test-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`
  );
  process.env.SQLITE_DB_PATH = tmpDbPath;
  process.env.T212_API_KEY = "test-key";
  process.env.T212_API_SECRET = "test-secret";
  process.env.T212_ENV = "demo";
  getDb();
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanupDb(tmpDbPath);
  delete process.env.SQLITE_DB_PATH;
  delete process.env.T212_API_KEY;
  delete process.env.T212_API_SECRET;
  delete process.env.T212_ENV;
});

describe("t212 sync reliability & deduplication", () => {
  it("paginates >250 orders across resumable syncs and pauses gracefully before hitting 429", async () => {
    const totalPages = 6; // 6 * 50 = 300 orders
    const futureReset = Math.floor(Date.now() / 1000) + 60;

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/equity/account/summary")) {
        return makeJsonResponse({ cash: { availableToTrade: 1234.56 } });
      }
      if (url.includes("/equity/metadata/instruments")) {
        return makeJsonResponse([]);
      }
      if (url.includes("/equity/positions")) {
        return makeJsonResponse([
          {
            ticker: "VWCEd_EQ",
            quantity: 10,
            averagePricePaid: 100,
            currentPrice: 120,
            instrument: { ticker: "VWCEd_EQ", isin: "IE00BK5BQT80", name: "VWCE", currency: "EUR" },
          },
        ]);
      }
      if (url.includes("/equity/history/orders")) {
        const cursorMatch = url.match(/page=(\d+)/);
        const pageNum = cursorMatch ? Number(cursorMatch[1]) : 1;
        const items = Array.from({ length: 50 }, (_, idx) => {
          const seq = (pageNum - 1) * 50 + idx + 1;
          return {
            order: {
              id: `ord-${seq}`,
              side: "BUY",
              instrument: { ticker: "VWCEd_EQ", isin: "IE00BK5BQT80", name: "VWCE", currency: "EUR" },
            },
            fill: {
              id: `fill-${seq}`,
              quantity: 1,
              price: 100,
              filledAt: `2025-01-01T00:00:${String(idx % 60).padStart(2, "0")}Z`,
              walletImpact: { netValue: 100, fxRate: 1 },
            },
          };
        });
        const nextPagePath =
          pageNum < totalPages ? `/api/v0/equity/history/orders?limit=50&page=${pageNum + 1}` : null;
        // Pause after page 3 with remaining=1 so resumable cursor is saved
        const remaining = pageNum === 3 ? "1" : "5";
        return makeJsonResponse({ items, nextPagePath }, 200, {
          "x-ratelimit-limit": "6",
          "x-ratelimit-remaining": remaining,
          "x-ratelimit-reset": String(futureReset),
        });
      }
      if (url.includes("/equity/history/dividends")) {
        return makeJsonResponse({ items: [], nextPagePath: null });
      }
      return makeJsonResponse({}, 404);
    });

    // First sync stops gracefully after page 3 (150 orders) and saves cursor
    const res1 = await syncFromTrading212();
    expect(res1.ordersCount).toBe(150);
    expect(res1.hasMoreHistory).toBe(true);
    expect(getMeta("t212_orders_next_path")).toContain("page=4");
    expect(getMeta("t212_history_backfill_complete")).toBeNull();

    // Second sync resumes from page 4 and completes remaining 150 orders (total 300)
    const res2 = await syncFromTrading212();
    expect(res2.ordersCount).toBe(150);
    expect(res2.hasMoreHistory).toBe(false);
    expect(getMeta("t212_history_backfill_complete")).toBe("true");
    expect(getMeta("t212_orders_next_path")).toBeNull();

    const db = getDb();
    const totalSynced = (
      db.prepare("SELECT COUNT(*) as c FROM orders WHERE source = 't212_api'").get() as { c: number }
    ).c;
    expect(totalSynced).toBe(300);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("leaves existing SQLite positions and orders intact on 500/429 API failure", async () => {
    const db = getDb();
    const beforePos = (db.prepare("SELECT COUNT(*) as c FROM positions").get() as { c: number }).c;
    const beforeOrd = (db.prepare("SELECT COUNT(*) as c FROM orders").get() as { c: number }).c;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/equity/positions")) {
        return makeJsonResponse({ error: "Too Many Requests" }, 429);
      }
      return makeJsonResponse({ cash: { availableToTrade: 10 } }, 200);
    });

    await expect(syncFromTrading212()).rejects.toThrow(/429/);

    const afterPos = (db.prepare("SELECT COUNT(*) as c FROM positions").get() as { c: number }).c;
    const afterOrd = (db.prepare("SELECT COUNT(*) as c FROM orders").get() as { c: number }).c;
    expect(afterPos).toBe(beforePos);
    expect(afterOrd).toBe(beforeOrd);
    expect(getMeta("data_source")).toBe("demo");
  });

  it("does not double-count orders in FIFO when T212 API sync runs after CSV import", async () => {
    const csv = [
      "Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total (EUR),ID",
      "Market buy,2024-01-10 10:00:00,IE00BK5BQT80,VWCEd_EQ,Vanguard FTSE All-World UCITS ETF,10,100.00,EUR,1,1000.00,csv-b1",
      "Market sell,2026-03-10 10:00:00,IE00BK5BQT80,VWCEd_EQ,Vanguard FTSE All-World UCITS ETF,4,130.00,EUR,1,520.00,csv-s1",
    ].join("\n");
    await importTrading212Csv(csv);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/equity/account/summary")) {
        return makeJsonResponse({ cash: { availableToTrade: 500 } });
      }
      if (url.includes("/equity/metadata/instruments")) {
        return makeJsonResponse([]);
      }
      if (url.includes("/equity/positions")) {
        return makeJsonResponse([
          {
            ticker: "VWCEd_EQ",
            quantity: 6,
            averagePricePaid: 100,
            currentPrice: 135,
            instrument: { ticker: "VWCEd_EQ", isin: "IE00BK5BQT80", name: "VWCE", currency: "EUR" },
          },
        ]);
      }
      if (url.includes("/equity/history/orders")) {
        return makeJsonResponse({
          items: [
            {
              order: { id: "api-b1", side: "BUY", instrument: { ticker: "VWCEd_EQ", isin: "IE00BK5BQT80", name: "VWCE", currency: "EUR" } },
              fill: { id: "api-fb1", quantity: 10, price: 100, filledAt: "2024-01-10T10:00:00Z", walletImpact: { netValue: 1000, fxRate: 1 } },
            },
            {
              order: { id: "api-s1", side: "SELL", instrument: { ticker: "VWCEd_EQ", isin: "IE00BK5BQT80", name: "VWCE", currency: "EUR" } },
              fill: { id: "api-fs1", quantity: 4, price: 130, filledAt: "2026-03-10T10:00:00Z", walletImpact: { netValue: 520, fxRate: 1 } },
            },
          ],
          nextPagePath: null,
        });
      }
      if (url.includes("/equity/history/dividends")) {
        return makeJsonResponse({ items: [], nextPagePath: null });
      }
      return makeJsonResponse({}, 404);
    });

    await syncFromTrading212();

    // Portugal tax engine should use CSV as authoritative source and produce exactly 1 disposal (not 2!)
    const report = computePortugalTaxReport({ year: 2026, applyInflationCoeff: false });
    expect(report.dataSource).toBe("csv");
    expect(report.quadro92A).toHaveLength(1);
    expect(report.quadro92A[0].quantity).toBe(4);
    expect(report.quadro92A[0].grossGainLossEur).toBeCloseTo(120, 2);
  });
});
