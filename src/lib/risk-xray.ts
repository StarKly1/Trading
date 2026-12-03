import type {
  EnrichedPosition,
  FundDocumentRecord,
  LookThroughExposureItem,
  MacroSleeve,
  PortfolioRiskXRay,
  PortfolioSnapshot,
  StressTestScenario,
} from "./types";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

interface HoldingRiskProfile {
  sleeve: MacroSleeve;
  fxMix: Record<string, number>; // sums to 100
  regions: Record<string, number>; // sums to 100
  topHoldings: Array<{ name: string; weightPct: number }>;
  source: "kid" | "prior" | "direct";
}

// Institutional look-through priors for popular European UCITS ETFs when no KID is uploaded yet
const KNOWN_PRIORS: Array<{
  match: RegExp;
  sleeve: MacroSleeve;
  fxMix: Record<string, number>;
  regions: Record<string, number>;
  topHoldings: Array<{ name: string; weightPct: number }>;
}> = [
  {
    match: /VWCE|VWRL|FWRA|SSAC|IWDA|SWDA|EUNL|WEBN|ACWI|ALL-WORLD|FTSE ALL/i,
    sleeve: "Global Equities",
    fxMix: { USD: 63, EUR: 12, JPY: 6, GBP: 4, Other: 15 },
    regions: { "United States": 62, Europe: 16, "Asia-Pacific": 11, "Emerging Markets": 11 },
    topHoldings: [
      { name: "Apple", weightPct: 4.1 },
      { name: "NVIDIA", weightPct: 3.9 },
      { name: "Microsoft", weightPct: 3.7 },
      { name: "Amazon", weightPct: 2.3 },
      { name: "Alphabet", weightPct: 2.1 },
    ],
  },
  {
    match: /VUAA|CSPX|SXR8|VUSA|SPYL|S&P 500/i,
    sleeve: "US / Sector Equities",
    fxMix: { USD: 100 },
    regions: { "United States": 100 },
    topHoldings: [
      { name: "Apple", weightPct: 7.0 },
      { name: "NVIDIA", weightPct: 6.6 },
      { name: "Microsoft", weightPct: 6.2 },
      { name: "Amazon", weightPct: 3.9 },
      { name: "Alphabet", weightPct: 3.6 },
    ],
  },
  {
    match: /QDVE|IUIT|EQQQ|SXRV|NASDAQ|INFO TECH|TECHNOLOGY/i,
    sleeve: "US / Sector Equities",
    fxMix: { USD: 100 },
    regions: { "United States": 100 },
    topHoldings: [
      { name: "Apple", weightPct: 16.0 },
      { name: "NVIDIA", weightPct: 15.0 },
      { name: "Microsoft", weightPct: 14.0 },
      { name: "Broadcom", weightPct: 6.5 },
    ],
  },
  {
    match: /DBMFE|DBMF|MANAGED FUTURES|CTA|TREND/i,
    sleeve: "Managed Futures / CTA",
    fxMix: { USD: 70, EUR: 20, Other: 10 },
    regions: { "Global Multi-Asset Futures": 100 },
    topHoldings: [
      { name: "US T-Bill Collateral + Trend Futures", weightPct: 70 },
      { name: "FX / Rates / Commodity Trend Basket", weightPct: 30 },
    ],
  },
  {
    match: /CATB|CAT BOND|CATASTROPHE|KING RIDGE|ILS/i,
    sleeve: "Catastrophe Bonds / ILS",
    fxMix: { USD: 75, EUR: 25 },
    regions: { "US Perils (Wind/Quake)": 72, "Europe & Global Perils": 28 },
    topHoldings: [
      { name: "US Named Storm & Hurricane Cat Bonds", weightPct: 55 },
      { name: "US/Global Earthquake & Multi-Peril ILS", weightPct: 45 },
    ],
  },
  {
    match: /EUNA|AGGH|VAGF|VAGE|AGGREGATE BOND|EUR HEDGED/i,
    sleeve: "Fixed Income",
    fxMix: { EUR: 100 },
    regions: { "Global Investment Grade Bonds (EUR-Hedged)": 100 },
    topHoldings: [
      { name: "US & EU Sovereign Treasuries (Hedged)", weightPct: 58 },
      { name: "Global IG Corporate Bonds (Hedged)", weightPct: 42 },
    ],
  },
  {
    match: /IUSN|WSML|SMALL CAP/i,
    sleeve: "Global Equities",
    fxMix: { USD: 60, EUR: 12, JPY: 12, GBP: 6, Other: 10 },
    regions: { "United States": 60, Europe: 18, "Asia-Pacific": 22 },
    topHoldings: [],
  },
  {
    match: /VHYL|FUSD|TDIV|HIGH DIVIDEND/i,
    sleeve: "Global Equities",
    fxMix: { USD: 45, EUR: 22, GBP: 10, JPY: 8, Other: 15 },
    regions: { "United States": 45, Europe: 32, "Asia-Pacific": 23 },
    topHoldings: [],
  },
];

// Stylized crisis-aware institutional correlation priors between macro sleeves (-1..+1)
const SLEEVE_CORR: Record<MacroSleeve, Record<MacroSleeve, number>> = {
  "Global Equities": {
    "Global Equities": 1.0,
    "US / Sector Equities": 0.94,
    "Single-Stock Equities": 0.72,
    "Fixed Income": 0.15,
    "Managed Futures / CTA": -0.12,
    "Catastrophe Bonds / ILS": 0.06,
    Cash: 0.0,
  },
  "US / Sector Equities": {
    "Global Equities": 0.94,
    "US / Sector Equities": 1.0,
    "Single-Stock Equities": 0.78,
    "Fixed Income": 0.12,
    "Managed Futures / CTA": -0.15,
    "Catastrophe Bonds / ILS": 0.04,
    Cash: 0.0,
  },
  "Single-Stock Equities": {
    "Global Equities": 0.72,
    "US / Sector Equities": 0.78,
    "Single-Stock Equities": 0.65,
    "Fixed Income": 0.08,
    "Managed Futures / CTA": -0.1,
    "Catastrophe Bonds / ILS": 0.03,
    Cash: 0.0,
  },
  "Fixed Income": {
    "Global Equities": 0.15,
    "US / Sector Equities": 0.12,
    "Single-Stock Equities": 0.08,
    "Fixed Income": 1.0,
    "Managed Futures / CTA": 0.1,
    "Catastrophe Bonds / ILS": 0.12,
    Cash: 0.05,
  },
  "Managed Futures / CTA": {
    "Global Equities": -0.12,
    "US / Sector Equities": -0.15,
    "Single-Stock Equities": -0.1,
    "Fixed Income": 0.1,
    "Managed Futures / CTA": 1.0,
    "Catastrophe Bonds / ILS": 0.02,
    Cash: 0.0,
  },
  "Catastrophe Bonds / ILS": {
    "Global Equities": 0.06,
    "US / Sector Equities": 0.04,
    "Single-Stock Equities": 0.03,
    "Fixed Income": 0.12,
    "Managed Futures / CTA": 0.02,
    "Catastrophe Bonds / ILS": 1.0,
    Cash: 0.05,
  },
  Cash: {
    "Global Equities": 0.0,
    "US / Sector Equities": 0.0,
    "Single-Stock Equities": 0.0,
    "Fixed Income": 0.05,
    "Managed Futures / CTA": 0.0,
    "Catastrophe Bonds / ILS": 0.05,
    Cash: 1.0,
  },
};

function classifyPositionProfile(
  pos: EnrichedPosition,
  matchedDoc: FundDocumentRecord | undefined
): HoldingRiskProfile {
  const haystack = `${pos.yahooSymbol} ${pos.t212Ticker} ${pos.name} ${pos.sector} ${pos.region} ${matchedDoc?.fundName ?? ""} ${matchedDoc?.assetClass ?? ""}`;
  const isEurHedged = /eur[\s-]*hedged|hedged[\s-]*eur|\(eur\)\s*hedged/i.test(haystack);

  // Try matching known UCITS ETF prior first
  const prior = KNOWN_PRIORS.find((p) => p.match.test(haystack));

  let sleeve: MacroSleeve;
  if (prior) {
    sleeve = prior.sleeve;
  } else if (pos.assetType === "BOND_ETF") {
    sleeve = "Fixed Income";
  } else if (pos.assetType === "STOCK") {
    sleeve = "Single-Stock Equities";
  } else if (/managed futures|cta|trend/i.test(haystack)) {
    sleeve = "Managed Futures / CTA";
  } else if (/catastrophe|cat bond|ils/i.test(haystack)) {
    sleeve = "Catastrophe Bonds / ILS";
  } else if (/us|s&p|nasdaq|tech/i.test(haystack)) {
    sleeve = "US / Sector Equities";
  } else {
    sleeve = "Global Equities";
  }

  let fxMix: Record<string, number>;
  if (isEurHedged) {
    fxMix = { EUR: 100 };
  } else if (prior) {
    fxMix = { ...prior.fxMix };
  } else if (pos.assetType === "STOCK") {
    const cur = (pos.currency || "EUR").toUpperCase();
    fxMix = { [cur]: 100 };
  } else if (/europe|euro/i.test(pos.region)) {
    fxMix = { EUR: 75, GBP: 15, CHF: 10 };
  } else if (/us|north america/i.test(pos.region)) {
    fxMix = { USD: 100 };
  } else {
    fxMix = { USD: 60, EUR: 20, Other: 20 };
  }

  // Incorporate KID-extracted regions & top holdings when available
  let regions: Record<string, number> = prior
    ? { ...prior.regions }
    : { [pos.region || "Global"]: 100 };
  let topHoldings = prior ? [...prior.topHoldings] : [];
  let source: "kid" | "prior" | "direct" =
    pos.assetType === "STOCK" ? "direct" : prior ? "prior" : "direct";

  if (matchedDoc) {
    if (matchedDoc.regionWeights.length > 0) {
      const regMap: Record<string, number> = {};
      const sum = matchedDoc.regionWeights.reduce((s, r) => s + r.weightPct, 0);
      for (const r of matchedDoc.regionWeights) {
        regMap[r.name] = sum > 0 ? (r.weightPct / sum) * 100 : r.weightPct;
      }
      regions = regMap;
      source = "kid";
    }
    if (matchedDoc.topHoldings.length > 0) {
      topHoldings = matchedDoc.topHoldings.map((h) => ({
        name: h.name,
        weightPct: h.weightPct,
      }));
      source = "kid";
    }
  } else if (pos.assetType === "STOCK") {
    topHoldings = [{ name: pos.name, weightPct: 100 }];
  }

  return { sleeve, fxMix, regions, topHoldings, source };
}

export function computePortfolioRiskXRay(
  portfolio: PortfolioSnapshot,
  documents: FundDocumentRecord[] = []
): PortfolioRiskXRay {
  const positions = [...portfolio.positions].sort(
    (a, b) => b.marketValueEur - a.marketValueEur
  );
  const positionsValueEur = portfolio.kpis.positionsValueEur;
  const freeCashEur = portfolio.kpis.freeCashEur;
  const totalValueEur = Math.max(portfolio.kpis.totalValueEur, positionsValueEur + freeCashEur);
  const denomTotal = Math.max(1, totalValueEur);
  const denomPos = Math.max(1, positionsValueEur);

  // Map uploaded KID/Factsheet docs by symbol or ISIN
  const docBySymbol = new Map<string, FundDocumentRecord>();
  const docByIsin = new Map<string, FundDocumentRecord>();
  for (const d of documents) {
    if (d.matchedSymbol && !docBySymbol.has(d.matchedSymbol.toUpperCase())) {
      docBySymbol.set(d.matchedSymbol.toUpperCase(), d);
    }
    if (d.isin && !docByIsin.has(d.isin.toUpperCase())) {
      docByIsin.set(d.isin.toUpperCase(), d);
    }
  }

  let kidDocumentsUsed = 0;
  const profiles = positions.map((pos) => {
    const matchedDoc =
      docBySymbol.get(pos.yahooSymbol.toUpperCase()) ??
      docByIsin.get(pos.isin.toUpperCase());
    if (matchedDoc) kidDocumentsUsed += 1;
    return {
      pos,
      profile: classifyPositionProfile(pos, matchedDoc),
    };
  });

  // 1. Concentration metrics (over invested holdings)
  const weightsFrac = positions.map((p) => p.marketValueEur / denomPos);
  const hhiRaw = weightsFrac.reduce((s, w) => s + w * w, 0);
  const hhiScore = Math.round(hhiRaw * 10000);
  const effectiveHoldings = hhiRaw > 0 ? round2(1 / hhiRaw) : 0;
  const top1 = positions[0] ?? null;
  const top1WeightPct = top1 ? round1((top1.marketValueEur / denomPos) * 100) : 0;
  const top3WeightPct = round1(
    positions.slice(0, 3).reduce((s, p) => s + (p.marketValueEur / denomPos) * 100, 0)
  );

  // 2. Macro Sleeve Exposure (including cash)
  const sleeveMap = new Map<MacroSleeve, { valueEur: number; holdings: string[] }>();
  for (const { pos, profile } of profiles) {
    const cur = sleeveMap.get(profile.sleeve) ?? { valueEur: 0, holdings: [] };
    cur.valueEur += pos.marketValueEur;
    cur.holdings.push(pos.yahooSymbol);
    sleeveMap.set(profile.sleeve, cur);
  }
  if (freeCashEur > 1) {
    sleeveMap.set("Cash", { valueEur: freeCashEur, holdings: ["EUR Cash"] });
  }
  const sleeveExposure = Array.from(sleeveMap.entries())
    .map(([sleeve, data]) => ({
      sleeve,
      valueEur: round2(data.valueEur),
      weightPct: round1((data.valueEur / denomTotal) * 100),
      holdings: data.holdings,
    }))
    .sort((a, b) => b.valueEur - a.valueEur);

  // 3. Listing Currency vs Economic FX Exposure
  const listingFxMap = new Map<string, number>();
  const econFxMap = new Map<string, { valueEur: number; source: "kid" | "prior" | "direct" }>();
  const regionMap = new Map<string, { valueEur: number; source: "kid" | "prior" | "direct" }>();
  const constituentMap = new Map<string, { valueEur: number; source: "kid" | "prior" | "direct" }>();

  for (const { pos, profile } of profiles) {
    const listCur = (pos.currency || "EUR").toUpperCase();
    listingFxMap.set(listCur, (listingFxMap.get(listCur) ?? 0) + pos.marketValueEur);

    for (const [cur, pct] of Object.entries(profile.fxMix)) {
      const val = pos.marketValueEur * (pct / 100);
      const existing = econFxMap.get(cur) ?? { valueEur: 0, source: profile.source };
      existing.valueEur += val;
      if (profile.source === "kid") existing.source = "kid";
      econFxMap.set(cur, existing);
    }

    for (const [reg, pct] of Object.entries(profile.regions)) {
      const val = pos.marketValueEur * (pct / 100);
      const existing = regionMap.get(reg) ?? { valueEur: 0, source: profile.source };
      existing.valueEur += val;
      if (profile.source === "kid") existing.source = "kid";
      regionMap.set(reg, existing);
    }

    for (const h of profile.topHoldings) {
      const val = pos.marketValueEur * (h.weightPct / 100);
      const existing = constituentMap.get(h.name) ?? { valueEur: 0, source: profile.source };
      existing.valueEur += val;
      if (profile.source === "kid") existing.source = "kid";
      constituentMap.set(h.name, existing);
    }
  }

  if (freeCashEur > 1) {
    listingFxMap.set("EUR", (listingFxMap.get("EUR") ?? 0) + freeCashEur);
    const eurEcon = econFxMap.get("EUR") ?? { valueEur: 0, source: "direct" as const };
    eurEcon.valueEur += freeCashEur;
    econFxMap.set("EUR", eurEcon);
  }

  const listingCurrencyExposure: LookThroughExposureItem[] = Array.from(listingFxMap.entries())
    .map(([label, valueEur]) => ({
      label,
      valueEur: round2(valueEur),
      weightPct: round1((valueEur / denomTotal) * 100),
      source: "direct" as const,
    }))
    .sort((a, b) => b.valueEur - a.valueEur);

  const economicFxExposure: LookThroughExposureItem[] = Array.from(econFxMap.entries())
    .map(([label, data]) => ({
      label,
      valueEur: round2(data.valueEur),
      weightPct: round1((data.valueEur / denomTotal) * 100),
      source: data.source,
    }))
    .sort((a, b) => b.valueEur - a.valueEur);

  const usdItem = economicFxExposure.find((x) => x.label === "USD");
  const unhedgedUsdEur = usdItem?.valueEur ?? 0;
  const unhedgedUsdPct = usdItem?.weightPct ?? 0;

  const lookThroughRegions: LookThroughExposureItem[] = Array.from(regionMap.entries())
    .map(([label, data]) => ({
      label,
      valueEur: round2(data.valueEur),
      weightPct: round1((data.valueEur / denomPos) * 100),
      source: data.source,
    }))
    .sort((a, b) => b.valueEur - a.valueEur)
    .slice(0, 8);

  const lookThroughTopHoldings: LookThroughExposureItem[] = Array.from(constituentMap.entries())
    .map(([label, data]) => ({
      label,
      valueEur: round2(data.valueEur),
      weightPct: round2((data.valueEur / denomPos) * 100),
      source: data.source,
    }))
    .sort((a, b) => b.valueEur - a.valueEur)
    .slice(0, 8);

  // 4. Pairwise Correlation Matrix across top 8 holdings
  const corrItems = profiles.slice(0, 8);
  const labels = corrItems.map((c) => c.pos.yahooSymbol);
  const sleeves = corrItems.map((c) => c.profile.sleeve);
  const corrWeights = corrItems.map((c) =>
    round1((c.pos.marketValueEur / denomPos) * 100)
  );
  const matrix: number[][] = [];
  let weightedCorrNum = 0;
  let weightedCorrDen = 0;

  for (let i = 0; i < corrItems.length; i++) {
    const row: number[] = [];
    for (let j = 0; j < corrItems.length; j++) {
      let corr = 1.0;
      if (i !== j) {
        const sI = corrItems[i].profile.sleeve;
        const sJ = corrItems[j].profile.sleeve;
        corr = SLEEVE_CORR[sI][sJ];
        const wi = corrItems[i].pos.marketValueEur / denomPos;
        const wj = corrItems[j].pos.marketValueEur / denomPos;
        weightedCorrNum += wi * wj * corr;
        weightedCorrDen += wi * wj;
      }
      row.push(round2(corr));
    }
    matrix.push(row);
  }

  const weightedAvgPairwiseCorr =
    weightedCorrDen > 0 ? round2(weightedCorrNum / weightedCorrDen) : 1.0;

  // Diversification Score (0..100): rewards BOTH low average pairwise correlation AND spread across sleeves
  const sleeveCount = sleeveExposure.filter((s) => s.sleeve !== "Cash" && s.weightPct >= 5).length;
  const corrBonus = Math.max(0, Math.min(55, ((1 - weightedAvgPairwiseCorr) / 1.15) * 55));
  const spreadBonus = Math.min(30, effectiveHoldings * 7.5);
  const sleeveBonus = Math.min(15, sleeveCount * 5);
  const diversificationScore = Math.max(
    10,
    Math.min(100, Math.round(corrBonus + spreadBonus + sleeveBonus))
  );
  const diversificationLabel =
    diversificationScore >= 75
      ? "High Diversification"
      : diversificationScore >= 55
        ? "Balanced"
        : diversificationScore >= 35
          ? "Concentrated"
          : "Highly Concentrated";

  // 5. Overlap & Hidden Risk Flags
  const overlapFlags: PortfolioRiskXRay["overlapFlags"] = [];

  if (unhedgedUsdPct >= 45) {
    const eurListedPct =
      listingCurrencyExposure.find((x) => x.label === "EUR")?.weightPct ?? 0;
    overlapFlags.push({
      severity: "warn",
      title: `Hidden USD Exposure (${unhedgedUsdPct.toFixed(1)}% economic vs ${eurListedPct.toFixed(1)}% EUR-listed)`,
      detail: `Even though your funds trade in EUR on European exchanges, ~${formatPctSimple(unhedgedUsdPct)} (€${unhedgedUsdEur.toFixed(0)}) carries underlying USD exposure. A 15% USD drop directly reduces EUR value unless EUR-hedged.`,
    });
  }

  const equitySleeves = profiles.filter(
    (p) =>
      p.profile.sleeve === "Global Equities" ||
      p.profile.sleeve === "US / Sector Equities" ||
      p.profile.sleeve === "Single-Stock Equities"
  );
  const hasGlobalEtf = profiles.some((p) => p.profile.sleeve === "Global Equities");
  const hasUsOrStock = profiles.some(
    (p) =>
      p.profile.sleeve === "US / Sector Equities" ||
      p.profile.sleeve === "Single-Stock Equities"
  );
  if (hasGlobalEtf && hasUsOrStock) {
    overlapFlags.push({
      severity: "warn",
      title: "Global + US Equity Constituent Overlap",
      detail: `Holding broad World equities alongside US-focused ETFs or single stocks (${equitySleeves.map((e) => e.pos.yahooSymbol).join(", ")}) doubles up mega-cap US tech exposure.`,
    });
  }

  if (top1 && top1WeightPct >= 55) {
    overlapFlags.push({
      severity: "info",
      title: `Core Anchor Weight: ${top1.yahooSymbol} (${top1WeightPct.toFixed(1)}%)`,
      detail:
        profiles[0]?.profile.sleeve === "Global Equities"
          ? "High single-ticker weight is normal for an all-world UCITS core ETF (3,500+ underlying equities), though portfolio volatility remains equity-dominated."
          : "More than half of invested capital sits in a single holding — monitor idiosyncratic risk.",
    });
  }

  const diversifierWeight = sleeveExposure
    .filter(
      (s) =>
        s.sleeve === "Managed Futures / CTA" ||
        s.sleeve === "Catastrophe Bonds / ILS" ||
        s.sleeve === "Fixed Income"
    )
    .reduce((sum, s) => sum + s.weightPct, 0);

  if (diversifierWeight >= 15) {
    overlapFlags.push({
      severity: "info",
      title: `Strong Crisis Decorrelation (${diversifierWeight.toFixed(1)}% non-equity sleeves)`,
      detail: `Your non-equity diversifiers reduce estimated weighted pairwise correlation to ${weightedAvgPairwiseCorr.toFixed(2)}, cushioning equity drawdowns.`,
    });
  }

  // 6. Deterministic Macro Stress Tests
  const sleeveVal = (s: MacroSleeve): number =>
    sleeveExposure.find((x) => x.sleeve === s)?.valueEur ?? 0;

  const eqVal =
    sleeveVal("Global Equities") +
    sleeveVal("US / Sector Equities") +
    sleeveVal("Single-Stock Equities");
  const ctaVal = sleeveVal("Managed Futures / CTA");
  const catVal = sleeveVal("Catastrophe Bonds / ILS");
  const bondVal = sleeveVal("Fixed Income");

  const buildScenario = (
    id: string,
    name: string,
    description: string,
    impactEur: number,
    driverNote: string
  ): StressTestScenario => ({
    id,
    name,
    description,
    estimatedImpactEur: round2(impactEur),
    estimatedImpactPct: round1((impactEur / denomTotal) * 100),
    projectedValueEur: round2(totalValueEur + impactEur),
    driverNote,
  });

  const eqCrashImpact = eqVal * -0.3 + ctaVal * 0.1 + catVal * -0.01 + bondVal * 0.02;
  const usdDropImpact = unhedgedUsdEur * -0.15;
  const ratesShockImpact = eqVal * -0.12 + ctaVal * 0.08 + catVal * 0.02 + bondVal * -0.09;
  const hurricaneImpact = eqVal * -0.02 + catVal * -0.22 + bondVal * 0.01;

  const stressTests: StressTestScenario[] = [
    buildScenario(
      "equity_crash",
      "Global Equity Bear (-30%)",
      "Broad equity selloff (-30%); Managed Futures trend (+10%); Cat Bonds (-1%); Bonds (+2%).",
      eqCrashImpact,
      ctaVal > 0 || catVal > 0
        ? "Non-equity sleeves offset part of the equity drawdown."
        : "Unbuffered equity exposure drives full drawdown."
    ),
    buildScenario(
      "usd_weakness",
      "USD Weakens -15% vs EUR",
      "EUR strengthens 15% against USD across all unhedged economic USD exposures.",
      usdDropImpact,
      `Affects ~€${unhedgedUsdEur.toFixed(0)} (${unhedgedUsdPct.toFixed(1)}%) estimated unhedged USD exposure.`
    ),
    buildScenario(
      "rates_inflation",
      "Inflation / Rates Shock (+200 bps)",
      "Equities (-12%), Fixed Income (-9%), Managed Futures (+8%), floating-rate Cat Bonds (+2%).",
      ratesShockImpact,
      ctaVal + catVal > 0
        ? "Trend & floating-rate ILS collateral historically benefit from rising rates."
        : "Duration and equity multiples both compress together."
    ),
    buildScenario(
      "cat_event",
      "Major Atlantic Hurricane / Tail Peril",
      "Severe insured catastrophe event: Cat Bonds (-22%), Equities (-2%), Bonds (+1%).",
      hurricaneImpact,
      catVal > 0
        ? `Primary idiosyncratic tail risk concentrated in Catastrophe Bond sleeve (€${catVal.toFixed(0)}).`
        : "Minimal direct catastrophe bond exposure."
    ),
  ];

  return {
    generatedAt: new Date().toISOString(),
    totalValueEur: round2(totalValueEur),
    positionsValueEur: round2(positionsValueEur),
    freeCashEur: round2(freeCashEur),
    concentration: {
      top1Symbol: top1?.yahooSymbol ?? null,
      top1WeightPct,
      top3WeightPct,
      hhiScore,
      effectiveHoldings,
      diversificationScore,
      diversificationLabel,
    },
    sleeveExposure,
    listingCurrencyExposure,
    economicFxExposure,
    unhedgedUsdPct,
    unhedgedUsdEur: round2(unhedgedUsdEur),
    lookThroughRegions,
    lookThroughTopHoldings,
    overlapFlags,
    correlation: {
      labels,
      sleeves,
      weightsPct: corrWeights,
      matrix,
      weightedAvgPairwiseCorr,
    },
    stressTests,
    kidDocumentsUsed,
  };
}

function formatPctSimple(n: number): string {
  return `${n.toFixed(1)}%`;
}
