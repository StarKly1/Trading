import { NextResponse } from "next/server";
import {
  getEmergencyFundSettings,
  insertCashflowTransaction,
  listCashflowTransactions,
  saveEmergencyFundSettings,
} from "@/lib/cashflow";
import {
  ALL_CASHFLOW_CATEGORIES,
  computeCashflowAnalytics,
  heuristicCategorizeTransaction,
} from "@/lib/cashflow-parser";
import { isGeminiConfigured } from "@/lib/gemini";
import type { CashflowCategory } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_CAT_SET = new Set<string>(ALL_CASHFLOW_CATEGORIES);

export async function GET() {
  try {
    const transactions = listCashflowTransactions(500);
    const settings = getEmergencyFundSettings();
    const analytics = computeCashflowAnalytics(transactions, settings);
    return NextResponse.json({
      transactions,
      analytics,
      settings,
      geminiConfigured: isGeminiConfigured(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to load cashflow data" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: "add_tx" | "save_settings";
      // settings fields
      emergencyFundEur?: number;
      emergencyTargetMonths?: number;
      // transaction fields
      bookedDate?: string;
      description?: string;
      amountEur?: number;
      category?: CashflowCategory;
      isEssential?: boolean;
      isRecurring?: boolean;
      notes?: string;
    };

    if (body.action === "save_settings") {
      const settings = saveEmergencyFundSettings({
        emergencyFundEur: body.emergencyFundEur,
        emergencyTargetMonths: body.emergencyTargetMonths,
      });
      const transactions = listCashflowTransactions(500);
      const analytics = computeCashflowAnalytics(transactions, settings);
      return NextResponse.json({ settings, analytics });
    }

    const bookedDate =
      typeof body.bookedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.bookedDate)
        ? body.bookedDate
        : new Date().toISOString().slice(0, 10);
    const description = typeof body.description === "string" ? body.description.trim() : "";
    const amountEur = Number(body.amountEur);

    if (!description || !Number.isFinite(amountEur) || Math.abs(amountEur) < 0.01) {
      return NextResponse.json(
        { error: "Provide a valid description and non-zero EUR amount." },
        { status: 400 }
      );
    }

    const inferred = heuristicCategorizeTransaction(description, amountEur);
    const category: CashflowCategory =
      typeof body.category === "string" && VALID_CAT_SET.has(body.category)
        ? (body.category as CashflowCategory)
        : inferred.category;

    const created = insertCashflowTransaction({
      bookedDate,
      description,
      merchant: inferred.merchant,
      amountEur,
      category,
      isEssential: body.isEssential ?? inferred.isEssential,
      isRecurring: body.isRecurring ?? inferred.isRecurring,
      sourceBank: "Manual",
      notes: body.notes ?? null,
    });

    const transactions = listCashflowTransactions(500);
    const settings = getEmergencyFundSettings();
    const analytics = computeCashflowAnalytics(transactions, settings);

    return NextResponse.json({
      transaction: created,
      analytics,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to save cashflow entry" },
      { status: 500 }
    );
  }
}
