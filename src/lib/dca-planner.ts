import { getDb, getMeta, setMeta, withTransaction } from "./db";
import type { TargetAllocationRecord } from "./types";

export { computeDcaPlan, type DcaTargetInput } from "./dca-math";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function getSavedTargetAllocations(): TargetAllocationRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT symbol, isin, name, target_weight_pct, updated_at
       FROM target_allocations
       ORDER BY target_weight_pct DESC, symbol ASC`
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    symbol: String(r.symbol),
    isin: r.isin ? String(r.isin) : null,
    name: String(r.name),
    targetWeightPct: Number(r.target_weight_pct),
    updatedAt: String(r.updated_at),
  }));
}

export function saveTargetAllocations(
  targets: Array<{
    symbol: string;
    isin?: string | null;
    name: string;
    targetWeightPct: number;
  }>,
  monthlyContributionEur?: number
): TargetAllocationRecord[] {
  const nowIso = new Date().toISOString();
  const cleaned = targets
    .map((t) => ({
      symbol: t.symbol.trim().toUpperCase(),
      isin: t.isin ? t.isin.trim().toUpperCase() : null,
      name: (t.name || t.symbol).trim(),
      targetWeightPct: Math.max(0, Math.min(100, round2(Number(t.targetWeightPct) || 0))),
    }))
    .filter((t) => t.symbol.length > 0);

  withTransaction((db) => {
    db.exec("DELETE FROM target_allocations");
    const stmt = db.prepare(
      `INSERT INTO target_allocations (symbol, isin, name, target_weight_pct, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const item of cleaned) {
      stmt.run(item.symbol, item.isin, item.name, item.targetWeightPct, nowIso);
    }
  });

  if (
    monthlyContributionEur !== undefined &&
    Number.isFinite(monthlyContributionEur) &&
    monthlyContributionEur >= 0
  ) {
    setMeta("dca_monthly_eur", String(round2(monthlyContributionEur)));
  }

  return getSavedTargetAllocations();
}

export function getSavedMonthlyContributionEur(): number {
  const raw = getMeta("dca_monthly_eur");
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 500;
}
