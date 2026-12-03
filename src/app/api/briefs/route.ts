import { NextResponse } from "next/server";
import { generatePortfolioBrief, isGeminiConfigured, type ModelTier } from "@/lib/gemini";
import { getPortfolioSnapshot } from "@/lib/portfolio";
import {
  buildPortfolioBriefMetrics,
  listPortfolioBriefs,
  savePortfolioBrief,
} from "@/lib/portfolio-brief";
import type { BriefCadence } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const cadence: BriefCadence =
      url.searchParams.get("cadence") === "monthly" ? "monthly" : "weekly";

    const portfolio = await getPortfolioSnapshot({ refreshLiveQuotes: false });
    const previewMetrics = buildPortfolioBriefMetrics(portfolio, cadence);
    const briefs = listPortfolioBriefs(15);

    return NextResponse.json({
      previewMetrics,
      briefs,
      geminiConfigured: isGeminiConfigured(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to load portfolio briefs" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      cadence?: BriefCadence;
      modelTier?: ModelTier;
    };
    const cadence: BriefCadence = body.cadence === "monthly" ? "monthly" : "weekly";
    const modelTier: ModelTier = body.modelTier === "deep" ? "deep" : "fast";

    const portfolio = await getPortfolioSnapshot({ refreshLiveQuotes: false });
    const metrics = buildPortfolioBriefMetrics(portfolio, cadence);
    const generated = await generatePortfolioBrief({
      metrics,
      portfolio,
      modelTier,
    });

    const saved = savePortfolioBrief({
      metrics,
      briefMd: generated.briefMd,
      modelUsed: generated.modelUsed,
      configured: generated.configured,
    });

    return NextResponse.json({
      brief: saved,
      modelLabel: generated.modelLabel,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to generate portfolio brief" },
      { status: 500 }
    );
  }
}
