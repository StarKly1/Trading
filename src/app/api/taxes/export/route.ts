import { NextResponse } from "next/server";
import { buildPortugalAnexoJCsv, computePortugalTaxReport } from "@/lib/portugal-tax";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const yearParam = searchParams.get("year");
    const year = yearParam ? Number(yearParam) : undefined;
    const rawSection = searchParams.get("section") || "all";
    const section: "all" | "quadro92a" | "quadro8" =
      rawSection === "quadro92a" || rawSection === "quadro8" ? rawSection : "all";
    const inflationParam = searchParams.get("inflation");
    const applyInflationCoeff = inflationParam === "0" || inflationParam === "false" ? false : true;
    const etfCodeParam = (searchParams.get("etfCode") || "G20").toUpperCase();
    const etfIncomeCode: "G01" | "G20" = etfCodeParam === "G01" ? "G01" : "G20";

    const report = computePortugalTaxReport({
      year,
      applyInflationCoeff,
      etfIncomeCode,
    });
    const csv = buildPortugalAnexoJCsv(report, section);
    const filename = `portugal-irs-anexo-j-${report.taxYear}-${section}-${etfIncomeCode}.csv`;

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to export Anexo J CSV" },
      { status: 500 }
    );
  }
}
