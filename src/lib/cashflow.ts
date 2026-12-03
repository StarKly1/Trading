import crypto from "node:crypto";
import type { ParsedBankRow } from "./cashflow-parser";
import { getDb, getMeta, setMeta, withTransaction } from "./db";
import type { CashflowCategory, CashflowTransaction } from "./types";

export function getEmergencyFundSettings(): {
  emergencyFundEur: number;
  emergencyTargetMonths: number;
} {
  const efRaw = Number(getMeta("cashflow_emergency_fund_eur") ?? "0");
  const monthsRaw = Number(getMeta("cashflow_emergency_target_months") ?? "6");
  return {
    emergencyFundEur: Number.isFinite(efRaw) && efRaw >= 0 ? Math.round(efRaw * 100) / 100 : 0,
    emergencyTargetMonths:
      Number.isFinite(monthsRaw) && monthsRaw >= 1 && monthsRaw <= 24 ? Math.round(monthsRaw) : 6,
  };
}

export function saveEmergencyFundSettings(input: {
  emergencyFundEur?: number;
  emergencyTargetMonths?: number;
}): {
  emergencyFundEur: number;
  emergencyTargetMonths: number;
} {
  if (typeof input.emergencyFundEur === "number" && Number.isFinite(input.emergencyFundEur)) {
    setMeta("cashflow_emergency_fund_eur", String(Math.max(0, Math.round(input.emergencyFundEur * 100) / 100)));
  }
  if (
    typeof input.emergencyTargetMonths === "number" &&
    Number.isFinite(input.emergencyTargetMonths)
  ) {
    setMeta(
      "cashflow_emergency_target_months",
      String(Math.max(1, Math.min(24, Math.round(input.emergencyTargetMonths))))
    );
  }
  return getEmergencyFundSettings();
}

export function buildCashflowDedupHash(row: {
  bookedDate: string;
  amountEur: number;
  description: string;
}): string {
  const normDesc = row.description.toLowerCase().replace(/\s+/g, " ").trim();
  return crypto
    .createHash("sha256")
    .update(`${row.bookedDate}|${row.amountEur.toFixed(2)}|${normDesc}`)
    .digest("hex")
    .slice(0, 32);
}

export function listCashflowTransactions(limit = 500): CashflowTransaction[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, booked_date, description, merchant, amount_eur, category,
              is_essential, is_recurring, source_bank, notes, created_at
       FROM cashflow_transactions
       ORDER BY booked_date DESC, created_at DESC
       LIMIT ?`
    )
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    bookedDate: String(r.booked_date),
    description: String(r.description),
    merchant: r.merchant ? String(r.merchant) : null,
    amountEur: Number(r.amount_eur),
    category: String(r.category) as CashflowCategory,
    isEssential: Boolean(Number(r.is_essential)),
    isRecurring: Boolean(Number(r.is_recurring)),
    sourceBank: String(r.source_bank),
    notes: r.notes ? String(r.notes) : null,
    createdAt: String(r.created_at),
  }));
}

export function insertCashflowTransaction(input: {
  bookedDate: string;
  description: string;
  merchant?: string | null;
  amountEur: number;
  category: CashflowCategory;
  isEssential: boolean;
  isRecurring: boolean;
  sourceBank?: string;
  notes?: string | null;
}): CashflowTransaction {
  const db = getDb();
  const id = `cf_${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO cashflow_transactions
      (id, booked_date, description, merchant, amount_eur, category,
       is_essential, is_recurring, source_bank, dedup_hash, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
  ).run(
    id,
    input.bookedDate,
    input.description.trim().slice(0, 200),
    input.merchant ? input.merchant.trim().slice(0, 60) : null,
    Math.round(input.amountEur * 100) / 100,
    input.category,
    input.isEssential ? 1 : 0,
    input.isRecurring ? 1 : 0,
    input.sourceBank || "Manual",
    input.notes ? input.notes.trim().slice(0, 200) : null,
    createdAt
  );

  return {
    id,
    bookedDate: input.bookedDate,
    description: input.description.trim().slice(0, 200),
    merchant: input.merchant ? input.merchant.trim().slice(0, 60) : null,
    amountEur: Math.round(input.amountEur * 100) / 100,
    category: input.category,
    isEssential: input.isEssential,
    isRecurring: input.isRecurring,
    sourceBank: input.sourceBank || "Manual",
    notes: input.notes ? input.notes.trim().slice(0, 200) : null,
    createdAt,
  };
}

export function importCashflowRows(rows: ParsedBankRow[]): {
  insertedIds: string[];
  insertedCount: number;
  duplicateCount: number;
} {
  const insertedIds: string[] = [];
  let duplicateCount = 0;
  const now = new Date().toISOString();

  withTransaction((db) => {
    const stmt = db.prepare(
      `INSERT OR IGNORE INTO cashflow_transactions
        (id, booked_date, description, merchant, amount_eur, category,
         is_essential, is_recurring, source_bank, dedup_hash, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    );

    for (const r of rows) {
      const id = `cf_${crypto.randomUUID()}`;
      const hash = buildCashflowDedupHash(r);
      const res = stmt.run(
        id,
        r.bookedDate,
        r.description,
        r.merchant,
        r.amountEur,
        r.category,
        r.isEssential ? 1 : 0,
        r.isRecurring ? 1 : 0,
        r.sourceBank,
        hash,
        now
      );
      if (Number(res.changes ?? 0) > 0) {
        insertedIds.push(id);
      } else {
        duplicateCount += 1;
      }
    }
  });

  return {
    insertedIds,
    insertedCount: insertedIds.length,
    duplicateCount,
  };
}

export function batchApplyCashflowCategories(
  updates: Array<{
    id: string;
    category: CashflowCategory;
    isEssential: boolean;
    isRecurring: boolean;
    merchant: string | null;
  }>
): number {
  if (updates.length === 0) return 0;
  let updated = 0;

  withTransaction((db) => {
    const stmt = db.prepare(
      `UPDATE cashflow_transactions
       SET category = ?, is_essential = ?, is_recurring = ?, merchant = COALESCE(?, merchant)
       WHERE id = ?`
    );
    for (const u of updates) {
      const res = stmt.run(
        u.category,
        u.isEssential ? 1 : 0,
        u.isRecurring ? 1 : 0,
        u.merchant,
        u.id
      );
      updated += Number(res.changes ?? 0);
    }
  });

  return updated;
}

export function updateCashflowTransaction(
  id: string,
  patch: {
    category?: CashflowCategory;
    isEssential?: boolean;
    isRecurring?: boolean;
    merchant?: string | null;
  }
): boolean {
  const db = getDb();
  const existing = db
    .prepare(
      "SELECT category, is_essential, is_recurring, merchant FROM cashflow_transactions WHERE id = ?"
    )
    .get(id) as
    | { category: string; is_essential: number; is_recurring: number; merchant: string | null }
    | undefined;
  if (!existing) return false;

  const res = db
    .prepare(
      `UPDATE cashflow_transactions
       SET category = ?, is_essential = ?, is_recurring = ?, merchant = ?
       WHERE id = ?`
    )
    .run(
      patch.category ?? existing.category,
      patch.isEssential !== undefined ? (patch.isEssential ? 1 : 0) : existing.is_essential,
      patch.isRecurring !== undefined ? (patch.isRecurring ? 1 : 0) : existing.is_recurring,
      patch.merchant !== undefined ? patch.merchant : existing.merchant,
      id
    );
  return Number(res.changes ?? 0) > 0;
}

export function deleteCashflowTransaction(id: string): boolean {
  const db = getDb();
  const res = db.prepare("DELETE FROM cashflow_transactions WHERE id = ?").run(id);
  return Number(res.changes ?? 0) > 0;
}
