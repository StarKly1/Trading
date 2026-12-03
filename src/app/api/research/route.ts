import { NextResponse } from "next/server";
import { getFundamentals, searchSymbols } from "@/lib/yahoo";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("mode");
    const q = (searchParams.get("q") || "VWCE.DE").trim();

    if (mode === "search") {
      const results = await searchSymbols(q);
      return NextResponse.json({ results });
    }

    const fundamentals = await getFundamentals(q);
    return NextResponse.json(fundamentals);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to fetch fundamentals" },
      { status: 500 }
    );
  }
}
