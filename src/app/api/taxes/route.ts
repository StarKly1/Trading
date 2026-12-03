import { NextResponse } from "next/server";
import { computePortugalTaxReport } from "@/lib/portugal-tax";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const yearParam = searchParams.get("year");
    const year = yearParam ? Number(yearParam) : undefined;
    const inflationParam = searchParams.get("inflation");
    const applyInflationCoeff = inflationParam === "0" || inflationParam === "false" ? false : true;
    const etfCodeParam = (searchParams.get("etfCode") || "G20").toUpperCase();
    const etfIncomeCode: "G01" | "G20" = etfCodeParam === "G01" ? "G01" : "G20";

    const report = computePortugalTaxReport({
      year,
      applyInflationCoeff,
      etfIncomeCode,
    });
    return NextResponse.json(report);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to compute Portugal IRS report" },
      { status: 500 }
    );
  }
}
