import { getDataSourceMode, getDb, getMeta, setMeta } from "./db";
import { getPortfolioSnapshot } from "./portfolio";
import { getEffectiveTaxSource } from "./portugal-tax";
import type {
  MonthlyT212SavingsRow,
  PortfolioSnapshot,
  SavingsGuardrailTelemetry,
  T212CashEventType,
  TelemetrySettings,
} from "./types";

const INTERNAL_SAVINGS_MERCHANTS = ["revolut", "n26", "moey", "wise", "savings"];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function parseInternalTransferDateSet(raw: string): Set<string> {
  const out = new Set<string>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      out.add(trimmed);
    }
  }
  return out;
}

export function getTelemetrySettings(): TelemetrySettings {
  const netBase = Number(getMeta("telemetry_monthly_net_base_eur") ?? "2200");
  const meal = Number(getMeta("telemetry_monthly_meal_eur") ?? "200");
  const seedCutoff = getMeta("telemetry_seed_cutoff_date") ?? "2026-01-15";
  const zeroStart = getMeta("telemetry_zero_sell_start_date") ?? "2026-01-01";
  const zeroTarget = getMeta("telemetry_zero_sell_target_date") ?? "2026-07-01";
  const internalDates = getMeta("telemetry_internal_transfer_dates") ?? "";
  const extBal = Number(getMeta("telemetry_external_buffer_eur") ?? "1000");
  const extCap = Number(getMeta("telemetry_external_buffer_cap_eur") ?? "1000");
  const xeonCap = Number(getMeta("telemetry_xeon_cap_eur") ?? "2500");
  const houseGoal = Number(getMeta("telemetry_house_goal_target_eur") ?? "50000");

  return {
    monthlyNetBaseEur: Number.isFinite(netBase) && netBase > 0 ? round2(netBase) : 2200,
    monthlyMealAllowanceEur: Number.isFinite(meal) && meal >= 0 ? round2(meal) : 200,
    seedCutoffDate: /^\d{4}-\d{2}-\d{2}$/.test(seedCutoff) ? seedCutoff : "2026-01-15",
    zeroSellStartDate: /^\d{4}-\d{2}-\d{2}$/.test(zeroStart) ? zeroStart : "2026-01-01",
    zeroSellTargetDate: /^\d{4}-\d{2}-\d{2}$/.test(zeroTarget) ? zeroTarget : "2026-07-01",
    internalTransferDates: internalDates,
    externalBufferEur: Number.isFinite(extBal) && extBal >= 0 ? round2(extBal) : 1000,
    externalBufferCapEur: Number.isFinite(extCap) && extCap > 0 ? round2(extCap) : 1000,
    xeonCapEur: Number.isFinite(xeonCap) && xeonCap > 0 ? round2(xeonCap) : 2500,
    houseGoalTargetEur: Number.isFinite(houseGoal) && houseGoal > 0 ? round2(houseGoal) : 50000,
  };
}

export function saveTelemetrySettings(patch: Partial<TelemetrySettings>): TelemetrySettings {
  if (
    typeof patch.monthlyNetBaseEur === "number" &&
    Number.isFinite(patch.monthlyNetBaseEur) &&
    patch.monthlyNetBaseEur > 0
  ) {
    setMeta("telemetry_monthly_net_base_eur", String(round2(patch.monthlyNetBaseEur)));
  }
  if (
    typeof patch.monthlyMealAllowanceEur === "number" &&
    Number.isFinite(patch.monthlyMealAllowanceEur) &&
    patch.monthlyMealAllowanceEur >= 0
  ) {
    setMeta("telemetry_monthly_meal_eur", String(round2(patch.monthlyMealAllowanceEur)));
  }
  if (typeof patch.seedCutoffDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(patch.seedCutoffDate)) {
    setMeta("telemetry_seed_cutoff_date", patch.seedCutoffDate);
  }
  if (
    typeof patch.zeroSellStartDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(patch.zeroSellStartDate)
  ) {
    setMeta("telemetry_zero_sell_start_date", patch.zeroSellStartDate);
  }
  if (
    typeof patch.zeroSellTargetDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(patch.zeroSellTargetDate)
  ) {
    setMeta("telemetry_zero_sell_target_date", patch.zeroSellTargetDate);
  }
  if (typeof patch.internalTransferDates === "string") {
    const normalized = Array.from(parseInternalTransferDateSet(patch.internalTransferDates)).join(
      ", "
    );
    setMeta("telemetry_internal_transfer_dates", normalized);
  }
  if (
    typeof patch.externalBufferEur === "number" &&
    Number.isFinite(patch.externalBufferEur) &&
    patch.externalBufferEur >= 0
  ) {
    setMeta("telemetry_external_buffer_eur", String(round2(patch.externalBufferEur)));
  }
  if (
    typeof patch.externalBufferCapEur === "number" &&
    Number.isFinite(patch.externalBufferCapEur) &&
    patch.externalBufferCapEur > 0
  ) {
    setMeta("telemetry_external_buffer_cap_eur", String(round2(patch.externalBufferCapEur)));
  }
  if (
    typeof patch.xeonCapEur === "number" &&
    Number.isFinite(patch.xeonCapEur) &&
    patch.xeonCapEur > 0
  ) {
    setMeta("telemetry_xeon_cap_eur", String(round2(patch.xeonCapEur)));
  }
  if (
    typeof patch.houseGoalTargetEur === "number" &&
    Number.isFinite(patch.houseGoalTargetEur) &&
    patch.houseGoalTargetEur > 0
  ) {
    setMeta("telemetry_house_goal_target_eur", String(round2(patch.houseGoalTargetEur)));
  }
  return getTelemetrySettings();
}

export async function buildSavingsGuardrailTelemetry(options?: {
  portfolio?: PortfolioSnapshot;
  now?: Date;
}): Promise<SavingsGuardrailTelemetry> {
  const db = getDb();
  const now = options?.now ?? new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const currentYearStr = todayStr.slice(0, 4);
  const settings = getTelemetrySettings();
  const internalWithdrawalDates = parseInternalTransferDateSet(settings.internalTransferDates);
  const dataSource = getDataSourceMode();
  const portfolio =
    options?.portfolio ?? (await getPortfolioSnapshot({ refreshLiveQuotes: false }));

  // Prefer 'csv' cash events when available (contains card debits, cashback, promos), else active source
  const csvCashCount = (
    db.prepare("SELECT COUNT(*) as c FROM t212_cash_events WHERE source = 'csv'").get() as {
      c: number;
    }
  ).c;
  const cashSource = csvCashCount > 0 ? "csv" : dataSource;

  const cashRows = db
    .prepare(
      `SELECT occurred_at, event_type, amount_eur, merchant, notes
       FROM t212_cash_events
       WHERE source = ?
       ORDER BY occurred_at ASC`
    )
    .all(cashSource) as Array<{
    occurred_at: string;
    event_type: T212CashEventType;
    amount_eur: number;
    merchant: string | null;
    notes: string | null;
  }>;

  const { source: orderSource } = getEffectiveTaxSource(db);
  const orderRows = db
    .prepare(
      `SELECT action, executed_at, fee_eur
       FROM orders
       WHERE source = ?
       ORDER BY executed_at ASC`
    )
    .all(orderSource) as Array<{ action: string; executed_at: string; fee_eur: number }>;

  let prePaycheckSeedEur = 0;
  let promoSharesEur = 0;

  interface MonthBucket {
    grossDeposits: number;
    withdrawals: number;
    cardSpend: number;
    internalTransfersOut: number;
    cashback: number;
    fxFees: number;
    sellsCount: number;
  }

  const monthMap = new Map<string, MonthBucket>();
  const ensureMonth = (ym: string): MonthBucket => {
    let b = monthMap.get(ym);
    if (!b) {
      b = {
        grossDeposits: 0,
        withdrawals: 0,
        cardSpend: 0,
        internalTransfersOut: 0,
        cashback: 0,
        fxFees: 0,
        sellsCount: 0,
      };
      monthMap.set(ym, b);
    }
    return b;
  };

  for (const r of cashRows) {
    const dayStr = r.occurred_at.slice(0, 10);
    const ym = r.occurred_at.slice(0, 7);
    const amt = Number(r.amount_eur);
    const merchantLower = (r.merchant || "").toLowerCase();

    if (r.event_type === "PROMO") {
      promoSharesEur += Math.abs(amt);
      continue;
    }

    if (r.event_type === "DEPOSIT") {
      if (dayStr <= settings.seedCutoffDate) {
        prePaycheckSeedEur += Math.abs(amt);
      } else {
        ensureMonth(ym).grossDeposits += Math.abs(amt);
      }
      continue;
    }

    const bucket = ensureMonth(ym);
    if (r.event_type === "WITHDRAWAL") {
      if (internalWithdrawalDates.has(dayStr)) {
        bucket.internalTransfersOut += -Math.abs(amt);
      } else {
        bucket.withdrawals += -Math.abs(amt);
      }
    } else if (r.event_type === "CARD_DEBIT") {
      if (INTERNAL_SAVINGS_MERCHANTS.some((m) => merchantLower.includes(m))) {
        bucket.internalTransfersOut += -Math.abs(amt);
      } else {
        bucket.cardSpend += -Math.abs(amt);
      }
    } else if (r.event_type === "CARD_CREDIT") {
      bucket.cardSpend += Math.abs(amt);
    } else if (r.event_type === "CASHBACK") {
      bucket.cashback += Math.abs(amt);
    }
  }

  let sellsSinceStart = 0;
  let fxFeesSinceStartEur = 0;

  for (const ord of orderRows) {
    const dayStr = ord.executed_at.slice(0, 10);
    const ym = ord.executed_at.slice(0, 7);
    const fee = Math.abs(Number(ord.fee_eur || 0));
    if (monthMap.has(ym)) {
      const b = ensureMonth(ym);
      b.fxFees += fee;
      if (ord.action === "SELL") b.sellsCount += 1;
    }
    if (dayStr > settings.zeroSellStartDate) {
      fxFeesSinceStartEur += fee;
      if (ord.action === "SELL") {
        sellsSinceStart += 1;
      }
    }
  }

  const salaryTotalNetEur = round2(settings.monthlyNetBaseEur + settings.monthlyMealAllowanceEur);
  const monthlyBreakdown: MonthlyT212SavingsRow[] = [];

  for (const ym of Array.from(monthMap.keys()).sort()) {
    const b = monthMap.get(ym)!;
    if (
      b.grossDeposits === 0 &&
      b.withdrawals === 0 &&
      b.cardSpend === 0 &&
      b.internalTransfersOut === 0
    ) {
      continue;
    }
    const clawbackOutflowsEur =
      b.withdrawals + b.cardSpend + b.internalTransfersOut + b.cashback;
    const netKeptInT212Eur = b.grossDeposits + clawbackOutflowsEur;
    const internalTransfersEur = Math.abs(b.internalTransfersOut);
    const trueTotalSavedEur = netKeptInT212Eur + internalTransfersEur;
    const clawbackLeakPct =
      b.grossDeposits > 0 ? (Math.abs(clawbackOutflowsEur) / b.grossDeposits) * 100 : 0;

    monthlyBreakdown.push({
      month: ym,
      salaryTotalNetEur,
      grossDepositedEur: round2(b.grossDeposits),
      clawbackOutflowsEur: round2(clawbackOutflowsEur),
      internalTransfersEur: round2(internalTransfersEur),
      netKeptInT212Eur: round2(netKeptInT212Eur),
      trueTotalSavedEur: round2(trueTotalSavedEur),
      t212SavingsRatePct:
        salaryTotalNetEur > 0 ? round1((netKeptInT212Eur / salaryTotalNetEur) * 100) : 0,
      trueSavingsRatePct:
        salaryTotalNetEur > 0 ? round1((trueTotalSavedEur / salaryTotalNetEur) * 100) : 0,
      baseSalarySavingsRatePct:
        settings.monthlyNetBaseEur > 0
          ? round1((netKeptInT212Eur / settings.monthlyNetBaseEur) * 100)
          : 0,
      clawbackLeakPctOfDeposits: round1(clawbackLeakPct),
      fxFeesEur: round2(b.fxFees),
      sellsCount: b.sellsCount,
    });
  }

  // Steady-state = trailing 3 full paycheck cycles (excludes partial first month when >= 4 months)
  const steadySlice =
    monthlyBreakdown.length >= 4 ? monthlyBreakdown.slice(-3) : monthlyBreakdown;
  const denom = Math.max(1, steadySlice.length);
  const avgGrossDepositedEur = round2(
    steadySlice.reduce((s, r) => s + r.grossDepositedEur, 0) / denom
  );
  const avgClawbackEur = round2(
    steadySlice.reduce((s, r) => s + r.clawbackOutflowsEur, 0) / denom
  );
  const avgNetKeptInT212Eur = round2(
    steadySlice.reduce((s, r) => s + r.netKeptInT212Eur, 0) / denom
  );
  const avgTrueSavedEur = round2(
    steadySlice.reduce((s, r) => s + r.trueTotalSavedEur, 0) / denom
  );
  const allAvgT212 =
    monthlyBreakdown.length > 0
      ? monthlyBreakdown.reduce((s, r) => s + r.netKeptInT212Eur, 0) / monthlyBreakdown.length
      : 0;

  // Guardrail progress
  const startMs = Date.parse(`${settings.zeroSellStartDate}T00:00:00Z`);
  const targetMs = Date.parse(`${settings.zeroSellTargetDate}T00:00:00Z`);
  const nowMs = Date.parse(`${todayStr}T00:00:00Z`);
  const totalWindowDays = Math.max(1, Math.round((targetMs - startMs) / 86_400_000));
  const daysElapsed = Math.max(0, Math.round((nowMs - startMs) / 86_400_000));
  const daysRemaining = Math.max(0, Math.round((targetMs - nowMs) / 86_400_000));
  const progressPct = round1(Math.min(100, (daysElapsed / totalWindowDays) * 100));

  // Current calendar year Quadro 8A check (interest + dividends)
  const curYrDiv = (
    db
      .prepare(
        `SELECT COALESCE(SUM(gross_eur), 0) as g FROM dividends WHERE source = ? AND substr(paid_at, 1, 4) = ?`
      )
      .get(orderSource, currentYearStr) as { g: number }
  ).g;
  const curYrInt = (
    db
      .prepare(
        `SELECT COALESCE(SUM(gross_eur), 0) as g FROM cash_interest WHERE source = ? AND substr(paid_at, 1, 4) = ?`
      )
      .get(orderSource, currentYearStr) as { g: number }
  ).g;
  const currentYearQuadro8TotalEur = round2(Number(curYrDiv || 0) + Number(curYrInt || 0));

  // Standalone XEON Layer-2 shield auto-detected from open positions
  const xeonPos = portfolio.positions.find(
    (p) =>
      p.isin === "LU0290358497" ||
      p.yahooSymbol.toUpperCase().startsWith("XEON") ||
      p.t212Ticker.toUpperCase().startsWith("XEON")
  );
  const xeonCurrentEur = round2(xeonPos ? xeonPos.marketValueEur : 0);
  const totalEmergencyShieldEur = round2(settings.externalBufferEur + xeonCurrentEur);
  const totalEmergencyCapEur = round2(settings.externalBufferCapEur + settings.xeonCapEur);
  const shieldProgressPct =
    totalEmergencyCapEur > 0
      ? round1(Math.min(100, (totalEmergencyShieldEur / totalEmergencyCapEur) * 100))
      : 0;

  const totalNetWorthEur = round2(portfolio.kpis.totalValueEur + settings.externalBufferEur);
  const houseGoalProgressPct =
    settings.houseGoalTargetEur > 0
      ? round1(Math.min(100, (totalNetWorthEur / settings.houseGoalTargetEur) * 100))
      : 0;

  return {
    generatedAt: now.toISOString(),
    dataSource,
    settings,
    hasCashEvents: cashRows.length > 0,
    seedCapital: {
      cutoffDate: settings.seedCutoffDate,
      prePaycheckSeedEur: round2(prePaycheckSeedEur),
      promoSharesEur: round2(promoSharesEur),
    },
    savings: {
      steadyStateMonths: steadySlice.map((r) => r.month),
      avgGrossDepositedEur,
      avgClawbackEur,
      avgNetKeptInT212Eur,
      avgTrueSavedEur,
      steadyT212SavingsRatePct:
        salaryTotalNetEur > 0 ? round1((avgNetKeptInT212Eur / salaryTotalNetEur) * 100) : 0,
      steadyTrueSavingsRatePct:
        salaryTotalNetEur > 0 ? round1((avgTrueSavedEur / salaryTotalNetEur) * 100) : 0,
      steadyBaseSalaryRatePct:
        settings.monthlyNetBaseEur > 0
          ? round1((avgNetKeptInT212Eur / settings.monthlyNetBaseEur) * 100)
          : 0,
      allMonthsT212RatePct:
        salaryTotalNetEur > 0 ? round1((allAvgT212 / salaryTotalNetEur) * 100) : 0,
      monthlyBreakdown,
    },
    guardrails: {
      zeroSellStartDate: settings.zeroSellStartDate,
      zeroSellTargetDate: settings.zeroSellTargetDate,
      daysElapsed,
      daysRemaining,
      progressPct,
      sellsSinceStart,
      fxFeesSinceStartEur: round2(fxFeesSinceStartEur),
      ruleIntact: sellsSinceStart === 0,
      currentYearQuadro8Clean: currentYearQuadro8TotalEur === 0,
      currentYearQuadro8TotalEur,
    },
    shieldsAndGoals: {
      externalBufferEur: settings.externalBufferEur,
      externalBufferCapEur: settings.externalBufferCapEur,
      xeonCurrentEur,
      xeonCapEur: settings.xeonCapEur,
      totalEmergencyShieldEur,
      totalEmergencyCapEur,
      shieldProgressPct,
      totalNetWorthEur,
      houseGoalTargetEur: settings.houseGoalTargetEur,
      houseGoalProgressPct,
    },
    pieBenchmark: {
      corePieLabel: "Core Multi-Asset Pie (80% VWCE / 15% DBMFE / 5% C47B)",
      coreHistoricalCagrLabel: "~8.5% – 9.2% / yr",
      coreExpectedReturnLabel: "~6.8% – 7.8% / yr",
      coreMaxDrawdownLabel: "~ -24% to -27% (2022: ~ -6.5%)",
      satellitePieLabel: "Factor Satellite Pie (40% XDEM / 40% AVWS / 20% XDWH)",
      satelliteHistoricalCagrLabel: "~10.3% – 11.2% / yr",
      satelliteExpectedReturnLabel: "~8.0% – 9.5% / yr (+0.15% at 10% weight)",
      satelliteMaxDrawdownLabel: "~ -38% to -45% (100% equity)",
      satelliteUnlocked: daysRemaining === 0 && sellsSinceStart === 0,
    },
  };
}
