import { getPtCountryByIso2 } from "./country-codes";
import type { PortugalTaxReport } from "./types";

export interface PtIrsBracket {
  upTo: number;
  rate: number;
  label: string;
}

export interface PtIrsSchedule {
  yearLabel: string;
  citation: string;
  topBracketThresholdEur: number;
  brackets: PtIrsBracket[];
}

/**
 * Official Portuguese IRS progressive brackets (Art. 68.º CIRS, Mainland Portugal):
 * - 2025: Lei n.º 55-A/2025, de 22 de julho
 * - 2026: Decreto-Lei n.º 212/2026 / OE 2026
 */
export const PT_IRS_BRACKETS_2025: PtIrsSchedule = {
  yearLabel: "2025",
  citation: "Art. 68.º CIRS (Lei n.º 55-A/2025)",
  topBracketThresholdEur: 83696,
  brackets: [
    { upTo: 8059, rate: 0.125, label: "1.º Escalão (12.5%)" },
    { upTo: 12160, rate: 0.16, label: "2.º Escalão (16.0%)" },
    { upTo: 17233, rate: 0.215, label: "3.º Escalão (21.5%)" },
    { upTo: 22306, rate: 0.244, label: "4.º Escalão (24.4%)" },
    { upTo: 28400, rate: 0.314, label: "5.º Escalão (31.4%)" },
    { upTo: 41629, rate: 0.349, label: "6.º Escalão (34.9%)" },
    { upTo: 44987, rate: 0.431, label: "7.º Escalão (43.1%)" },
    { upTo: 83696, rate: 0.446, label: "8.º Escalão (44.6%)" },
    { upTo: Infinity, rate: 0.48, label: "9.º Escalão (48.0%)" },
  ],
};

export const PT_IRS_BRACKETS_2026: PtIrsSchedule = {
  yearLabel: "2026",
  citation: "Art. 68.º CIRS (Decreto-Lei n.º 212/2026)",
  topBracketThresholdEur: 86634,
  brackets: [
    { upTo: 8342, rate: 0.122, label: "1.º Escalão (12.2%)" },
    { upTo: 12587, rate: 0.152, label: "2.º Escalão (15.2%)" },
    { upTo: 17838, rate: 0.207, label: "3.º Escalão (20.7%)" },
    { upTo: 23089, rate: 0.236, label: "4.º Escalão (23.6%)" },
    { upTo: 29397, rate: 0.306, label: "5.º Escalão (30.6%)" },
    { upTo: 43090, rate: 0.346, label: "6.º Escalão (34.6%)" },
    { upTo: 46566, rate: 0.431, label: "7.º Escalão (43.1%)" },
    { upTo: 86634, rate: 0.446, label: "8.º Escalão (44.6%)" },
    { upTo: Infinity, rate: 0.48, label: "9.º Escalão (48.0%)" },
  ],
};

export function getPtIrsSchedule(taxYear: number): PtIrsSchedule {
  if (taxYear >= 2026) return PT_IRS_BRACKETS_2026;
  return PT_IRS_BRACKETS_2025;
}

/**
 * Art. 68.º-A CIRS — Taxa Adicional de Solidariedade:
 * - 2.5% on taxable income between €80,000 and €250,000
 * - 5.0% on taxable income above €250,000
 */
export function computeSolidaritySurcharge(taxableIncome: number): number {
  if (taxableIncome <= 80000) return 0;
  const tier1 = Math.min(taxableIncome, 250000) - 80000;
  const tier2 = Math.max(0, taxableIncome - 250000);
  return tier1 * 0.025 + tier2 * 0.05;
}

/**
 * Progressive IRS tax (Art. 68.º CIRS) + Taxa Adicional de Solidariedade (Art. 68.º-A CIRS).
 */
export function computeProgressiveTax(taxableIncome: number, taxYear: number): number {
  if (taxableIncome <= 0) return 0;
  const { brackets } = getPtIrsSchedule(taxYear);
  let tax = 0;
  let prev = 0;
  for (const b of brackets) {
    if (taxableIncome <= prev) break;
    const slice = Math.min(taxableIncome, b.upTo) - prev;
    tax += slice * b.rate;
    prev = b.upTo;
  }
  return tax + computeSolidaritySurcharge(taxableIncome);
}

export function getMarginalBracket(taxableIncome: number, taxYear: number): PtIrsBracket {
  const { brackets } = getPtIrsSchedule(taxYear);
  for (const b of brackets) {
    if (taxableIncome <= b.upTo) return b;
  }
  return brackets[brackets.length - 1];
}

export interface CountryWhtCreditBreakdown {
  countryIso2: string;
  countryNamePt: string;
  grossEur: number;
  whtPaidEur: number;
  treatyMaxPct: number | null;
  creditableEur: number;
  excessNonCreditableEur: number;
}

/**
 * Art. 81.º CIRS — Per-country foreign tax credit calculation capped at:
 * 1) Foreign tax actually withheld
 * 2) Maximum rate allowed by the applicable bilateral Double Taxation Treaty (CDT)
 * 3) Portuguese IRS fraction attributable to that country's income
 */
export function computePerCountryWhtCredit(
  report: PortugalTaxReport,
  ptEffectiveCatERate: number,
  isEnglobamentoCatE: boolean
): {
  totalCreditEur: number;
  totalWhtPaidEur: number;
  nonCreditableExcessEur: number;
  byCountry: CountryWhtCreditBreakdown[];
} {
  const byCountry: CountryWhtCreditBreakdown[] = [];
  let totalCreditEur = 0;
  let totalWhtPaidEur = 0;

  for (const q8 of report.quadro8ByCountry) {
    const info = getPtCountryByIso2(q8.countryIso2);
    const treatyMaxPct =
      q8.treatyDividendMaxPct !== undefined
        ? q8.treatyDividendMaxPct
        : info.treatyDividendMaxPct;
    const treatyCapEur =
      treatyMaxPct !== null ? q8.grossEur * (treatyMaxPct / 100) : Infinity;
    const ptRateForRow = isEnglobamentoCatE
      ? ptEffectiveCatERate
      : q8.isBlacklistedJurisdiction
        ? 0.35
        : 0.28;
    const ptTaxCapEur = q8.grossEur * ptRateForRow;

    const creditableEur = Math.max(
      0,
      Math.min(q8.withholdingTaxEur, treatyCapEur, ptTaxCapEur)
    );
    const excessNonCreditableEur = Math.max(0, q8.withholdingTaxEur - creditableEur);

    totalWhtPaidEur += q8.withholdingTaxEur;
    totalCreditEur += creditableEur;

    byCountry.push({
      countryIso2: q8.countryIso2,
      countryNamePt: q8.countryNamePt,
      grossEur: q8.grossEur,
      whtPaidEur: q8.withholdingTaxEur,
      treatyMaxPct,
      creditableEur: Number(creditableEur.toFixed(2)),
      excessNonCreditableEur: Number(excessNonCreditableEur.toFixed(2)),
    });
  }

  for (const q8i of report.quadro8InterestByCountry ?? []) {
    const ptRateForRow = isEnglobamentoCatE
      ? ptEffectiveCatERate
      : q8i.isBlacklistedJurisdiction
        ? 0.35
        : 0.28;
    const ptTaxCapEur = q8i.grossEur * ptRateForRow;
    const creditableEur = Math.max(0, Math.min(q8i.withholdingTaxEur, ptTaxCapEur));
    totalWhtPaidEur += q8i.withholdingTaxEur;
    totalCreditEur += creditableEur;
  }

  return {
    totalCreditEur: Number(totalCreditEur.toFixed(2)),
    totalWhtPaidEur: Number(totalWhtPaidEur.toFixed(2)),
    nonCreditableExcessEur: Number(Math.max(0, totalWhtPaidEur - totalCreditEur).toFixed(2)),
    byCountry,
  };
}

export interface StrategyResult {
  id: "both_autonomous" | "englobar_g_only" | "englobar_e_only" | "englobar_both";
  label: string;
  englobarCatG: boolean;
  englobarCatE: boolean;
  catGTaxEur: number;
  catENetTaxEur: number;
  totalNetTaxEur: number;
  whtCreditEur: number;
  excessNonCreditableWhtEur: number;
  combinedProgressiveIncomeEur: number;
  solidarityDeltaEur: number;
  marginalBracket: PtIrsBracket;
}

export interface PortugalIrsSimulation {
  schedule: PtIrsSchedule;
  baseIncomeEur: number;
  taxableCapGainsEur: number;
  netCapitalLossEur: number;
  shortTermPositiveGainEur: number;
  foreignCapitalIncomeEur: number;
  mandatoryShortTermTriggered: boolean;
  hasLossCarryForwardOption: boolean;
  strategies: StrategyResult[];
  selected: StrategyResult;
  bestStrategy: StrategyResult;
  allAutonomousBaseline: StrategyResult;
  savingsVsAutonomousEur: number;
  whtBreakdown: CountryWhtCreditBreakdown[];
}

export function simulatePortugalIrs(
  report: PortugalTaxReport,
  baseIncomeEurRaw: number,
  options?: {
    englobarCatG?: boolean;
    englobarCatE?: boolean;
  }
): PortugalIrsSimulation {
  const schedule = getPtIrsSchedule(report.taxYear);
  const baseIncomeEur = Math.max(0, Number.isFinite(baseIncomeEurRaw) ? baseIncomeEurRaw : 0);

  const rawTaxableCapGains = report.summary.totalTaxableCapitalGainEur;
  const taxableCapGainsEur = Math.max(0, rawTaxableCapGains);
  const netCapitalLossEur = rawTaxableCapGains < 0 ? Math.abs(rawTaxableCapGains) : 0;

  const blacklistedCapGainsEur = Math.max(
    0,
    report.summary.blacklistedTaxableCapitalGainEur ?? 0
  );
  const standardCapGainsEur = Math.max(0, taxableCapGainsEur - blacklistedCapGainsEur);

  const shortTermPositiveGainEur = Math.max(0, report.buckets.lte_2y.under365DaysGainEur);
  const foreignDivsGross = report.summary.totalDividendsGrossEur;
  const foreignInterestGross = report.summary.totalInterestGrossEur ?? 0;
  const foreignCapitalIncomeEur = foreignDivsGross + foreignInterestGross;

  // Art. 72.º n.º 14 CIRS: mandatory aggregation when short-term (<365d) gain > 0 AND
  // taxable income including those short-term gains is >= last bracket threshold
  const mandatoryShortTermTriggered =
    report.summary.hasShortTermEnglobamentoRisk &&
    shortTermPositiveGainEur > 0 &&
    baseIncomeEur + shortTermPositiveGainEur >= schedule.topBracketThresholdEur;

  const evaluateStrategy = (
    id: StrategyResult["id"],
    label: string,
    englobarCatG: boolean,
    englobarCatE: boolean
  ): StrategyResult => {
    // If mandatory <365d englobamento is triggered and user didn't elect full Cat G englobamento,
    // short-term positive gains (capped at total positive Cat G saldo) are mandatorily aggregated.
    const mandatoryShortTermSlice =
      !englobarCatG && mandatoryShortTermTriggered
        ? Math.min(shortTermPositiveGainEur, standardCapGainsEur)
        : 0;

    const aggregatedCatG = englobarCatG ? taxableCapGainsEur : mandatoryShortTermSlice;
    const autonomousStandardCatG = englobarCatG
      ? 0
      : Math.max(0, standardCapGainsEur - mandatoryShortTermSlice);
    const autonomousBlacklistedCatG = englobarCatG ? 0 : blacklistedCapGainsEur;

    const aggregatedCatE = englobarCatE ? foreignCapitalIncomeEur : 0;
    const totalAggregatedInv = aggregatedCatG + aggregatedCatE;
    const combinedProgressiveIncomeEur = baseIncomeEur + totalAggregatedInv;

    const baseProgressiveTax = computeProgressiveTax(baseIncomeEur, report.taxYear);
    const combinedProgressiveTax = computeProgressiveTax(
      combinedProgressiveIncomeEur,
      report.taxYear
    );
    const progressiveDelta = Math.max(0, combinedProgressiveTax - baseProgressiveTax);

    const solidarityDeltaEur = Number(
      Math.max(
        0,
        computeSolidaritySurcharge(combinedProgressiveIncomeEur) -
          computeSolidaritySurcharge(baseIncomeEur)
      ).toFixed(2)
    );

    const effectiveAggRate =
      totalAggregatedInv > 0 ? progressiveDelta / totalAggregatedInv : 0;

    const catGTaxEur =
      aggregatedCatG * effectiveAggRate +
      autonomousStandardCatG * 0.28 +
      autonomousBlacklistedCatG * 0.35;

    let catEGrossTax = 0;
    if (englobarCatE) {
      catEGrossTax = aggregatedCatE * effectiveAggRate;
    } else {
      for (const q8 of report.quadro8ByCountry) {
        catEGrossTax += q8.grossEur * (q8.isBlacklistedJurisdiction ? 0.35 : 0.28);
      }
      for (const q8i of report.quadro8InterestByCountry ?? []) {
        catEGrossTax += q8i.grossEur * (q8i.isBlacklistedJurisdiction ? 0.35 : 0.28);
      }
    }

    const wht = computePerCountryWhtCredit(report, effectiveAggRate, englobarCatE);
    const catENetTaxEur = Math.max(0, catEGrossTax - wht.totalCreditEur);
    const totalNetTaxEur = catGTaxEur + catENetTaxEur;

    return {
      id,
      label,
      englobarCatG,
      englobarCatE,
      catGTaxEur: Number(catGTaxEur.toFixed(2)),
      catENetTaxEur: Number(catENetTaxEur.toFixed(2)),
      totalNetTaxEur: Number(totalNetTaxEur.toFixed(2)),
      whtCreditEur: wht.totalCreditEur,
      excessNonCreditableWhtEur: wht.nonCreditableExcessEur,
      combinedProgressiveIncomeEur: Number(combinedProgressiveIncomeEur.toFixed(2)),
      solidarityDeltaEur,
      marginalBracket: getMarginalBracket(combinedProgressiveIncomeEur, report.taxYear),
    };
  };

  const strategies: StrategyResult[] = [
    evaluateStrategy("both_autonomous", "Autonomous (Cat. G + Cat. E)", false, false),
    evaluateStrategy("englobar_g_only", "Englobar Cat. G · Autonomous Cat. E", true, false),
    evaluateStrategy("englobar_e_only", "Autonomous Cat. G · Englobar Cat. E", false, true),
    evaluateStrategy("englobar_both", "Englobar Both (Cat. G + Cat. E)", true, true),
  ];

  const allAutonomousBaseline = strategies[0];
  const bestStrategy = strategies.reduce((best, cur) =>
    cur.totalNetTaxEur < best.totalNetTaxEur ? cur : best
  );

  const selG = options?.englobarCatG ?? bestStrategy.englobarCatG;
  const selE = options?.englobarCatE ?? bestStrategy.englobarCatE;
  const selected =
    strategies.find((s) => s.englobarCatG === selG && s.englobarCatE === selE) ??
    allAutonomousBaseline;

  const selectedWht = computePerCountryWhtCredit(
    report,
    selected.englobarCatE && foreignCapitalIncomeEur > 0
      ? (selected.catENetTaxEur + selected.whtCreditEur) / foreignCapitalIncomeEur
      : 0.28,
    selected.englobarCatE
  );

  return {
    schedule,
    baseIncomeEur,
    taxableCapGainsEur,
    netCapitalLossEur,
    shortTermPositiveGainEur,
    foreignCapitalIncomeEur,
    mandatoryShortTermTriggered,
    hasLossCarryForwardOption: netCapitalLossEur > 0,
    strategies,
    selected,
    bestStrategy,
    allAutonomousBaseline,
    savingsVsAutonomousEur: Number(
      (allAutonomousBaseline.totalNetTaxEur - selected.totalNetTaxEur).toFixed(2)
    ),
    whtBreakdown: selectedWht.byCountry,
  };
}
