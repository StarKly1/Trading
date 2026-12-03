import { NextResponse } from "next/server";
import { AI_DISCLAIMER, runPortfolioAnalystChat, type ChatTurn, type ModelTier } from "@/lib/gemini";
import { getPortfolioSnapshot } from "@/lib/portfolio";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      messages?: ChatTurn[];
      modelTier?: ModelTier;
    };

    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (messages.length === 0) {
      return NextResponse.json(
        { error: "At least one user message is required." },
        { status: 400 }
      );
    }

    const modelTier: ModelTier = body.modelTier === "deep" ? "deep" : "fast";
    const portfolio = await getPortfolioSnapshot({ refreshLiveQuotes: true });

    const result = await runPortfolioAnalystChat({
      messages,
      modelTier,
      portfolio,
    });

    return NextResponse.json({
      ...result,
      disclaimer: AI_DISCLAIMER,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "AI Portfolio Analyst error" },
      { status: 500 }
    );
  }
}
