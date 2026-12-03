import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getEmergencyFundSettings, listCashflowTransactions } from "@/lib/cashflow";
import { computeCashflowAnalytics } from "@/lib/cashflow-parser";
import { getCache, setCache } from "@/lib/db";
import { reviewCashflowWithGemini, type ModelTier } from "@/lib/gemini";

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedCashflowReview {
  memo: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      modelTier?: ModelTier;
      forceRefresh?: boolean;
    };
    const modelTier: ModelTier = body.modelTier === "deep" ? "deep" : "fast";

    const transactions = listCashflowTransactions(500);
    const settings = getEmergencyFundSettings();
    const analytics = computeCashflowAnalytics(transactions, settings);

    const fp = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          v: 1,
          modelTier,
          txCount: analytics.transactionCount,
          income: analytics.avgMonthlyIncomeEur,
          expense: analytics.avgMonthlyExpenseEur,
          ef: analytics.emergencyFundEur,
          targetMonths: analytics.emergencyTargetMonths,
          cats: analytics.categoryBreakdown.slice(0, 6),
        })
      )
      .digest("hex")
      .slice(0, 24);

    const cacheKey = `cashflow_review:${fp}`;
    if (!body.forceRefresh) {
      const cached = getCache<CachedCashflowReview>(cacheKey);
      if (cached) {
        return NextResponse.json({
          analytics,
          ...cached,
          cached: true,
        });
      }
    }

    const result = await reviewCashflowWithGemini({ analytics, modelTier });
    if (result.configured) {
      setCache<CachedCashflowReview>(cacheKey, result, CACHE_TTL_MS);
    }

    return NextResponse.json({
      analytics,
      ...result,
      cached: false,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to generate cashflow review" },
      { status: 500 }
    );
  }
}
