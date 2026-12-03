import { NextResponse } from "next/server";
import { getPortfolioSnapshot } from "@/lib/portfolio";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const refreshLiveQuotes = searchParams.get("live") !== "0";
    const snapshot = await getPortfolioSnapshot({ refreshLiveQuotes });
    return NextResponse.json(snapshot);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to load portfolio snapshot" },
      { status: 500 }
    );
  }
}
