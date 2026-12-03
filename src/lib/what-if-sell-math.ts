import { isPtBlacklistedJurisdiction } from "./country-codes";
import { getPortugalInflationCoefficient } from "./pt-inflation-coefficients";
import type {
  HoldingBucket,
  OpenFifoHoldingGroup,
  UpcomingTaxMilestone,
  WaitClockAlert,
  WhatIfMatchedLot,
  WhatIfSellResult,
} from "./types";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function addCalendarYearsUtc(date: Date, years: number): Date {
  const result = new Date(date.getTime());
  result.setUTCFullYear(result.getUTCFullYear() + years);
  return result;
}

export function addDaysUtc(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

export function toIsoDateUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseUtcDate(dateStr: string): Date {
  const clean = dateStr.slice(0, 10);
  const parsed = new Date(`${clean}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return new Date();
  }
  return parsed;
}

export function classifyHoldingPeriodPure(
  acquiredAt: Date,
  soldAt: Date
): {
  holdingDays: number;
  holdingYears: number;
  bucket: HoldingBucket;
  exclusionRatePct: number;
  shortTermEnglobamentoFlag: boolean;
} {
  const holdingDays = Math.max(
    0,
    Math.floor((soldAt.getTime() - acquiredAt.getTime()) / MS_PER_DAY)
  );
  const holdingYears = Number((holdingDays / 365.25).toFixed(2));

  const twoYearsAnniv = addCalendarYearsUtc(acquiredAt, 2);
  const fiveYearsAnniv = addCalendarYearsUtc(acquiredAt, 5);
  const eightYearsAnniv = addCalendarYearsUtc(acquiredAt, 8);

  if (soldAt.getTime() >= eightYearsAnniv.getTime()) {
    return {
      holdingDays,
      holdingYears,
      bucket: "gte_8y",
      exclusionRatePct: 30,
      shortTermEnglobamentoFlag: false,
    };
  }
  if (soldAt.getTime() >= fiveYearsAnniv.getTime()) {
    return {
      holdingDays,
      holdingYears,
      bucket: "gte_5y_lt_8y",
      exclusionRatePct: 20,
      shortTermEnglobamentoFlag: false,
    };
  }
  if (soldAt.getTime() > twoYearsAnniv.getTime()) {
    return {
      holdingDays,
      holdingYears,
      bucket: "gt_2y_lt_5y",
      exclusionRatePct: 10,
      shortTermEnglobamentoFlag: false,
    };
  }
  return {
    holdingDays,
    holdingYears,
    bucket: "lte_2y",
    exclusionRatePct: 0,
    shortTermEnglobamentoFlag: holdingDays < 365,
  };
}

export interface SimulateWhatIfParams {
  holding: OpenFifoHoldingGroup;
  mode: "shares" | "eur";
  amount: number;
  saleDateStr: string; // YYYY-MM-DD
  salePriceEur?: number;
  sellFeeEur?: number;
  applyInflationCoeff?: boolean;
  taxRatePct?: number; // default 28% (autonomous) or user marginal rate
}

/**
 * Pure deterministic FIFO "What-If Sell" simulator aligned with Portuguese CIRS rules:
 * - Strict FIFO lot consumption (Art. 43.º n.º 6 al. d) CIRS)
 * - Art. 43.º n.º 5 CIRS (Lei n.º 31/2024): 0% / 10% (>2y) / 20% (>=5y) / 30% (>=8y) symmetric exclusion
 * - Art. 50.º n.º 1 CIRS: monetary devaluation coefficient ONLY for STOCK held strictly > 24 months
 * - Art. 72.º n.º 14 CIRS: < 365 days short-term mandatory englobamento alert
 * - Art. 72.º n.º 12 / Portaria n.º 150/2004 (292/2025/1): 35% rate & 0% exclusion for blacklisted issuers
 */
export function simulateHypotheticalSale(params: SimulateWhatIfParams): WhatIfSellResult {
  const { holding, mode } = params;
  const salePriceEur = Math.max(0.0001, params.salePriceEur ?? holding.currentPriceEur);
  const sellFeeEur = Math.max(0, params.sellFeeEur ?? 0);
  const applyInflationCoeff = params.applyInflationCoeff ?? true;
  const baseTaxRatePct = Math.max(0, Math.min(53, params.taxRatePct ?? 28));
  const soldAt = parseUtcDate(params.saleDateStr);
  const saleDateStr = toIsoDateUtc(soldAt);
  const saleYear = soldAt.getUTCFullYear();

  const availableQty = Math.max(
    0,
    holding.lots.reduce((sum, lot) => sum + lot.remainingQty, 0)
  );
  const rawRequested = Math.max(0, Number.isFinite(params.amount) ? params.amount : 0);
  const targetQty =
    mode === "eur" ? rawRequested / salePriceEur : rawRequested;
  const actualSellQty = Math.min(availableQty, targetQty);

  const unitSellFeeEur = actualSellQty > 1e-8 ? sellFeeEur / actualSellQty : 0;

  let remainingToSell = actualSellQty;
  const matchedLots: WhatIfMatchedLot[] = [];
  const waitAlerts: WaitClockAlert[] = [];

  const isBlacklisted = isPtBlacklistedJurisdiction(holding.countryIso2, saleYear);
  const effectiveTaxRatePct = isBlacklisted ? 35 : baseTaxRatePct;

  for (const lot of holding.lots) {
    if (remainingToSell <= 1e-8) break;
    if (lot.remainingQty <= 1e-8) continue;

    const matchedQty = Math.min(remainingToSell, lot.remainingQty);
    remainingToSell -= matchedQty;

    const acquiredAt = parseUtcDate(lot.acquiredDateStr);
    const period = classifyHoldingPeriodPure(acquiredAt, soldAt);

    const originalCostEur = matchedQty * lot.unitCostEur;
    const proceedsEur = matchedQty * salePriceEur;
    const expensesEur = matchedQty * (lot.unitBuyFeeEur + unitSellFeeEur);

    const inflationEligible =
      holding.assetType === "STOCK" &&
      soldAt.getTime() > addCalendarYearsUtc(acquiredAt, 2).getTime();

    let inflationCoefficient = 1.0;
    if (applyInflationCoeff && inflationEligible) {
      const lookup = getPortugalInflationCoefficient(saleYear, acquiredAt.getUTCFullYear());
      inflationCoefficient = lookup.coefficient;
    }

    const adjustedCostEur = originalCostEur * inflationCoefficient;
    const grossGainLossEur = proceedsEur - adjustedCostEur - expensesEur;
    const exclusionRatePct = isBlacklisted ? 0 : period.exclusionRatePct;
    const excludedAmountEur = grossGainLossEur * (exclusionRatePct / 100);
    const taxableGainLossEur = grossGainLossEur - excludedAmountEur;
    const estimatedTaxEur =
      taxableGainLossEur > 0 ? taxableGainLossEur * (effectiveTaxRatePct / 100) : 0;

    matchedLots.push({
      lotId: lot.lotId,
      acquiredDateStr: lot.acquiredDateStr,
      matchedQty: Number(matchedQty.toFixed(6)),
      holdingDays: period.holdingDays,
      holdingYears: period.holdingYears,
      holdingBucket: period.bucket,
      exclusionRatePct,
      inflationEligible,
      inflationCoefficient,
      originalCostEur: round2(originalCostEur),
      adjustedCostEur: round2(adjustedCostEur),
      proceedsEur: round2(proceedsEur),
      expensesEur: round2(expensesEur),
      grossGainLossEur: round2(grossGainLossEur),
      excludedAmountEur: round2(excludedAmountEur),
      taxableGainLossEur: round2(taxableGainLossEur),
      estimatedTaxEur: round2(estimatedTaxEur),
      shortTermEnglobamentoFlag: period.shortTermEnglobamentoFlag,
      isBlacklistedJurisdiction: isBlacklisted,
    });

    // Compute Wait-Clock Alerts for this lot (next Portuguese IRS cliff)
    if (!isBlacklisted && grossGainLossEur > 0) {
      const candidates: Array<{
        label: WaitClockAlert["milestoneLabel"];
        targetDate: Date;
        nextExclusionPct: number;
        avoidsShortTermRisk: boolean;
      }> = [];

      if (period.holdingDays < 365) {
        candidates.push({
          label: "365d Short-Term Exit",
          targetDate: addDaysUtc(acquiredAt, 365),
          nextExclusionPct: 0,
          avoidsShortTermRisk: true,
        });
      }
      if (exclusionRatePct < 10) {
        // Strictly > 2 years means 2 calendar years + 1 day
        candidates.push({
          label: "2Y (10% Exclusion)",
          targetDate: addDaysUtc(addCalendarYearsUtc(acquiredAt, 2), 1),
          nextExclusionPct: 10,
          avoidsShortTermRisk: period.holdingDays < 365,
        });
      }
      if (exclusionRatePct < 20) {
        candidates.push({
          label: "5Y (20% Exclusion)",
          targetDate: addCalendarYearsUtc(acquiredAt, 5),
          nextExclusionPct: 20,
          avoidsShortTermRisk: period.holdingDays < 365,
        });
      }
      if (exclusionRatePct < 30) {
        candidates.push({
          label: "8Y (30% Exclusion)",
          targetDate: addCalendarYearsUtc(acquiredAt, 8),
          nextExclusionPct: 30,
          avoidsShortTermRisk: period.holdingDays < 365,
        });
      }

      // Take the nearest upcoming cliff AND the nearest exclusion-rate upgrade (if different)
      const picked = new Set<string>();
      for (const c of candidates) {
        const daysToWait = Math.max(
          1,
          Math.ceil((c.targetDate.getTime() - soldAt.getTime()) / MS_PER_DAY)
        );
        if (daysToWait <= 0) continue;

        const targetYear = c.targetDate.getUTCFullYear();
        let nextAdjustedCost = originalCostEur;
        if (
          applyInflationCoeff &&
          holding.assetType === "STOCK" &&
          c.targetDate.getTime() > addCalendarYearsUtc(acquiredAt, 2).getTime()
        ) {
          const nextCoeff = getPortugalInflationCoefficient(
            targetYear,
            acquiredAt.getUTCFullYear()
          ).coefficient;
          nextAdjustedCost = originalCostEur * nextCoeff;
        }
        const nextGrossGain = Math.max(0, proceedsEur - nextAdjustedCost - expensesEur);
        const nextTaxable = nextGrossGain * (1 - c.nextExclusionPct / 100);
        const nextTax = nextTaxable * (effectiveTaxRatePct / 100);
        const taxSavedEur = Math.max(0, round2(estimatedTaxEur - nextTax));

        if ((taxSavedEur > 0.01 || c.avoidsShortTermRisk) && !picked.has(c.label)) {
          // Only keep cliffs within 3 years (1095 days) so alerts remain actionable
          if (daysToWait <= 1095) {
            picked.add(c.label);
            waitAlerts.push({
              lotId: lot.lotId,
              acquiredDateStr: lot.acquiredDateStr,
              milestoneLabel: c.label,
              targetDateStr: toIsoDateUtc(c.targetDate),
              daysToWait,
              currentExclusionPct: exclusionRatePct,
              nextExclusionPct: c.nextExclusionPct,
              lotGrossGainEur: round2(grossGainLossEur),
              estimatedTaxSavedEur: taxSavedEur,
              avoidsShortTermRisk: c.avoidsShortTermRisk,
            });
          }
        }
      }
    }
  }

  waitAlerts.sort((a, b) => {
    // Prioritize highest tax savings per waiting day, or imminent <=180d cliffs
    const aUrgent = a.daysToWait <= 180 ? 1 : 0;
    const bUrgent = b.daysToWait <= 180 ? 1 : 0;
    if (aUrgent !== bUrgent) return bUrgent - aUrgent;
    if (a.daysToWait !== b.daysToWait) return a.daysToWait - b.daysToWait;
    return b.estimatedTaxSavedEur - a.estimatedTaxSavedEur;
  });

  const totalQtySold = Number(
    matchedLots.reduce((s, l) => s + l.matchedQty, 0).toFixed(6)
  );
  const totalProceedsEur = round2(matchedLots.reduce((s, l) => s + l.proceedsEur, 0));
  const totalOriginalCostEur = round2(matchedLots.reduce((s, l) => s + l.originalCostEur, 0));
  const totalAdjustedCostEur = round2(matchedLots.reduce((s, l) => s + l.adjustedCostEur, 0));
  const totalExpensesEur = round2(matchedLots.reduce((s, l) => s + l.expensesEur, 0));
  const totalGrossGainLossEur = round2(matchedLots.reduce((s, l) => s + l.grossGainLossEur, 0));
  const totalExcludedEur = round2(matchedLots.reduce((s, l) => s + l.excludedAmountEur, 0));
  const totalTaxableGainLossEur = round2(
    matchedLots.reduce((s, l) => s + l.taxableGainLossEur, 0)
  );
  // Net tax across matched lots (losses in same disposal offset gains in same disposal)
  const estimatedTaxEur =
    totalTaxableGainLossEur > 0
      ? round2(totalTaxableGainLossEur * (effectiveTaxRatePct / 100))
      : 0;
  const effectiveTaxRateOnGainPct =
    totalGrossGainLossEur > 0
      ? Number(((estimatedTaxEur / totalGrossGainLossEur) * 100).toFixed(2))
      : 0;
  const netCashAfterTaxEur = round2(totalProceedsEur - sellFeeEur - estimatedTaxEur);

  return {
    isin: holding.isin,
    yahooSymbol: holding.yahooSymbol,
    name: holding.name,
    assetType: holding.assetType,
    saleDateStr,
    salePriceEur: round2(salePriceEur),
    sellFeeEur: round2(sellFeeEur),
    taxRatePct: effectiveTaxRatePct,
    requestedMode: mode,
    requestedAmount: round2(rawRequested),
    availableQty: Number(availableQty.toFixed(6)),
    totalQtySold,
    remainingQtyAfterSale: Number(Math.max(0, availableQty - totalQtySold).toFixed(6)),
    totalProceedsEur,
    totalOriginalCostEur,
    totalAdjustedCostEur,
    totalExpensesEur,
    totalGrossGainLossEur,
    totalExcludedEur,
    totalTaxableGainLossEur,
    estimatedTaxEur,
    effectiveTaxRateOnGainPct,
    netCashAfterTaxEur,
    hasShortTermRisk: matchedLots.some((l) => l.shortTermEnglobamentoFlag),
    hasBlacklistedJurisdiction: isBlacklisted,
    hasArt50Adjustment: matchedLots.some((l) => l.inflationCoefficient > 1),
    matchedLots,
    waitAlerts: waitAlerts.slice(0, 8),
    bestWaitAlert: waitAlerts[0] ?? null,
  };
}

/**
 * Scans all open FIFO holdings for upcoming Portugal IRS holding-period cliffs
 * (365d, 2Y 10%, 5Y 20%, 8Y 30%) within the next `horizonDays` (default 90 days).
 * Used by the Weekly/Monthly Portfolio Brief & Overview telemetry.
 */
export function findUpcomingHoldingMilestones(
  holdings: OpenFifoHoldingGroup[],
  referenceDateStr?: string,
  horizonDays = 90
): UpcomingTaxMilestone[] {
  const refDate = referenceDateStr ? parseUtcDate(referenceDateStr) : new Date();
  const results: UpcomingTaxMilestone[] = [];

  for (const h of holdings) {
    for (const lot of h.lots) {
      if (lot.remainingQty <= 1e-8) continue;
      const acq = parseUtcDate(lot.acquiredDateStr);
      const lotValueEur = round2(lot.remainingQty * h.currentPriceEur);

      const cliffs: Array<{ label: string; target: Date }> = [
        { label: "365d Short-Term Exit", target: addDaysUtc(acq, 365) },
        { label: "2Y · 10% Art. 43.º Exclusion", target: addDaysUtc(addCalendarYearsUtc(acq, 2), 1) },
        { label: "5Y · 20% Art. 43.º Exclusion", target: addCalendarYearsUtc(acq, 5) },
        { label: "8Y · 30% Art. 43.º Exclusion", target: addCalendarYearsUtc(acq, 8) },
      ];

      for (const cliff of cliffs) {
        const diffDays = Math.ceil((cliff.target.getTime() - refDate.getTime()) / MS_PER_DAY);
        if (diffDays > 0 && diffDays <= horizonDays) {
          results.push({
            yahooSymbol: h.yahooSymbol,
            isin: h.isin,
            name: h.name,
            acquiredDateStr: lot.acquiredDateStr,
            milestoneLabel: cliff.label,
            targetDateStr: toIsoDateUtc(cliff.target),
            daysUntil: diffDays,
            lotValueEur,
          });
        }
      }
    }
  }

  results.sort((a, b) => a.daysUntil - b.daysUntil);
  return results;
}
