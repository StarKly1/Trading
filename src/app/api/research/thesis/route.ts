import { NextResponse } from "next/server";
import { AI_DISCLAIMER, generateFundamentalThesis, type ModelTier } from "@/lib/gemini";
import type { FundamentalsData } from "@/lib/types";
import { getFundamentals } from "@/lib/yahoo";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      symbol?: string;
      fundamentals?: FundamentalsData;
      modelTier?: ModelTier;
    };

    const modelTier: ModelTier = body.modelTier === "deep" ? "deep" : "fast";
    const fundamentals =
      body.fundamentals ?? (await getFundamentals(body.symbol || "VWCE.DE"));

    const result = await generateFundamentalThesis({ fundamentals, modelTier });
    return NextResponse.json({
      ...result,
      disclaimer: AI_DISCLAIMER,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to generate fundamental thesis" },
      { status: 500 }
    );
  }
}
