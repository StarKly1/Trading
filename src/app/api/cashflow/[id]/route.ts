import { NextResponse } from "next/server";
import {
  deleteCashflowTransaction,
  getEmergencyFundSettings,
  listCashflowTransactions,
  updateCashflowTransaction,
} from "@/lib/cashflow";
import { ALL_CASHFLOW_CATEGORIES, computeCashflowAnalytics } from "@/lib/cashflow-parser";
import type { CashflowCategory } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_CAT_SET = new Set<string>(ALL_CASHFLOW_CATEGORIES);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as {
      category?: string;
      isEssential?: boolean;
      isRecurring?: boolean;
      merchant?: string | null;
    };

    const category =
      typeof body.category === "string" && VALID_CAT_SET.has(body.category)
        ? (body.category as CashflowCategory)
        : undefined;

    const ok = updateCashflowTransaction(id, {
      category,
      isEssential: typeof body.isEssential === "boolean" ? body.isEssential : undefined,
      isRecurring: typeof body.isRecurring === "boolean" ? body.isRecurring : undefined,
      merchant: body.merchant,
    });

    if (!ok) {
      return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
    }

    const transactions = listCashflowTransactions(500);
    const settings = getEmergencyFundSettings();
    return NextResponse.json({
      ok: true,
      transactions,
      analytics: computeCashflowAnalytics(transactions, settings),
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to update transaction" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const ok = deleteCashflowTransaction(id);
    if (!ok) {
      return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
    }

    const transactions = listCashflowTransactions(500);
    const settings = getEmergencyFundSettings();
    return NextResponse.json({
      ok: true,
      transactions,
      analytics: computeCashflowAnalytics(transactions, settings),
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to delete transaction" },
      { status: 500 }
    );
  }
}
