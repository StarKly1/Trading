import { NextResponse } from "next/server";
import {
  batchApplyCashflowCategories,
  getEmergencyFundSettings,
  listCashflowTransactions,
} from "@/lib/cashflow";
import { computeCashflowAnalytics } from "@/lib/cashflow-parser";
import { categorizeTransactionsWithGemini } from "@/lib/gemini";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      scope?: "other" | "all";
    };
    const scope = body.scope === "all" ? "all" : "other";

    const currentTx = listCashflowTransactions(500);
    const targets = (
      scope === "all" ? currentTx : currentTx.filter((t) => t.category === "Other")
    )
      .slice(0, 80)
      .map((t) => ({
        id: t.id,
        description: t.description,
        amountEur: t.amountEur,
        bookedDate: t.bookedDate,
      }));

    if (targets.length === 0) {
      const settings = getEmergencyFundSettings();
      return NextResponse.json({
        updatedCount: 0,
        configured: true,
        transactions: currentTx,
        analytics: computeCashflowAnalytics(currentTx, settings),
      });
    }

    const aiRes = await categorizeTransactionsWithGemini({
      items: targets,
      modelTier: "fast",
    });

    const updatedCount = batchApplyCashflowCategories(aiRes.results);
    const transactions = listCashflowTransactions(500);
    const settings = getEmergencyFundSettings();
    const analytics = computeCashflowAnalytics(transactions, settings);

    return NextResponse.json({
      updatedCount,
      modelUsed: aiRes.modelUsed,
      configured: aiRes.configured,
      transactions,
      analytics,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to categorize transactions" },
      { status: 500 }
    );
  }
}
