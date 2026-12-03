import { NextResponse } from "next/server";
import {
  computeDcaPlan,
  getSavedMonthlyContributionEur,
  getSavedTargetAllocations,
  saveTargetAllocations,
  type DcaTargetInput,
} from "@/lib/dca-planner";
import { listFundDocuments } from "@/lib/fund-documents";
import { getPortfolioSnapshot } from "@/lib/portfolio";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const amountParam = searchParams.get("amount");
    const includeCashParam = searchParams.get("includeFreeCash");

    const portfolio = await getPortfolioSnapshot({ refreshLiveQuotes: true });
    const savedTargets = getSavedTargetAllocations();
    const savedMonthly = getSavedMonthlyContributionEur();

    const monthlyContributionEur =
      amountParam !== null && Number.isFinite(Number(amountParam))
        ? Math.max(0, Number(amountParam))
        : savedMonthly;
    const includeFreeCash = includeCashParam === "1" || includeCashParam === "true";

    const plan = computeDcaPlan({
      positions: portfolio.positions,
      targets: savedTargets.length > 0 ? savedTargets : undefined,
      monthlyContributionEur,
      freeCashEur: portfolio.kpis.freeCashEur,
      includeFreeCash,
    });

    return NextResponse.json({
      plan,
      savedTargets,
      hasSavedTargets: savedTargets.length > 0,
      savedMonthlyContributionEur: savedMonthly,
      geminiConfigured: portfolio.geminiConfigured,
      dataSource: portfolio.dataSource,
      documentsCount: listFundDocuments().length,
      watchlist: portfolio.watchlist,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to compute DCA plan" },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const body = (await request.json()) as {
      targets?: DcaTargetInput[];
      monthlyContributionEur?: number;
      includeFreeCash?: boolean;
    };

    if (!Array.isArray(body.targets)) {
      return NextResponse.json(
        { error: "Expected an array of target allocations." },
        { status: 400 }
      );
    }

    const savedTargets = saveTargetAllocations(
      body.targets.map((t) => ({
        symbol: String(t.symbol || ""),
        isin: t.isin ?? null,
        name: String(t.name || t.symbol || ""),
        targetWeightPct: Number(t.targetWeightPct) || 0,
      })),
      body.monthlyContributionEur
    );

    const portfolio = await getPortfolioSnapshot({ refreshLiveQuotes: false });
    const monthlyContributionEur =
      body.monthlyContributionEur !== undefined && Number.isFinite(body.monthlyContributionEur)
        ? Math.max(0, body.monthlyContributionEur)
        : getSavedMonthlyContributionEur();

    const plan = computeDcaPlan({
      positions: portfolio.positions,
      targets: savedTargets.length > 0 ? savedTargets : undefined,
      monthlyContributionEur,
      freeCashEur: portfolio.kpis.freeCashEur,
      includeFreeCash: Boolean(body.includeFreeCash),
    });

    return NextResponse.json({
      plan,
      savedTargets,
      hasSavedTargets: savedTargets.length > 0,
      savedMonthlyContributionEur: getSavedMonthlyContributionEur(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to save target allocations" },
      { status: 500 }
    );
  }
}
