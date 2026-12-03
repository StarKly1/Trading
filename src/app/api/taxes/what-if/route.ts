import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCache, setCache } from "@/lib/db";
import { isGeminiConfigured, reviewWhatIfSell, type ModelTier } from "@/lib/gemini";
import { getOpenFifoLotsSnapshot } from "@/lib/portugal-tax";
import { simulateHypotheticalSale } from "@/lib/what-if-sell-math";

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedWhatIfReview {
  memo: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}

export async function GET() {
  try {
    const snapshot = getOpenFifoLotsSnapshot();
    return NextResponse.json({
      dataSource: snapshot.dataSource,
      holdings: snapshot.holdings,
      geminiConfigured: isGeminiConfigured(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to load open FIFO lots" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      isin?: string;
      yahooSymbol?: string;
      mode?: "shares" | "eur";
      amount?: number;
      saleDateStr?: string;
      salePriceEur?: number;
      sellFeeEur?: number;
      applyInflationCoeff?: boolean;
      taxRatePct?: number;
      modelTier?: ModelTier;
      forceRefresh?: boolean;
    };

    const snapshot = getOpenFifoLotsSnapshot();
    const holding =
      snapshot.holdings.find(
        (h) =>
          (body.isin && h.isin.toUpperCase() === body.isin.toUpperCase()) ||
          (body.yahooSymbol && h.yahooSymbol.toUpperCase() === body.yahooSymbol.toUpperCase())
      ) ?? snapshot.holdings[0];

    if (!holding) {
      return NextResponse.json(
        { error: "No open FIFO lots available to simulate." },
        { status: 400 }
      );
    }

    const mode = body.mode === "eur" ? "eur" : "shares";
    const amount = Number(body.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { error: "Enter a positive quantity or EUR amount to simulate." },
        { status: 400 }
      );
    }

    const saleDateStr =
      typeof body.saleDateStr === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.saleDateStr)
        ? body.saleDateStr
        : new Date().toISOString().slice(0, 10);

    const simulation = simulateHypotheticalSale({
      holding,
      mode,
      amount,
      saleDateStr,
      salePriceEur:
        typeof body.salePriceEur === "number" && body.salePriceEur > 0
          ? body.salePriceEur
          : holding.currentPriceEur,
      sellFeeEur: typeof body.sellFeeEur === "number" && body.sellFeeEur >= 0 ? body.sellFeeEur : 0,
      applyInflationCoeff: body.applyInflationCoeff ?? true,
      taxRatePct:
        typeof body.taxRatePct === "number" && body.taxRatePct >= 0 && body.taxRatePct <= 53
          ? body.taxRatePct
          : 28,
    });

    const modelTier: ModelTier = body.modelTier === "deep" ? "deep" : "fast";
    const fingerprint = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          v: 1,
          modelTier,
          isin: simulation.isin,
          saleDateStr: simulation.saleDateStr,
          salePriceEur: simulation.salePriceEur,
          totalQtySold: simulation.totalQtySold,
          taxRatePct: simulation.taxRatePct,
          estimatedTaxEur: simulation.estimatedTaxEur,
          totalTaxableGainLossEur: simulation.totalTaxableGainLossEur,
          waitAlerts: simulation.waitAlerts.slice(0, 3),
        })
      )
      .digest("hex")
      .slice(0, 24);

    const cacheKey = `whatif_review:${fingerprint}`;
    if (!body.forceRefresh) {
      const cached = getCache<CachedWhatIfReview>(cacheKey);
      if (cached) {
        return NextResponse.json({
          simulation,
          ...cached,
          cached: true,
        });
      }
    }

    const review = await reviewWhatIfSell({ simulation, modelTier });
    if (review.configured) {
      setCache<CachedWhatIfReview>(cacheKey, review, CACHE_TTL_MS);
    }

    return NextResponse.json({
      simulation,
      ...review,
      cached: false,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to simulate what-if disposal" },
      { status: 500 }
    );
  }
}
