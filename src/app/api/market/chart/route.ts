import { NextResponse } from "next/server";
import type { ChartRange } from "@/lib/types";
import { getChartHistory } from "@/lib/yahoo";

export const dynamic = "force-dynamic";

const VALID_RANGES: ChartRange[] = ["1D", "1M", "6M", "1Y", "5Y"];

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const symbol = (searchParams.get("symbol") || "VWCE.DE").trim().toUpperCase();
    const rawRange = (searchParams.get("range") || "6M").trim().toUpperCase() as ChartRange;
    const range: ChartRange = VALID_RANGES.includes(rawRange) ? rawRange : "6M";

    const series = await getChartHistory(symbol, range);
    return NextResponse.json(series);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to load market chart" },
      { status: 500 }
    );
  }
}
