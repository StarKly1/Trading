import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCache, setCache } from "@/lib/db";
import {
  AI_DISCLAIMER,
  runPortugalFilingAssistant,
  type ChatTurn,
  type ModelTier,
} from "@/lib/gemini";
import { computePortugalTaxReport } from "@/lib/portugal-tax";
import { buildPortugalFilingBlueprint } from "@/lib/pt-filing-guide";
import { simulatePortugalIrs } from "@/lib/pt-irs-simulator";

export const dynamic = "force-dynamic";

const WALKTHROUGH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedAssistantReply {
  reply: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}

const DEFAULT_WALKTHROUGH_PROMPT =
  "Walk me step-by-step through filing my Portugal IRS Modelo 3 for this exact tax year on Portal das Finanças. Tell me exactly which annexes to add, which Quadro 8 and Quadro 9.2A checkboxes/codes to use, whether I should tick Englobamento on Cat. G and/or Cat. E, and flag any legal gotchas in my numbers.";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      year?: number;
      applyInflation?: boolean;
      etfCode?: "G01" | "G20";
      otherAnnualIncomeEur?: number;
      englobarCatG?: boolean;
      englobarCatE?: boolean;
      modelTier?: ModelTier;
      messages?: ChatTurn[];
      force?: boolean;
    };

    const modelTier: ModelTier = body.modelTier === "deep" ? "deep" : "fast";
    const applyInflationCoeff = body.applyInflation !== false;
    const etfIncomeCode: "G01" | "G20" = body.etfCode === "G01" ? "G01" : "G20";

    const report = computePortugalTaxReport({
      year: body.year,
      applyInflationCoeff,
      etfIncomeCode,
    });

    const otherAnnualIncomeEur = Math.max(0, Number(body.otherAnnualIncomeEur ?? 45000) || 0);
    const simulation = simulatePortugalIrs(report, otherAnnualIncomeEur, {
      englobarCatG: Boolean(body.englobarCatG),
      englobarCatE: Boolean(body.englobarCatE),
    });

    const blueprint = buildPortugalFilingBlueprint(report, simulation);

    const isDefaultWalkthrough =
      !Array.isArray(body.messages) || body.messages.length === 0;
    const messages: ChatTurn[] = isDefaultWalkthrough
      ? [{ role: "user", content: DEFAULT_WALKTHROUGH_PROMPT }]
      : body.messages!;

    // Cache only the initial one-click walkthrough (chat follow-ups always run live)
    let cacheKey: string | null = null;
    if (isDefaultWalkthrough) {
      const fingerprint = crypto
        .createHash("sha256")
        .update(
          JSON.stringify({
            tier: modelTier,
            year: report.taxYear,
            etfIncomeCode,
            applyInflationCoeff,
            otherAnnualIncomeEur,
            summary: report.summary,
            recTax: simulation.bestStrategy.totalNetTaxEur,
            recG: simulation.bestStrategy.englobarCatG,
            recE: simulation.bestStrategy.englobarCatE,
          })
        )
        .digest("hex")
        .slice(0, 24);
      cacheKey = `pt_filing_walkthrough:${fingerprint}`;

      if (!body.force) {
        const cached = getCache<CachedAssistantReply>(cacheKey);
        if (cached) {
          return NextResponse.json({
            ...cached,
            cached: true,
            blueprint,
            disclaimer: AI_DISCLAIMER,
          });
        }
      }
    }

    const result = await runPortugalFilingAssistant({
      report,
      simulation,
      blueprint,
      messages,
      modelTier,
    });

    if (cacheKey && result.configured && !result.reply.includes("Gemini API Error")) {
      setCache(cacheKey, result, WALKTHROUGH_CACHE_TTL_MS);
    }

    return NextResponse.json({
      ...result,
      cached: false,
      blueprint,
      disclaimer: AI_DISCLAIMER,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to run Portugal IRS Filing Assistant" },
      { status: 500 }
    );
  }
}
