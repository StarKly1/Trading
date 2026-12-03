import crypto from "node:crypto";
import { getDb, getMeta } from "./db";
import { computeDcaPlan } from "./dca-math";
import { getSavedMonthlyContributionEur, getSavedTargetAllocations } from "./dca-planner";
import { getEffectiveTaxSource, getOpenFifoLotsSnapshot } from "./portugal-tax";
import { getTelemetrySettings, parseInternalTransferDateSet } from "./savings-guardrails";
import type {
  BriefCadence,
  PortfolioBriefMetrics,
  PortfolioBriefRecord,
  PortfolioSnapshot,
} from "./types";
import { findUpcomingHoldingMilestones } from "./what-if-sell-math";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function buildPeriodLabel(cadence: BriefCadence, now: Date): string {
  const iso = now.toISOString().slice(0, 10);
  if (cadence === "monthly") {
    return now.toLocaleDateString("en-IE", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  return `${start.toISOString().slice(0, 10)} to ${iso}`;
}

export function listPortfolioBriefs(limit = 20): PortfolioBriefRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, cadence, period_label, total_value_eur, invested_eur, free_cash_eur,
              unrealized_pnl_eur, drift_pct, metrics_json, brief_md, model_used, configured, created_at
       FROM portfolio_briefs
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    let metrics: PortfolioBriefMetrics;
    try {
      metrics = JSON.parse(String(r.metrics_json)) as PortfolioBriefMetrics;
    } catch {
      metrics = {
        cadence: r.cadence === "monthly" ? "monthly" : "weekly",
        periodLabel: String(r.period_label),
        totalValueEur: Number(r.total_value_eur),
        investedEur: Number(r.invested_eur),
        freeCashEur: Number(r.free_cash_eur),
        cashDragPct: 0,
        unrealizedPnlEur: Number(r.unrealized_pnl_eur),
        unrealizedPnlPct: 0,
        weightedTerPct: 0,
        previousBriefValueEur: null,
        deltaSinceLastBriefEur: null,
        deltaSinceLastBriefPct: null,
        dcaDriftPct: r.drift_pct !== null ? Number(r.drift_pct) : null,
        topUnderweightSymbol: null,
        topUnderweightGapPct: null,
        recentOrdersCount: 0,
        recentBuyTotalEur: 0,
        recentSellTotalEur: 0,
        recentDividendsEur: 0,
        recentInterestEur: 0,
        upcomingMilestones: [],
        cashflowSavingsRatePct: null,
        emergencyRunwayMonths: null,
      };
    }

    return {
      id: String(r.id),
      cadence: r.cadence === "monthly" ? "monthly" : "weekly",
      periodLabel: String(r.period_label),
      totalValueEur: Number(r.total_value_eur),
      investedEur: Number(r.invested_eur),
      freeCashEur: Number(r.free_cash_eur),
      unrealizedPnlEur: Number(r.unrealized_pnl_eur),
      driftPct: r.drift_pct !== null && r.drift_pct !== undefined ? Number(r.drift_pct) : null,
      metrics,
      briefMd: String(r.brief_md),
      modelUsed: String(r.model_used),
      configured: Boolean(Number(r.configured)),
      createdAt: String(r.created_at),
    };
  });
}

export function buildPortfolioBriefMetrics(
  portfolio: PortfolioSnapshot,
  cadence: BriefCadence = "weekly",
  now: Date = new Date()
): PortfolioBriefMetrics {
  const db = getDb();
  const windowDays = cadence === "monthly" ? 30 : 7;
  const cutoffIso = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000).toISOString();

  // 1. Previous brief delta
  const prevRow = db
    .prepare(
      `SELECT total_value_eur FROM portfolio_briefs ORDER BY created_at DESC LIMIT 1`
    )
    .get() as { total_value_eur: number } | undefined;

  const previousBriefValueEur = prevRow ? round2(Number(prevRow.total_value_eur)) : null;
  const deltaSinceLastBriefEur =
    previousBriefValueEur !== null
      ? round2(portfolio.kpis.totalValueEur - previousBriefValueEur)
      : null;
  const deltaSinceLastBriefPct =
    previousBriefValueEur !== null && previousBriefValueEur > 0
      ? round2(((portfolio.kpis.totalValueEur - previousBriefValueEur) / previousBriefValueEur) * 100)
      : null;

  // 2. DCA Drift vs saved target allocations
  const savedTargets = getSavedTargetAllocations();
  let dcaDriftPct: number | null = null;
  let topUnderweightSymbol: string | null = null;
  let topUnderweightGapPct: number | null = null;

  if (savedTargets.length > 0 && portfolio.positions.length > 0) {
    const plan = computeDcaPlan({
      positions: portfolio.positions,
      targets: savedTargets.map((t) => ({
        symbol: t.symbol,
        isin: t.isin,
        name: t.name,
        targetWeightPct: t.targetWeightPct,
      })),
      monthlyContributionEur: getSavedMonthlyContributionEur(),
      freeCashEur: portfolio.kpis.freeCashEur,
      includeFreeCash: false,
    });
    dcaDriftPct = plan.totalDriftBeforePct;
    const mostUnderweight = [...plan.rows]
      .filter((r) => r.driftBeforePct < -0.1)
      .sort((a, b) => a.driftBeforePct - b.driftBeforePct)[0];
    if (mostUnderweight) {
      topUnderweightSymbol = mostUnderweight.symbol;
      topUnderweightGapPct = round1(Math.abs(mostUnderweight.driftBeforePct));
    }
  }

  // 3. Recent orders / dividends / cash interest in period window
  const { source } = getEffectiveTaxSource(db);
  const recentOrderRows = db
    .prepare(
      `SELECT action, total_eur FROM orders WHERE source = ? AND executed_at >= ?`
    )
    .all(source, cutoffIso) as Array<{ action: string; total_eur: number }>;

  let recentBuyTotalEur = 0;
  let recentSellTotalEur = 0;
  for (const r of recentOrderRows) {
    if (r.action === "SELL") recentSellTotalEur += Number(r.total_eur);
    else recentBuyTotalEur += Number(r.total_eur);
  }

  const divRow = db
    .prepare(
      `SELECT COALESCE(SUM(net_eur), 0) as total FROM dividends WHERE source = ? AND paid_at >= ?`
    )
    .get(source, cutoffIso) as { total: number };

  const intRow = db
    .prepare(
      `SELECT COALESCE(SUM(net_eur), 0) as total FROM cash_interest WHERE source = ? AND paid_at >= ?`
    )
    .get(source, cutoffIso) as { total: number };

  // 4. Upcoming 90-day Portugal IRS holding-period cliffs
  const openFifo = getOpenFifoLotsSnapshot({ source });
  const upcomingMilestones = findUpcomingHoldingMilestones(
    openFifo.holdings,
    now.toISOString().slice(0, 10),
    90
  ).slice(0, 6);

  // 5. Optional Cashflow telemetry if user has recorded transactions
  let cashflowSavingsRatePct: number | null = null;
  let emergencyRunwayMonths: number | null = null;
  try {
    const cf90 = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const cfRows = db
      .prepare(
        `SELECT amount_eur, category, is_essential FROM cashflow_transactions WHERE booked_date >= ?`
      )
      .all(cf90) as Array<{ amount_eur: number; category: string; is_essential: number }>;

    if (cfRows.length > 0) {
      let income = 0;
      let expense = 0;
      let essential = 0;
      for (const r of cfRows) {
        if (r.category === "Transfers") continue;
        if (r.amount_eur > 0) income += r.amount_eur;
        else if (r.category !== "Investing") {
          expense += Math.abs(r.amount_eur);
          if (r.is_essential) essential += Math.abs(r.amount_eur);
        }
      }
      if (income > 0) {
        cashflowSavingsRatePct = round1(((income - expense) / income) * 100);
      }
      const efRaw = Number(getMeta("cashflow_emergency_fund_eur") || "0");
      const monthlyEssential = essential / 3;
      if (efRaw > 0 && monthlyEssential > 0) {
        emergencyRunwayMonths = round1(efRaw / monthlyEssential);
      }
    } else {
      // Fallback: derive salary savings rate directly from Trading 212 cash events if imported
      const telSettings = getTelemetrySettings();
      const internalDates = parseInternalTransferDateSet(telSettings.internalTransferDates);
      const totalSal = telSettings.monthlyNetBaseEur + telSettings.monthlyMealAllowanceEur;
      const t212Rows = db
        .prepare(
          `SELECT substr(occurred_at, 1, 7) as ym, occurred_at, event_type, amount_eur, merchant
           FROM t212_cash_events
           WHERE source = 'csv'
           ORDER BY occurred_at ASC`
        )
        .all() as Array<{
        ym: string;
        occurred_at: string;
        event_type: string;
        amount_eur: number;
        merchant: string | null;
      }>;
      if (t212Rows.length > 0 && totalSal > 0) {
        const byMonth = new Map<string, number>();
        for (const r of t212Rows) {
          if (r.event_type === "PROMO") continue;
          const day = r.occurred_at.slice(0, 10);
          if (r.event_type === "DEPOSIT" && day <= telSettings.seedCutoffDate) continue;
          const merchantLower = (r.merchant || "").toLowerCase();
          const isInternal =
            (r.event_type === "CARD_DEBIT" &&
              ["revolut", "n26", "moey", "wise", "savings"].some((m) =>
                merchantLower.includes(m)
              )) ||
            (r.event_type === "WITHDRAWAL" && internalDates.has(day));
          if (isInternal) continue;
          byMonth.set(r.ym, (byMonth.get(r.ym) ?? 0) + Number(r.amount_eur));
        }
        const vals = Array.from(byMonth.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([, v]) => v);
        const steady = vals.length >= 4 ? vals.slice(-3) : vals;
        if (steady.length > 0) {
          const avgSaved = steady.reduce((s, v) => s + v, 0) / steady.length;
          cashflowSavingsRatePct = round1((avgSaved / totalSal) * 100);
        }
      }
    }
  } catch {
    // ignore if table empty
  }

  const cashDragPct =
    portfolio.kpis.totalValueEur > 0
      ? round1((portfolio.kpis.freeCashEur / portfolio.kpis.totalValueEur) * 100)
      : 0;

  return {
    cadence,
    periodLabel: buildPeriodLabel(cadence, now),
    totalValueEur: round2(portfolio.kpis.totalValueEur),
    investedEur: round2(portfolio.kpis.investedEur),
    freeCashEur: round2(portfolio.kpis.freeCashEur),
    cashDragPct,
    unrealizedPnlEur: round2(portfolio.kpis.unrealizedPnlEur),
    unrealizedPnlPct: round2(portfolio.kpis.unrealizedPnlPct),
    weightedTerPct: portfolio.kpis.weightedTerPct,
    previousBriefValueEur,
    deltaSinceLastBriefEur,
    deltaSinceLastBriefPct,
    dcaDriftPct,
    topUnderweightSymbol,
    topUnderweightGapPct,
    recentOrdersCount: recentOrderRows.length,
    recentBuyTotalEur: round2(recentBuyTotalEur),
    recentSellTotalEur: round2(recentSellTotalEur),
    recentDividendsEur: round2(Number(divRow?.total ?? 0)),
    recentInterestEur: round2(Number(intRow?.total ?? 0)),
    upcomingMilestones,
    cashflowSavingsRatePct,
    emergencyRunwayMonths,
  };
}

export function savePortfolioBrief(input: {
  metrics: PortfolioBriefMetrics;
  briefMd: string;
  modelUsed: string;
  configured: boolean;
}): PortfolioBriefRecord {
  const db = getDb();
  const id = `brief_${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO portfolio_briefs
      (id, cadence, period_label, total_value_eur, invested_eur, free_cash_eur,
       unrealized_pnl_eur, drift_pct, metrics_json, brief_md, model_used, configured, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.metrics.cadence,
    input.metrics.periodLabel,
    input.metrics.totalValueEur,
    input.metrics.investedEur,
    input.metrics.freeCashEur,
    input.metrics.unrealizedPnlEur,
    input.metrics.dcaDriftPct,
    JSON.stringify(input.metrics),
    input.briefMd,
    input.modelUsed,
    input.configured ? 1 : 0,
    createdAt
  );

  return {
    id,
    cadence: input.metrics.cadence,
    periodLabel: input.metrics.periodLabel,
    totalValueEur: input.metrics.totalValueEur,
    investedEur: input.metrics.investedEur,
    freeCashEur: input.metrics.freeCashEur,
    unrealizedPnlEur: input.metrics.unrealizedPnlEur,
    driftPct: input.metrics.dcaDriftPct,
    metrics: input.metrics,
    briefMd: input.briefMd,
    modelUsed: input.modelUsed,
    configured: input.configured,
    createdAt,
  };
}

export function deletePortfolioBrief(id: string): boolean {
  const db = getDb();
  const res = db.prepare("DELETE FROM portfolio_briefs WHERE id = ?").run(id);
  return Number(res.changes ?? 0) > 0;
}
