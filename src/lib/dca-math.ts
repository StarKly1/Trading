import type { DcaAllocationRow, DcaPlanResult, EnrichedPosition } from "./types";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

export interface DcaTargetInput {
  symbol: string;
  isin?: string | null;
  name?: string;
  targetWeightPct: number;
}

/**
 * Pure, client-safe exact water-filling buy-only rebalancing algorithm.
 *
 * Given current holdings values V_i >= 0, target weights w_i >= 0 (normalized to sum 1),
 * and cash contribution C >= 0, computes buy amounts b_i >= 0 with sum(b_i) = C
 * that raise the most underweight assets first so all funded assets reach a common
 * coverage ratio (V_i + b_i) / w_i = lambda, while overweight assets receive b_i = 0.
 *
 * Strictly zero sells -> €0 realized Portugal IRS capital gains tax.
 */
export function computeDcaPlan(params: {
  positions: Array<
    Pick<
      EnrichedPosition,
      "yahooSymbol" | "isin" | "name" | "assetType" | "currentPriceEur" | "marketValueEur"
    >
  >;
  targets?: DcaTargetInput[];
  monthlyContributionEur: number;
  freeCashEur: number;
  includeFreeCash?: boolean;
}): DcaPlanResult {
  const monthlyContributionEur = Math.max(0, round2(params.monthlyContributionEur || 0));
  const freeCashEur = Math.max(0, round2(params.freeCashEur || 0));
  const includeFreeCash = Boolean(params.includeFreeCash);
  const deployableCashEur = round2(monthlyContributionEur + (includeFreeCash ? freeCashEur : 0));

  const posBySymbol = new Map<
    string,
    Pick<
      EnrichedPosition,
      "yahooSymbol" | "isin" | "name" | "assetType" | "currentPriceEur" | "marketValueEur"
    >
  >();
  for (const p of params.positions) {
    posBySymbol.set(p.yahooSymbol.toUpperCase(), p);
  }

  const targetMap = new Map<string, DcaTargetInput>();
  const hasExplicitTargets = Array.isArray(params.targets) && params.targets.length > 0;

  if (hasExplicitTargets) {
    for (const t of params.targets!) {
      const sym = t.symbol.trim().toUpperCase();
      if (!sym) continue;
      targetMap.set(sym, {
        symbol: sym,
        isin: t.isin ?? posBySymbol.get(sym)?.isin ?? null,
        name: t.name || posBySymbol.get(sym)?.name || sym,
        targetWeightPct: Math.max(0, Number(t.targetWeightPct) || 0),
      });
    }
  } else if (params.positions.length > 0) {
    const equalPct = round2(100 / params.positions.length);
    params.positions.forEach((p, idx) => {
      const pct =
        idx === params.positions.length - 1
          ? round2(100 - equalPct * (params.positions.length - 1))
          : equalPct;
      targetMap.set(p.yahooSymbol.toUpperCase(), {
        symbol: p.yahooSymbol.toUpperCase(),
        isin: p.isin,
        name: p.name,
        targetWeightPct: pct,
      });
    });
  }

  for (const p of params.positions) {
    const sym = p.yahooSymbol.toUpperCase();
    if (!targetMap.has(sym)) {
      targetMap.set(sym, {
        symbol: sym,
        isin: p.isin,
        name: p.name,
        targetWeightPct: 0,
      });
    }
  }

  const universe = Array.from(targetMap.values());
  const rawWeightSum = universe.reduce((s, u) => s + u.targetWeightPct, 0);
  const targetWeightSumPct = round2(rawWeightSum);
  const warnings: string[] = [];

  if (universe.length === 0) {
    warnings.push("No holdings or target tickers found. Import holdings or add a target ticker.");
  } else if (Math.abs(targetWeightSumPct - 100) > 0.05) {
    warnings.push(
      `Target weights currently sum to ${targetWeightSumPct.toFixed(2)}% (expected 100.00%). Buy amounts are normalized proportionally until you balance targets to 100%.`
    );
  }

  const currentPortfolioValueEur = round2(
    universe.reduce((s, u) => s + (posBySymbol.get(u.symbol)?.marketValueEur ?? 0), 0)
  );
  const projectedPortfolioValueEur = round2(currentPortfolioValueEur + deployableCashEur);

  const items = universe.map((u) => {
    const pos = posBySymbol.get(u.symbol);
    const currentValueEur = round2(pos?.marketValueEur ?? 0);
    const weightFrac = rawWeightSum > 0 ? u.targetWeightPct / rawWeightSum : 0;
    return {
      symbol: u.symbol,
      isin: u.isin ?? pos?.isin ?? null,
      name: u.name || pos?.name || u.symbol,
      assetType: pos?.assetType ?? "ETF",
      currentPriceEur: pos?.currentPriceEur ?? 0,
      currentValueEur,
      rawTargetPct: u.targetWeightPct,
      weightFrac,
    };
  });

  const buyRaw = new Map<string, number>();
  for (const item of items) {
    buyRaw.set(item.symbol, 0);
  }

  const positiveTargetItems = items.filter((it) => it.weightFrac > 0);
  if (deployableCashEur > 0 && positiveTargetItems.length > 0) {
    const sorted = [...positiveTargetItems].sort(
      (a, b) => a.currentValueEur / a.weightFrac - b.currentValueEur / b.weightFrac
    );

    let remaining = deployableCashEur;
    let cumWeight = 0;
    let lambda = 0;
    let filledCount = 0;

    for (let i = 0; i < sorted.length; i++) {
      const currRatio = sorted[i].currentValueEur / sorted[i].weightFrac;
      cumWeight += sorted[i].weightFrac;
      filledCount = i + 1;

      if (i + 1 < sorted.length) {
        const nextRatio = sorted[i + 1].currentValueEur / sorted[i + 1].weightFrac;
        const costToReachNext = (nextRatio - currRatio) * cumWeight;
        if (remaining >= costToReachNext) {
          remaining -= costToReachNext;
          lambda = nextRatio;
        } else {
          lambda = currRatio + remaining / cumWeight;
          remaining = 0;
          break;
        }
      } else {
        lambda = currRatio + remaining / cumWeight;
        remaining = 0;
      }
    }

    for (let i = 0; i < filledCount; i++) {
      const it = sorted[i];
      const alloc = Math.max(0, lambda * it.weightFrac - it.currentValueEur);
      buyRaw.set(it.symbol, alloc);
    }
  }

  const roundedBuys = new Map<string, number>();
  let roundedSum = 0;
  for (const it of items) {
    const r = round2(buyRaw.get(it.symbol) ?? 0);
    roundedBuys.set(it.symbol, r);
    roundedSum = round2(roundedSum + r);
  }

  const roundingDiff = round2(deployableCashEur - roundedSum);
  if (Math.abs(roundingDiff) >= 0.01 && positiveTargetItems.length > 0) {
    const recipient = [...positiveTargetItems].sort(
      (a, b) => (roundedBuys.get(b.symbol) ?? 0) - (roundedBuys.get(a.symbol) ?? 0)
    )[0];
    const current = roundedBuys.get(recipient.symbol) ?? 0;
    if (current + roundingDiff >= 0) {
      roundedBuys.set(recipient.symbol, round2(current + roundingDiff));
    }
  }

  const rows: DcaAllocationRow[] = items
    .map((it) => {
      const buyAmountEur = roundedBuys.get(it.symbol) ?? 0;
      const projectedValueEur = round2(it.currentValueEur + buyAmountEur);
      const currentWeightPct =
        currentPortfolioValueEur > 0
          ? round2((it.currentValueEur / currentPortfolioValueEur) * 100)
          : 0;
      const targetWeightPct = round2(it.weightFrac * 100);
      const projectedWeightPct =
        projectedPortfolioValueEur > 0
          ? round2((projectedValueEur / projectedPortfolioValueEur) * 100)
          : 0;

      const driftBeforePct = round2(currentWeightPct - targetWeightPct);
      const driftAfterPct = round2(projectedWeightPct - targetWeightPct);

      const idealProjectedValue = projectedPortfolioValueEur * it.weightFrac;
      const fullRebalanceDeltaEur = round2(idealProjectedValue - it.currentValueEur);

      const estimatedShares =
        it.currentPriceEur > 0 ? round4(buyAmountEur / it.currentPriceEur) : null;

      return {
        symbol: it.symbol,
        isin: it.isin,
        name: it.name,
        assetType: it.assetType,
        currentPriceEur: it.currentPriceEur,
        currentValueEur: it.currentValueEur,
        currentWeightPct,
        targetWeightPct,
        driftBeforePct,
        buyAmountEur,
        estimatedShares,
        projectedValueEur,
        projectedWeightPct,
        driftAfterPct,
        fullRebalanceDeltaEur,
        isOverweight: driftBeforePct > 0.05,
      };
    })
    .sort((a, b) => b.buyAmountEur - a.buyAmountEur || b.targetWeightPct - a.targetWeightPct);

  const totalDriftBeforePct = round2(
    rows.reduce((s, r) => s + Math.abs(r.driftBeforePct), 0) / 2
  );
  const totalDriftAfterPct = round2(
    rows.reduce((s, r) => s + Math.abs(r.driftAfterPct), 0) / 2
  );
  const driftReductionPct = round2(Math.max(0, totalDriftBeforePct - totalDriftAfterPct));

  const sellVolumeAvoidedEur = round2(
    rows
      .filter((r) => r.fullRebalanceDeltaEur < 0)
      .reduce((s, r) => s + Math.abs(r.fullRebalanceDeltaEur), 0)
  );

  let estimatedMonthsToZeroDrift: number | null = null;
  const hasZeroTargetHeldAsset = items.some(
    (it) => it.weightFrac === 0 && it.currentValueEur > 0.01
  );
  if (hasZeroTargetHeldAsset) {
    estimatedMonthsToZeroDrift = null;
  } else if (monthlyContributionEur > 0 && positiveTargetItems.length > 0) {
    const maxCoverage = Math.max(
      ...positiveTargetItems.map((it) => it.currentValueEur / it.weightFrac)
    );
    const totalCashNeeded = Math.max(0, maxCoverage - currentPortfolioValueEur);
    const remainingAfterFreeCash = Math.max(
      0,
      totalCashNeeded - (includeFreeCash ? freeCashEur : 0)
    );
    estimatedMonthsToZeroDrift =
      remainingAfterFreeCash <= 0.01 ? 0 : Math.ceil(remainingAfterFreeCash / monthlyContributionEur);
  }

  return {
    monthlyContributionEur,
    includeFreeCash,
    freeCashEur,
    deployableCashEur,
    currentPortfolioValueEur,
    projectedPortfolioValueEur,
    targetWeightSumPct,
    totalDriftBeforePct,
    totalDriftAfterPct,
    driftReductionPct,
    estimatedMonthsToZeroDrift,
    sellVolumeAvoidedEur,
    rows,
    warnings,
  };
}
