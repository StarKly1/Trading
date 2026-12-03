export type DataSourceMode = "demo" | "csv" | "t212_api";

export type AssetType = "ETF" | "STOCK" | "BOND_ETF";
export type DistributionPolicy = "Acc" | "Dist";

export interface PositionRecord {
  id: string;
  source: DataSourceMode;
  t212Ticker: string;
  yahooSymbol: string;
  isin: string;
  name: string;
  assetType: AssetType;
  distribution: DistributionPolicy;
  currency: string;
  ter: number | null; // percentage e.g. 0.22 for 0.22%
  sector: string;
  region: string;
  quantity: number;
  avgCostEur: number;
  currentPriceEur: number;
  prevCloseEur: number;
  fxRate: number;
  updatedAt: string;
}

export interface EnrichedPosition extends PositionRecord {
  investedEur: number;
  marketValueEur: number;
  unrealizedPnlEur: number;
  unrealizedPnlPct: number;
  dayChangeEur: number;
  dayChangePct: number;
  weightPct: number;
  liveQuoteStatus: "live" | "cached" | "fallback";
}

export interface OrderRecord {
  id: string;
  source: DataSourceMode;
  action: "BUY" | "SELL";
  executedAt: string; // ISO string
  isin: string;
  t212Ticker: string;
  name: string;
  quantity: number;
  priceNative: number;
  currency: string;
  fxRate: number; // native per 1 EUR (or EUR conversion divisor/multiplier normalized so totalEur is exact EUR)
  totalEur: number; // gross proceeds or gross cost excluding fee
  feeEur: number;
  taxEur: number;
  notes?: string;
}

export interface DividendRecord {
  id: string;
  source: DataSourceMode;
  paidAt: string;
  isin: string;
  t212Ticker: string;
  name: string;
  quantity: number;
  grossEur: number;
  withholdingTaxEur: number;
  netEur: number;
  currency: string;
  countryCode: string;
}

export interface CorporateActionRecord {
  id: string;
  source: DataSourceMode;
  executedAt: string;
  isin: string;
  t212Ticker: string;
  actionType: "STOCK_SPLIT";
  ratio: number;
  oldQuantity: number;
  newQuantity: number;
  notes?: string;
}

export interface CashInterestRecord {
  id: string;
  source: DataSourceMode;
  paidAt: string;
  grossEur: number;
  withholdingTaxEur: number;
  netEur: number;
  currency: string;
  countryCode: string;
  description?: string;
}

export interface WatchlistItem {
  yahooSymbol: string;
  name: string;
  isin: string | null;
  assetType: string;
  addedAt: string;
  price?: number;
  currency?: string;
  dayChangePct?: number;
  dayChangeAbs?: number;
  sparkline?: number[];
}

export interface AllocationSlice {
  name: string;
  valueEur: number;
  weightPct: number;
  color: string;
  sublabel?: string;
}

export interface RateLimitState {
  limit?: number;
  remaining?: number;
  resetAt?: number;
  period?: number;
  endpoint?: string;
  updatedAt?: string;
}

export interface PortfolioSnapshot {
  dataSource: DataSourceMode;
  t212Env: "demo" | "live";
  t212Configured: boolean;
  geminiConfigured: boolean;
  lastSyncAt: string | null;
  rateLimit: RateLimitState | null;
  kpis: {
    totalValueEur: number;
    investedEur: number;
    freeCashEur: number;
    positionsValueEur: number;
    unrealizedPnlEur: number;
    unrealizedPnlPct: number;
    dayChangeEur: number;
    dayChangePct: number;
    weightedTerPct: number;
  };
  positions: EnrichedPosition[];
  allocations: {
    byHolding: AllocationSlice[];
    byAssetType: AllocationSlice[];
    bySector: AllocationSlice[];
    byRegion: AllocationSlice[];
    byCurrency: AllocationSlice[];
  };
  topMovers: {
    gainers: EnrichedPosition[];
    losers: EnrichedPosition[];
  };
  watchlist: WatchlistItem[];
}

export type ChartRange = "1D" | "1M" | "6M" | "1Y" | "5Y";

export interface ChartPoint {
  date: string;
  label: string;
  close: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
}

export interface ChartSeriesResponse {
  symbol: string;
  name: string;
  currency: string;
  range: ChartRange;
  currentPrice: number;
  changeAbs: number;
  changePct: number;
  source: "live" | "cached" | "fallback";
  points: ChartPoint[];
}

export interface FundamentalsData {
  symbol: string;
  name: string;
  isin: string | null;
  quoteType: "EQUITY" | "ETF" | "MUTUALFUND" | "INDEX" | string;
  exchange: string;
  currency: string;
  sector: string | null;
  industry: string | null;
  category: string | null;
  description: string | null;
  website: string | null;
  price: number;
  dayChangeAbs: number;
  dayChangePct: number;
  fiftyTwoWeekLow: number | null;
  fiftyTwoWeekHigh: number | null;
  marketCap: number | null;
  valuation: {
    trailingPE: number | null;
    forwardPE: number | null;
    pegRatio: number | null;
    evToEbitda: number | null;
    priceToBook: number | null;
    priceToSales: number | null;
  };
  growth: {
    revenueGrowthPct: number | null;
    earningsGrowthPct: number | null;
    earningsQuarterlyGrowthPct: number | null;
  };
  profitability: {
    grossMarginPct: number | null;
    operatingMarginPct: number | null;
    profitMarginPct: number | null;
    roePct: number | null;
    roaPct: number | null;
  };
  balanceSheet: {
    debtToEquity: number | null;
    totalCash: number | null;
    totalDebt: number | null;
    currentRatio: number | null;
    freeCashflow: number | null;
  };
  dividends: {
    dividendYieldPct: number | null;
    payoutRatioPct: number | null;
    fiveYearAvgYieldPct: number | null;
    exDividendDate: string | null;
  };
  etfMetrics: {
    expenseRatioPct: number | null;
    totalAssets: number | null;
    fundFamily: string | null;
    ytdReturnPct: number | null;
    threeYearReturnPct: number | null;
    fiveYearReturnPct: number | null;
    beta3Year: number | null;
    topHoldings: Array<{ symbol: string; name: string; weightPct: number }>;
  } | null;
  source: "live" | "cached" | "fallback";
}

export type HoldingBucket = "lte_2y" | "gt_2y_lt_5y" | "gte_5y_lt_8y" | "gte_8y";

export interface FifoDisposalRow {
  id: string;
  taxYear: number;
  isin: string;
  ticker: string;
  name: string;
  assetType?: AssetType;
  isDomesticPt?: boolean;
  countryIso2: string;
  countryCodePt: string;
  countryNamePt: string;
  counterpartyCountryIso2?: string;
  counterpartyCountryCodePt?: string;
  counterpartyCountryNamePt?: string;
  isBlacklistedJurisdiction?: boolean;
  codigoRendimento: string; // G01 or G20
  quantity: number;
  acquisitionDate: string; // YYYY-MM-DD
  saleDate: string; // YYYY-MM-DD
  holdingDays: number;
  holdingYears: number;
  acquisitionValueEur: number;
  inflationEligible?: boolean; // true only for STOCK held strictly > 24 months
  inflationCoefficient?: number;
  inflationCoeffFallback?: boolean;
  adjustedAcquisitionValueEur?: number;
  saleValueEur: number;
  expensesEur: number; // buy + sell fees prorated
  grossGainLossEur: number;
  holdingBucket: HoldingBucket;
  exclusionRatePct: number; // 0, 10, 20, 30 (0 if blacklisted)
  excludedAmountEur: number; // signed: positive reduces gains, negative reduces losses (Art. 43.º n.º 5)
  taxableGainLossEur: number;
  shortTermEnglobamentoFlag: boolean; // true if < 365 days
}

export interface Quadro8CountryRow {
  countryIso2: string;
  countryCodePt: string;
  countryNamePt: string;
  treatyDividendMaxPct?: number | null;
  isBlacklistedJurisdiction?: boolean;
  codigoRendimento: string; // E11
  paymentCount: number;
  grossEur: number;
  withholdingTaxEur: number;
  netEur: number;
  effectiveWhtPct: number;
  items: DividendRecord[];
}

export interface Quadro8InterestRow {
  countryIso2: string;
  countryCodePt: string;
  countryNamePt: string;
  isBlacklistedJurisdiction?: boolean;
  codigoRendimento: "E21";
  paymentCount: number;
  grossEur: number;
  withholdingTaxEur: number;
  netEur: number;
  effectiveWhtPct: number;
  items: CashInterestRecord[];
}

export interface TaxLossHarvestingCandidate {
  lotId?: string;
  isin: string;
  yahooSymbol: string;
  name: string;
  lotAcquisitionDate?: string; // YYYY-MM-DD
  holdingDays?: number;
  holdingYears?: number;
  currentExclusionTierPct?: number; // 0, 10, 20, 30
  resetsLongTermClock?: boolean; // true if lot > 1.5y old
  quantity: number;
  avgCostEur: number;
  currentPriceEur: number;
  investedEur: number;
  marketValueEur: number;
  unrealizedLossEur: number; // negative number (raw)
  effectiveDeductibleLossEur?: number; // negative number after Art. 43.º n.º 5 exclusion
  unrealizedLossPct: number;
  estimatedTaxOffset28Eur: number;
}

export interface PortugalTaxReport {
  taxYear: number;
  availableYears: number[];
  dataSource: DataSourceMode;
  options?: {
    applyInflationCoeff: boolean;
    etfIncomeCode: "G01" | "G20";
  };
  warnings?: string[];
  quadro92A: FifoDisposalRow[];
  anexoG?: FifoDisposalRow[];
  quadro8ByCountry: Quadro8CountryRow[];
  quadro8InterestByCountry?: Quadro8InterestRow[];
  domesticDividendsPT?: DividendRecord[];
  buckets: {
    lte_2y: { count: number; rawGainLossEur: number; excludedEur: number; taxableEur: number; under365DaysCount: number; under365DaysGainEur: number };
    gt_2y_lt_5y: { count: number; rawGainLossEur: number; excludedEur: number; taxableEur: number };
    gte_5y_lt_8y: { count: number; rawGainLossEur: number; excludedEur: number; taxableEur: number };
    gte_8y: { count: number; rawGainLossEur: number; excludedEur: number; taxableEur: number };
  };
  summary: {
    totalDisposals: number;
    totalSaleProceedsEur: number;
    totalAcquisitionCostEur: number;
    totalAdjustedAcquisitionCostEur?: number;
    totalExpensesEur: number;
    totalRawCapitalGainEur: number;
    totalExcludedGainEur: number;
    totalTaxableCapitalGainEur: number;
    blacklistedTaxableCapitalGainEur?: number;
    estimatedCapitalGainsTax28Eur: number;
    hasShortTermEnglobamentoRisk: boolean;
    hasInflationCoeffFallback?: boolean;
    hasArt50StockAdjustment?: boolean;
    hasBlacklistedJurisdiction?: boolean;
    portariaCitation?: string | null;
    totalDividendsGrossEur: number;
    totalDividendsWhtEur: number;
    totalDividendsNetEur: number;
    totalInterestGrossEur?: number;
    totalInterestWhtEur?: number;
    totalInterestNetEur?: number;
    totalAnexoGDisposals?: number;
    totalAnexoGTaxableGainEur?: number;
    totalDomesticDividendsPtGrossEur?: number;
  };
  taxLossHarvesting: {
    candidates: TaxLossHarvestingCandidate[];
    totalHarvestableLossEur: number;
    maxOffsettableAgainstRealizedEur: number;
    estimatedMaxTaxSavings28Eur: number;
  };
}

// --- Feature 1: Smart Monthly DCA & Rebalance Planner ---

export interface TargetAllocationRecord {
  symbol: string; // Yahoo symbol (e.g. VWCE.DE)
  isin: string | null;
  name: string;
  targetWeightPct: number;
  updatedAt: string;
}

export interface DcaAllocationRow {
  symbol: string;
  isin: string | null;
  name: string;
  assetType: AssetType | string;
  currentPriceEur: number;
  currentValueEur: number;
  currentWeightPct: number;
  targetWeightPct: number;
  driftBeforePct: number; // current - target
  buyAmountEur: number; // buy-only (0 IRS tax)
  estimatedShares: number | null;
  projectedValueEur: number;
  projectedWeightPct: number;
  driftAfterPct: number; // projected - target
  fullRebalanceDeltaEur: number; // +buy / -sell required for exact 0% drift
  isOverweight: boolean;
}

export interface DcaPlanResult {
  monthlyContributionEur: number;
  includeFreeCash: boolean;
  freeCashEur: number;
  deployableCashEur: number;
  currentPortfolioValueEur: number;
  projectedPortfolioValueEur: number;
  targetWeightSumPct: number;
  totalDriftBeforePct: number; // half-L1 drift (0..100)
  totalDriftAfterPct: number;
  driftReductionPct: number;
  estimatedMonthsToZeroDrift: number | null;
  sellVolumeAvoidedEur: number; // sells avoided by using buy-only DCA
  rows: DcaAllocationRow[];
  warnings: string[];
}

// --- Feature 2: UCITS Factsheet / PRIIPs KID PDF Extractor ---

export type FundDocType = "KID" | "FACTSHEET" | "BROKER_DOC" | "OTHER";

export interface ExtractedWeightItem {
  name: string;
  weightPct: number;
}

export interface FundDocumentRecord {
  id: string;
  fileName: string;
  fileHash: string;
  fileSizeBytes: number;
  matchedSymbol: string | null;
  isin: string | null;
  fundName: string;
  docType: FundDocType;
  issuer: string | null;
  domicile: string | null;
  terPct: number | null;
  distributionPolicy: DistributionPolicy | null;
  replicationMethod: string | null;
  currency: string | null;
  assetClass: string | null;
  benchmark: string | null;
  sriRiskScore: number | null; // 1..7 PRIIPs SRI
  recommendedHoldingYears: number | null;
  topHoldings: ExtractedWeightItem[];
  sectorWeights: ExtractedWeightItem[];
  regionWeights: ExtractedWeightItem[];
  keyRisks: string[];
  summaryMd: string;
  modelUsed: string;
  configured: boolean;
  appliedAt: string | null;
  createdAt: string;
}

// --- Feature 3: Modelo 3 / Anexo J Filing Walkthrough Assistant ---

export interface FilingFieldCopyItem {
  label: string;
  value: string;
  hint?: string;
}

export interface FilingChecklistStep {
  id: string;
  stepNumber: number;
  anexo: "Rosto" | "Anexo J · Q8" | "Anexo J · Q9.2A" | "Anexo G" | "Anexo J · Q11" | "Entrega";
  title: string;
  required: boolean;
  summary: string;
  fields: FilingFieldCopyItem[];
  notes: string[];
}

export interface PortugalFilingBlueprint {
  taxYear: number;
  filingWindowLabel: string;
  requiredAnnexes: string[];
  recommendedCatGAction: "Englobar" | "Taxa Autónoma (28%)" | "Sem Operações";
  recommendedCatEAction: "Englobar" | "Taxa Autónoma (28%)" | "Sem Rendimentos";
  steps: FilingChecklistStep[];
}

// --- Feature 4: Tax-Aware "What-If Sell" Simulator ---

export interface OpenFifoLot {
  lotId: string;
  isin: string;
  t212Ticker: string;
  yahooSymbol: string;
  name: string;
  assetType: AssetType;
  countryIso2: string;
  countryCodePt: string;
  countryNamePt: string;
  acquiredAt: string; // ISO
  acquiredDateStr: string; // YYYY-MM-DD
  remainingQty: number;
  unitCostEur: number;
  unitBuyFeeEur: number;
}

export interface OpenFifoHoldingGroup {
  isin: string;
  t212Ticker: string;
  yahooSymbol: string;
  name: string;
  assetType: AssetType;
  countryIso2: string;
  countryCodePt: string;
  countryNamePt: string;
  totalQty: number;
  avgCostEur: number;
  currentPriceEur: number;
  marketValueEur: number;
  lots: OpenFifoLot[];
}

export interface WhatIfMatchedLot {
  lotId: string;
  acquiredDateStr: string;
  matchedQty: number;
  holdingDays: number;
  holdingYears: number;
  holdingBucket: HoldingBucket;
  exclusionRatePct: number;
  inflationEligible: boolean;
  inflationCoefficient: number;
  originalCostEur: number;
  adjustedCostEur: number;
  proceedsEur: number;
  expensesEur: number;
  grossGainLossEur: number;
  excludedAmountEur: number;
  taxableGainLossEur: number;
  estimatedTaxEur: number;
  shortTermEnglobamentoFlag: boolean;
  isBlacklistedJurisdiction: boolean;
}

export interface WaitClockAlert {
  lotId: string;
  acquiredDateStr: string;
  milestoneLabel: "365d Short-Term Exit" | "2Y (10% Exclusion)" | "5Y (20% Exclusion)" | "8Y (30% Exclusion)";
  targetDateStr: string;
  daysToWait: number;
  currentExclusionPct: number;
  nextExclusionPct: number;
  lotGrossGainEur: number;
  estimatedTaxSavedEur: number;
  avoidsShortTermRisk: boolean;
}

export interface WhatIfSellResult {
  isin: string;
  yahooSymbol: string;
  name: string;
  assetType: AssetType;
  saleDateStr: string;
  salePriceEur: number;
  sellFeeEur: number;
  taxRatePct: number;
  requestedMode: "shares" | "eur";
  requestedAmount: number;
  availableQty: number;
  totalQtySold: number;
  remainingQtyAfterSale: number;
  totalProceedsEur: number;
  totalOriginalCostEur: number;
  totalAdjustedCostEur: number;
  totalExpensesEur: number;
  totalGrossGainLossEur: number;
  totalExcludedEur: number;
  totalTaxableGainLossEur: number;
  estimatedTaxEur: number;
  effectiveTaxRateOnGainPct: number;
  netCashAfterTaxEur: number;
  hasShortTermRisk: boolean;
  hasBlacklistedJurisdiction: boolean;
  hasArt50Adjustment: boolean;
  matchedLots: WhatIfMatchedLot[];
  waitAlerts: WaitClockAlert[];
  bestWaitAlert: WaitClockAlert | null;
}

// --- Feature 5: Portfolio Overlap, Correlation & Hidden Risk X-Ray ---

export type MacroSleeve =
  | "Global Equities"
  | "US / Sector Equities"
  | "Managed Futures / CTA"
  | "Catastrophe Bonds / ILS"
  | "Fixed Income"
  | "Single-Stock Equities"
  | "Cash";

export interface LookThroughExposureItem {
  label: string;
  weightPct: number;
  valueEur: number;
  source: "kid" | "prior" | "direct";
}

export interface StressTestScenario {
  id: string;
  name: string;
  description: string;
  estimatedImpactPct: number;
  estimatedImpactEur: number;
  projectedValueEur: number;
  driverNote: string;
}

export interface CorrelationMatrixData {
  labels: string[];
  sleeves: MacroSleeve[];
  weightsPct: number[];
  matrix: number[][]; // -1..1
  weightedAvgPairwiseCorr: number;
}

export interface PortfolioRiskXRay {
  generatedAt: string;
  totalValueEur: number;
  positionsValueEur: number;
  freeCashEur: number;
  concentration: {
    top1Symbol: string | null;
    top1WeightPct: number;
    top3WeightPct: number;
    hhiScore: number; // 0..10000
    effectiveHoldings: number;
    diversificationScore: number; // 0..100
    diversificationLabel: "High Diversification" | "Balanced" | "Concentrated" | "Highly Concentrated";
  };
  sleeveExposure: Array<{
    sleeve: MacroSleeve;
    weightPct: number;
    valueEur: number;
    holdings: string[];
  }>;
  listingCurrencyExposure: LookThroughExposureItem[];
  economicFxExposure: LookThroughExposureItem[];
  unhedgedUsdPct: number;
  unhedgedUsdEur: number;
  lookThroughRegions: LookThroughExposureItem[];
  lookThroughTopHoldings: LookThroughExposureItem[];
  overlapFlags: Array<{
    severity: "info" | "warn";
    title: string;
    detail: string;
  }>;
  correlation: CorrelationMatrixData;
  stressTests: StressTestScenario[];
  kidDocumentsUsed: number;
}

// --- Feature 6: Automated Weekly / Monthly Portfolio Brief ---

export type BriefCadence = "weekly" | "monthly";

export interface UpcomingTaxMilestone {
  yahooSymbol: string;
  isin: string;
  name: string;
  acquiredDateStr: string;
  milestoneLabel: string;
  targetDateStr: string;
  daysUntil: number;
  lotValueEur: number;
}

export interface PortfolioBriefMetrics {
  cadence: BriefCadence;
  periodLabel: string;
  totalValueEur: number;
  investedEur: number;
  freeCashEur: number;
  cashDragPct: number;
  unrealizedPnlEur: number;
  unrealizedPnlPct: number;
  weightedTerPct: number;
  previousBriefValueEur: number | null;
  deltaSinceLastBriefEur: number | null;
  deltaSinceLastBriefPct: number | null;
  dcaDriftPct: number | null;
  topUnderweightSymbol: string | null;
  topUnderweightGapPct: number | null;
  recentOrdersCount: number;
  recentBuyTotalEur: number;
  recentSellTotalEur: number;
  recentDividendsEur: number;
  recentInterestEur: number;
  upcomingMilestones: UpcomingTaxMilestone[];
  cashflowSavingsRatePct: number | null;
  emergencyRunwayMonths: number | null;
}

export interface PortfolioBriefRecord {
  id: string;
  cadence: BriefCadence;
  periodLabel: string;
  totalValueEur: number;
  investedEur: number;
  freeCashEur: number;
  unrealizedPnlEur: number;
  driftPct: number | null;
  metrics: PortfolioBriefMetrics;
  briefMd: string;
  modelUsed: string;
  configured: boolean;
  createdAt: string;
}

// --- Feature 7: Personal Cashflow & Emergency Fund Tracker ---

export type CashflowCategory =
  | "Income"
  | "Housing"
  | "Groceries"
  | "Dining"
  | "Transport"
  | "Utilities"
  | "Health"
  | "Subscriptions"
  | "Shopping"
  | "Investing"
  | "Transfers"
  | "Other";

export interface CashflowTransaction {
  id: string;
  bookedDate: string; // YYYY-MM-DD
  description: string;
  merchant: string | null;
  amountEur: number; // +income, -expense
  category: CashflowCategory;
  isEssential: boolean;
  isRecurring: boolean;
  sourceBank: string;
  notes: string | null;
  createdAt: string;
}

export interface CashflowCategorySummary {
  category: CashflowCategory;
  totalEur: number; // positive spend magnitude
  monthlyAvgEur: number;
  sharePct: number;
  txCount: number;
  isEssential: boolean;
}

export interface CashflowMonthSummary {
  month: string; // YYYY-MM
  incomeEur: number;
  expenseEur: number;
  essentialExpenseEur: number;
  discretionaryExpenseEur: number;
  investingOutflowEur: number;
  netSurplusEur: number;
  savingsRatePct: number;
}

export interface CashflowAnalytics {
  monthsAnalyzed: number;
  transactionCount: number;
  uncategorizedCount: number;
  avgMonthlyIncomeEur: number;
  avgMonthlyExpenseEur: number;
  avgMonthlyEssentialEur: number;
  avgMonthlyDiscretionaryEur: number;
  avgMonthlyInvestingEur: number;
  avgMonthlySurplusEur: number;
  savingsRatePct: number;
  emergencyFundEur: number;
  emergencyTargetMonths: number;
  emergencyTargetEur: number;
  essentialRunwayMonths: number | null;
  totalRunwayMonths: number | null;
  emergencyGapEur: number; // >0 shortfall, <=0 funded
  safeMonthlyDcaSurplusEur: number;
  monthlySeries: CashflowMonthSummary[];
  categoryBreakdown: CashflowCategorySummary[];
  recurringExpensesMonthlyEur: number;
}

// --- Feature 8: Trading 212 Salary Savings Rate, Zero-Sell Guardrail & Goal Telemetry ---

export type T212CashEventType =
  | "DEPOSIT"
  | "WITHDRAWAL"
  | "CARD_DEBIT"
  | "CARD_CREDIT"
  | "CASHBACK"
  | "PROMO";

export interface TelemetrySettings {
  monthlyNetBaseEur: number;
  monthlyMealAllowanceEur: number;
  seedCutoffDate: string; // YYYY-MM-DD inclusive
  zeroSellStartDate: string; // YYYY-MM-DD
  zeroSellTargetDate: string; // YYYY-MM-DD
  internalTransferDates: string; // comma-separated YYYY-MM-DD dates treated as savings transfers
  externalBufferEur: number;
  externalBufferCapEur: number;
  xeonCapEur: number;
  houseGoalTargetEur: number;
}

export interface MonthlyT212SavingsRow {
  month: string; // YYYY-MM
  salaryTotalNetEur: number;
  grossDepositedEur: number;
  clawbackOutflowsEur: number; // negative or 0
  internalTransfersEur: number; // positive magnitude moved to external savings buffer
  netKeptInT212Eur: number;
  trueTotalSavedEur: number;
  t212SavingsRatePct: number;
  trueSavingsRatePct: number;
  baseSalarySavingsRatePct: number;
  clawbackLeakPctOfDeposits: number;
  fxFeesEur: number;
  sellsCount: number;
}

export interface SavingsGuardrailTelemetry {
  generatedAt: string;
  dataSource: DataSourceMode;
  settings: TelemetrySettings;
  hasCashEvents: boolean;
  seedCapital: {
    cutoffDate: string;
    prePaycheckSeedEur: number;
    promoSharesEur: number;
  };
  savings: {
    steadyStateMonths: string[];
    avgGrossDepositedEur: number;
    avgClawbackEur: number;
    avgNetKeptInT212Eur: number;
    avgTrueSavedEur: number;
    steadyT212SavingsRatePct: number;
    steadyTrueSavingsRatePct: number;
    steadyBaseSalaryRatePct: number;
    allMonthsT212RatePct: number;
    monthlyBreakdown: MonthlyT212SavingsRow[];
  };
  guardrails: {
    zeroSellStartDate: string;
    zeroSellTargetDate: string;
    daysElapsed: number;
    daysRemaining: number;
    progressPct: number;
    sellsSinceStart: number;
    fxFeesSinceStartEur: number;
    ruleIntact: boolean;
    currentYearQuadro8Clean: boolean;
    currentYearQuadro8TotalEur: number;
  };
  shieldsAndGoals: {
    externalBufferEur: number;
    externalBufferCapEur: number;
    xeonCurrentEur: number;
    xeonCapEur: number;
    totalEmergencyShieldEur: number;
    totalEmergencyCapEur: number;
    shieldProgressPct: number;
    totalNetWorthEur: number;
    houseGoalTargetEur: number;
    houseGoalProgressPct: number;
  };
  pieBenchmark: {
    corePieLabel: string;
    coreHistoricalCagrLabel: string;
    coreExpectedReturnLabel: string;
    coreMaxDrawdownLabel: string;
    satellitePieLabel: string;
    satelliteHistoricalCagrLabel: string;
    satelliteExpectedReturnLabel: string;
    satelliteMaxDrawdownLabel: string;
    satelliteUnlocked: boolean;
  };
}

