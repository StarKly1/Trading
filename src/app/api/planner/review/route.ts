import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCache, setCache } from "@/lib/db";
import {
  computeDcaPlan,
  getSavedMonthlyContributionEur,
  getSavedTargetAllocations,
  type DcaTargetInput,
} from "@/lib/dca-planner";
import { listFundDocuments } from "@/lib/fund-documents";
import { AI_DISCLAIMER, generateDcaPlanReview, type ModelTier } from "@/lib/gemini";
import { getPortfolioSnapshot } from "@/lib/portfolio";

export const dynamic = "force-dynamic";

const REVIEW_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

interface CachedReview {
  memo: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      targets?: DcaTargetInput[];
      monthlyContributionEur?: number;
      includeFreeCash?: boolean;
      modelTier?: ModelTier;
      force?: boolean;
    };

    const modelTier: ModelTier = body.modelTier === "deep" ? "deep" : "fast";
    const portfolio = await getPortfolioSnapshot({ refreshLiveQuotes: true });
    const savedTargets = getSavedTargetAllocations();

    const targets =
      Array.isArray(body.targets) && body.targets.length > 0
        ? body.targets
        : savedTargets.length > 0
          ? savedTargets
          : undefined;

    const monthlyContributionEur =
      body.monthlyContributionEur !== undefined && Number.isFinite(body.monthlyContributionEur)
        ? Math.max(0, body.monthlyContributionEur)
        : getSavedMonthlyContributionEur();

    const plan = computeDcaPlan({
      positions: portfolio.positions,
      targets,
      monthlyContributionEur,
      freeCashEur: portfolio.kpis.freeCashEur,
      includeFreeCash: Boolean(body.includeFreeCash),
    });

    const documents = listFundDocuments();

    const fingerprint = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          tier: modelTier,
          deployable: plan.deployableCashEur,
          rows: plan.rows.map((r) => [
            r.symbol,
            Math.round(r.currentValueEur),
            r.targetWeightPct,
            r.buyAmountEur,
          ]),
          docs: documents.map((d) => d.fileHash),
        })
      )
      .digest("hex")
      .slice(0, 24);

    const cacheKey = `dca_review:${fingerprint}`;
    if (!body.force) {
      const cached = getCache<CachedReview>(cacheKey);
      if (cached) {
        return NextResponse.json({
          ...cached,
          cached: true,
          plan,
          disclaimer: AI_DISCLAIMER,
        });
      }
    }

    const result = await generateDcaPlanReview({
      plan,
      portfolio,
      documents,
      modelTier,
    });

    if (result.configured && !result.memo.includes("Gemini API Error")) {
      setCache(cacheKey, result, REVIEW_CACHE_TTL_MS);
    }

    return NextResponse.json({
      ...result,
      cached: false,
      plan,
      disclaimer: AI_DISCLAIMER,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to generate DCA allocation memo" },
      { status: 500 }
    );
  }
}
