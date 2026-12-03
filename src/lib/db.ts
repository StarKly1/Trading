import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { seedDemoDatabase } from "./seed";
import type { DataSourceMode, RateLimitState } from "./types";

let dbInstance: DatabaseSync | null = null;
let dbInstancePath: string | null = null;
let lastCachePruneAt = 0;
const CACHE_PRUNE_INTERVAL_MS = 10 * 60 * 1000;

export function closeDb(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore if already closed
    }
    dbInstance = null;
    dbInstancePath = null;
  }
}

export function getDbPath(): string {
  const configured = process.env.SQLITE_DB_PATH;
  if (configured && configured.trim().length > 0) {
    return path.isAbsolute(configured)
      ? configured
      : path.join(/*turbopackIgnore: true*/ process.cwd(), configured);
  }
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "t212.sqlite");
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS instruments (
      t212_ticker TEXT PRIMARY KEY,
      isin TEXT,
      yahoo_symbol TEXT,
      name TEXT,
      asset_type TEXT DEFAULT 'ETF',
      distribution TEXT DEFAULT 'Acc',
      currency TEXT DEFAULT 'EUR',
      ter REAL,
      sector TEXT DEFAULT 'Broad Market',
      region TEXT DEFAULT 'Global',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_instruments_isin ON instruments(isin);

    CREATE TABLE IF NOT EXISTS positions (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      t212_ticker TEXT NOT NULL,
      yahoo_symbol TEXT NOT NULL,
      isin TEXT NOT NULL,
      name TEXT NOT NULL,
      asset_type TEXT NOT NULL,
      distribution TEXT NOT NULL,
      currency TEXT NOT NULL,
      ter REAL,
      sector TEXT NOT NULL,
      region TEXT NOT NULL,
      quantity REAL NOT NULL,
      avg_cost_eur REAL NOT NULL,
      current_price_eur REAL NOT NULL,
      prev_close_eur REAL NOT NULL,
      fx_rate REAL NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      action TEXT NOT NULL,
      executed_at TEXT NOT NULL,
      isin TEXT NOT NULL,
      t212_ticker TEXT NOT NULL,
      name TEXT NOT NULL,
      quantity REAL NOT NULL,
      price_native REAL NOT NULL,
      currency TEXT NOT NULL,
      fx_rate REAL NOT NULL DEFAULT 1,
      total_eur REAL NOT NULL,
      fee_eur REAL NOT NULL DEFAULT 0,
      tax_eur REAL NOT NULL DEFAULT 0,
      notes TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_orders_executed ON orders(executed_at);
    CREATE INDEX IF NOT EXISTS idx_orders_isin ON orders(isin);

    CREATE TABLE IF NOT EXISTS dividends (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      paid_at TEXT NOT NULL,
      isin TEXT NOT NULL,
      t212_ticker TEXT NOT NULL,
      name TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 0,
      gross_eur REAL NOT NULL,
      withholding_tax_eur REAL NOT NULL DEFAULT 0,
      net_eur REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'EUR',
      country_code TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dividends_paid_at ON dividends(paid_at);

    CREATE TABLE IF NOT EXISTS watchlist (
      yahoo_symbol TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      isin TEXT,
      asset_type TEXT NOT NULL DEFAULT 'ETF',
      added_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS market_cache (
      cache_key TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS corporate_actions (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      executed_at TEXT NOT NULL,
      isin TEXT NOT NULL,
      t212_ticker TEXT NOT NULL,
      action_type TEXT NOT NULL,
      ratio REAL NOT NULL,
      old_quantity REAL NOT NULL,
      new_quantity REAL NOT NULL,
      notes TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_corp_actions_isin_date ON corporate_actions(isin, executed_at);

    CREATE TABLE IF NOT EXISTS cash_interest (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      paid_at TEXT NOT NULL,
      gross_eur REAL NOT NULL,
      withholding_tax_eur REAL NOT NULL DEFAULT 0,
      net_eur REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'EUR',
      country_code TEXT NOT NULL DEFAULT '196',
      description TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_cash_interest_paid_at ON cash_interest(paid_at);

    CREATE TABLE IF NOT EXISTS target_allocations (
      symbol TEXT PRIMARY KEY,
      isin TEXT,
      name TEXT NOT NULL,
      target_weight_pct REAL NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fund_documents (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL,
      matched_symbol TEXT,
      isin TEXT,
      fund_name TEXT NOT NULL,
      doc_type TEXT NOT NULL DEFAULT 'KID',
      issuer TEXT,
      domicile TEXT,
      ter_pct REAL,
      distribution_policy TEXT,
      replication_method TEXT,
      currency TEXT,
      asset_class TEXT,
      benchmark TEXT,
      sri_risk_score INTEGER,
      recommended_holding_years INTEGER,
      top_holdings_json TEXT NOT NULL DEFAULT '[]',
      sector_weights_json TEXT NOT NULL DEFAULT '[]',
      region_weights_json TEXT NOT NULL DEFAULT '[]',
      key_risks_json TEXT NOT NULL DEFAULT '[]',
      summary_md TEXT NOT NULL,
      model_used TEXT NOT NULL,
      configured INTEGER NOT NULL DEFAULT 1,
      applied_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_fund_docs_symbol ON fund_documents(matched_symbol);
    CREATE INDEX IF NOT EXISTS idx_fund_docs_isin ON fund_documents(isin);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_fund_docs_hash ON fund_documents(file_hash);

    CREATE TABLE IF NOT EXISTS portfolio_briefs (
      id TEXT PRIMARY KEY,
      cadence TEXT NOT NULL,
      period_label TEXT NOT NULL,
      total_value_eur REAL NOT NULL,
      invested_eur REAL NOT NULL,
      free_cash_eur REAL NOT NULL,
      unrealized_pnl_eur REAL NOT NULL,
      drift_pct REAL,
      metrics_json TEXT NOT NULL,
      brief_md TEXT NOT NULL,
      model_used TEXT NOT NULL,
      configured INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_briefs_created ON portfolio_briefs(created_at);

    CREATE TABLE IF NOT EXISTS cashflow_transactions (
      id TEXT PRIMARY KEY,
      booked_date TEXT NOT NULL,
      description TEXT NOT NULL,
      merchant TEXT,
      amount_eur REAL NOT NULL,
      category TEXT NOT NULL,
      is_essential INTEGER NOT NULL DEFAULT 0,
      is_recurring INTEGER NOT NULL DEFAULT 0,
      source_bank TEXT NOT NULL DEFAULT 'Manual',
      dedup_hash TEXT,
      notes TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cf_tx_date ON cashflow_transactions(booked_date);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cf_tx_dedup ON cashflow_transactions(dedup_hash);

    CREATE TABLE IF NOT EXISTS t212_cash_events (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      event_type TEXT NOT NULL,
      amount_eur REAL NOT NULL,
      merchant TEXT,
      notes TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_t212_cash_occurred ON t212_cash_events(occurred_at);
  `);
}

export function pruneExpiredCache(targetDb?: DatabaseSync): number {
  const db = targetDb ?? getDb();
  const result = db
    .prepare("DELETE FROM market_cache WHERE expires_at < ?")
    .run(Date.now());
  lastCachePruneAt = Date.now();
  return Number(result.changes ?? 0);
}

export function getDb(): DatabaseSync {
  const dbPath = getDbPath();
  if (dbInstance && dbInstancePath === dbPath) {
    return dbInstance;
  }
  if (dbInstance) {
    closeDb();
  }

  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  initializeSchema(db);
  pruneExpiredCache(db);

  const seededRow = db
    .prepare("SELECT value FROM app_meta WHERE key = 'seeded'")
    .get() as { value: string } | undefined;

  if (!seededRow) {
    seedDemoDatabase(db);
  }

  dbInstance = db;
  dbInstancePath = dbPath;
  return db;
}

export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn(db);
    db.exec("COMMIT");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore rollback errors if transaction already aborted
    }
    throw err;
  }
}

export function getMeta(key: string): string | null {
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM app_meta WHERE key = ?")
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setMeta(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO app_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

export function deleteMeta(key: string): void {
  const db = getDb();
  db.prepare("DELETE FROM app_meta WHERE key = ?").run(key);
}

export function getDataSourceMode(): DataSourceMode {
  const raw = getMeta("data_source");
  if (raw === "csv" || raw === "t212_api" || raw === "demo") {
    return raw;
  }
  return "demo";
}

export function getRateLimitMap(): Record<string, RateLimitState> {
  const rawMap = getMeta("t212_rate_limits");
  if (rawMap) {
    try {
      const parsed = JSON.parse(rawMap) as Record<string, RateLimitState>;
      if (parsed && typeof parsed === "object") {
        return parsed;
      }
    } catch {
      // fall through to legacy check
    }
  }

  // Backward compatibility with legacy single-slot key
  const legacyRaw = getMeta("t212_rate_limit");
  if (legacyRaw) {
    try {
      const legacy = JSON.parse(legacyRaw) as RateLimitState;
      if (legacy && typeof legacy === "object") {
        return { [legacy.endpoint || "default"]: legacy };
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function setEndpointRateLimit(endpoint: string, state: RateLimitState): void {
  const map = getRateLimitMap();
  const normalized: RateLimitState = {
    ...state,
    endpoint,
    updatedAt: state.updatedAt ?? new Date().toISOString(),
  };
  map[endpoint] = normalized;
  setMeta("t212_rate_limits", JSON.stringify(map));
}

export function getRateLimitState(): RateLimitState | null {
  const map = getRateLimitMap();
  const entries = Object.values(map);
  if (entries.length === 0) return null;
  entries.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  return entries[0] ?? null;
}

export function setRateLimitState(state: RateLimitState): void {
  setEndpointRateLimit(state.endpoint || "default", state);
}

export function getCache<T>(cacheKey: string): T | null {
  const db = getDb();
  const now = Date.now();
  const row = db
    .prepare("SELECT payload_json, expires_at FROM market_cache WHERE cache_key = ?")
    .get(cacheKey) as { payload_json: string; expires_at: number } | undefined;

  if (!row || row.expires_at < now) {
    return null;
  }
  try {
    return JSON.parse(row.payload_json) as T;
  } catch {
    return null;
  }
}

export function setCache<T>(cacheKey: string, payload: T, ttlMs: number): void {
  const db = getDb();
  const now = Date.now();
  if (now - lastCachePruneAt >= CACHE_PRUNE_INTERVAL_MS) {
    pruneExpiredCache(db);
  }
  const expiresAt = now + ttlMs;
  db.prepare(
    `INSERT INTO market_cache (cache_key, payload_json, expires_at) VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET payload_json = excluded.payload_json, expires_at = excluded.expires_at`
  ).run(cacheKey, JSON.stringify(payload), expiresAt);
}

export function resetToDemoData(): void {
  withTransaction((db) => {
    db.exec(`
      DELETE FROM positions;
      DELETE FROM orders;
      DELETE FROM dividends;
      DELETE FROM corporate_actions;
      DELETE FROM cash_interest;
      DELETE FROM t212_cash_events;
      DELETE FROM watchlist;
      DELETE FROM app_meta WHERE key IN (
        'data_source',
        'free_cash_eur',
        'last_sync_at',
        'seeded',
        't212_orders_cursor',
        't212_dividends_cursor',
        't212_orders_next_path',
        't212_dividends_next_path',
        't212_history_backfill_complete',
        't212_rate_limits',
        't212_rate_limit'
      );
    `);
    seedDemoDatabase(db);
  });
}
