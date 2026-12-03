import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCache, setCache } from "@/lib/db";
import { listFundDocuments } from "@/lib/fund-documents";
import { generateRiskXRayMemo, isGeminiConfigured, type ModelTier } from "@/lib/gemini";
import { getPortfolioSnapshot } from "@/lib/portfolio";
import { computePortfolioRiskXRay } from "@/lib/risk-xray";

export const dynamic = "force-dynamic";

const XRAY_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface CachedXRayMemo {
  memo: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
  generatedAt: string;
}

function buildXRayFingerprint(
  modelTier: ModelTier,
  positions: Array<{ yahooSymbol: string; marketValueEur: number }>,
  docHashes: string[]
): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        v: 1,
        modelTier,
        positions: positions.map((p) => [p.yahooSymbol, Math.round(p.marketValueEur)]),
        docHashes: [...docHashes].sort(),
      })
    )
    .digest("hex")
    .slice(0, 24);
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const tierParam = url.searchParams.get("modelTier") === "deep" ? "deep" : "fast";

    const portfolio = await getPortfolioSnapshot({ refreshLiveQuotes: false });
    const documents = listFundDocuments();
    const xray = computePortfolioRiskXRay(portfolio, documents);

    const fp = buildXRayFingerprint(
      tierParam,
      portfolio.positions,
      documents.map((d) => d.fileHash)
    );
    const cachedMemo = getCache<CachedXRayMemo>(`risk_xray_memo:${fp}`);

    return NextResponse.json({
      xray,
      cachedMemo: cachedMemo ? { ...cachedMemo, cached: true } : null,
      geminiConfigured: isGeminiConfigured(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to compute portfolio risk X-Ray" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      modelTier?: ModelTier;
      forceRefresh?: boolean;
    };
    const modelTier: ModelTier = body.modelTier === "deep" ? "deep" : "fast";

    const portfolio = await getPortfolioSnapshot({ refreshLiveQuotes: false });
    const documents = listFundDocuments();
    const xray = computePortfolioRiskXRay(portfolio, documents);

    const fp = buildXRayFingerprint(
      modelTier,
      portfolio.positions,
      documents.map((d) => d.fileHash)
    );
    const cacheKey = `risk_xray_memo:${fp}`;

    if (!body.forceRefresh) {
      const cached = getCache<CachedXRayMemo>(cacheKey);
      if (cached) {
        return NextResponse.json({
          xray,
          ...cached,
          cached: true,
        });
      }
    }

    const result = await generateRiskXRayMemo({ xray, modelTier });
    const payload: CachedXRayMemo = {
      ...result,
      generatedAt: new Date().toISOString(),
    };
    if (result.configured) {
      setCache<CachedXRayMemo>(cacheKey, payload, XRAY_CACHE_TTL_MS);
    }

    return NextResponse.json({
      xray,
      ...payload,
      cached: false,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to generate risk X-Ray memo" },
      { status: 500 }
    );
  }
}
