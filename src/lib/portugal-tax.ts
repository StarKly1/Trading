import type { DatabaseSync } from "node:sqlite";
import {
  getBrokerCounterpartyCountry,
  getPtCountryByCodePt,
  getPtCountryFromIsin,
  isPtBlacklistedJurisdiction,
} from "./country-codes";
import { getDataSourceMode, getDb } from "./db";
import {
  getPortariaCitation,
  getPortugalInflationCoefficient,
} from "./pt-inflation-coefficients";
import { KNOWN_UCITS_CATALOG } from "./seed";
import type {
  AssetType,
  CashInterestRecord,
  CorporateActionRecord,
  DataSourceMode,
  DividendRecord,
  FifoDisposalRow,
  HoldingBucket,
  OpenFifoHoldingGroup,
  OpenFifoLot,
  OrderRecord,
  PortugalTaxReport,
  Quadro8CountryRow,
  Quadro8InterestRow,
  TaxLossHarvestingCandidate,
} from "./types";

export interface PortugalTaxOptions {
  year?: number;
  applyInflationCoeff?: boolean;
  etfIncomeCode?: "G01" | "G20";
  source?: DataSourceMode;
}

interface BuyLot {
  orderId: string;
  isin: string;
  ticker: string;
  name: string;
  acquiredAt: Date;
  acquiredDateStr: string;
  remainingQty: number;
  unitCostEur: number;
  unitBuyFeeEur: number;
}

/**
 * Adds exact calendar years to a UTC date (handling leap years properly).
 * Note: For Feb 29 + non-leap year, JS Date rolls to Mar 1, which matches Portuguese civil law
 * (Art. 279.º CC: a term ending on a non-existent day expires at the end of the last day or next day;
 * for Feb 29 2020 + 8y -> Feb 29 2028 is exact).
 */
export function addCalendarYears(date: Date, years: number): Date {
  const result = new Date(date.getTime());
  result.setUTCFullYear(result.getUTCFullYear() + years);
  return result;
}

/**
 * Computes Portugal IRS holding-period exclusion bucket (Lei n.º 31/2024 / Art. 43.º CIRS):
 * - <= 2 years: 0% exclusion (and flag < 365 days for mandatory englobamento if in top IRS bracket)
 * - > 2 and < 5 years: 10% exclusion
 * - >= 5 and < 8 years: 20% exclusion
 * - >= 8 years: 30% exclusion
 */
export function classifyHoldingPeriod(
  acquiredAt: Date,
  soldAt: Date
): {
  holdingDays: number;
  holdingYears: number;
  bucket: HoldingBucket;
  exclusionRatePct: number;
  shortTermEnglobamentoFlag: boolean;
} {
  const msPerDay = 24 * 60 * 60 * 1000;
  const holdingDays = Math.max(0, Math.floor((soldAt.getTime() - acquiredAt.getTime()) / msPerDay));
  const holdingYears = Number((holdingDays / 365.25).toFixed(2));

  const twoYearsAnniv = addCalendarYears(acquiredAt, 2);
  const fiveYearsAnniv = addCalendarYears(acquiredAt, 5);
  const eightYearsAnniv = addCalendarYears(acquiredAt, 8);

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

/**
 * Determine the authoritative tax history source without blindly mixing CSV and API rows.
 * Prefers 'csv' whenever CSV rows exist (since CSV includes WHT, fees, splits, and full history),
 * falling back to 't212_api' or 'demo'.
 */
export function getEffectiveTaxSource(db: DatabaseSync): {
  source: DataSourceMode;
  hasCsv: boolean;
  hasApi: boolean;
} {
  const countFor = (src: DataSourceMode): number => {
    const o = (db.prepare("SELECT COUNT(*) as c FROM orders WHERE source = ?").get(src) as { c: number }).c;
    const d = (db.prepare("SELECT COUNT(*) as c FROM dividends WHERE source = ?").get(src) as { c: number }).c;
    const ci = (db.prepare("SELECT COUNT(*) as c FROM cash_interest WHERE source = ?").get(src) as { c: number }).c;
    const ca = (db.prepare("SELECT COUNT(*) as c FROM corporate_actions WHERE source = ?").get(src) as { c: number }).c;
    return o + d + ci + ca;
  };

  const hasCsv = countFor("csv") > 0;
  const hasApi = countFor("t212_api") > 0;

  if (hasCsv) return { source: "csv", hasCsv, hasApi };
  if (hasApi) return { source: "t212_api", hasCsv, hasApi };
  return { source: getDataSourceMode(), hasCsv, hasApi };
}

function inferAssetType(
  isin: string,
  ticker: string,
  name: string,
  assetTypeByIsin: Map<string, AssetType>,
  assetTypeByTicker: Map<string, AssetType>
): AssetType {
  const fromIsin = assetTypeByIsin.get(isin.toUpperCase());
  if (fromIsin) return fromIsin;
  const fromTicker = assetTypeByTicker.get(ticker.toLowerCase());
  if (fromTicker) return fromTicker;

  const known = KNOWN_UCITS_CATALOG.find(
    (k) => k.isin.toUpperCase() === isin.toUpperCase() || k.t212Ticker.toLowerCase() === ticker.toLowerCase()
  );
  if (known) return known.assetType;

  if (/bond.*etf|aggregate bond|treasury.*etf|fixed income.*etf/i.test(name)) {
    return "BOND_ETF";
  }
  if (/\betf\b|\bucits\b|\boic\b|vanguard|ishares|xtrackers|spdr|amundi|invesco|lyxor|wisdomtree/i.test(name)) {
    return "ETF";
  }
  return "STOCK";
}

export function computePortugalTaxReport(
  optionsOrYear?: number | PortugalTaxOptions
): PortugalTaxReport {
  const options: PortugalTaxOptions =
    typeof optionsOrYear === "number" ? { year: optionsOrYear } : optionsOrYear ?? {};

  const requestedYear = options.year;
  const applyInflationCoeff = options.applyInflationCoeff ?? true;
  // Default to G20 for foreign UCITS ETFs / OICs per strict AT/OCC classification (user may toggle G01)
  const etfIncomeCode: "G01" | "G20" = options.etfIncomeCode === "G01" ? "G01" : "G20";
  const counterpartyCountry = getBrokerCounterpartyCountry();

  const db = getDb();
  const detected = getEffectiveTaxSource(db);
  const effectiveSource: DataSourceMode = options.source ?? detected.source;
  const warnings: string[] = [];

  if (effectiveSource === "csv" && detected.hasApi) {
    warnings.push(
      "Using Trading 212 CSV as the authoritative tax history (includes foreign WHT, fees, and stock splits). Synced T212 API orders/dividends are excluded from tax FIFO to prevent double-counting."
    );
  } else if (effectiveSource === "t212_api") {
    warnings.push(
      "Trading 212 API history omits foreign dividend withholding tax (WHT) and stock split details. Upload a Trading 212 CSV export before filing Modelo 3 / Anexo J Quadro 8."
    );
  }

  // Build asset-type & position-mark lookup maps
  const assetTypeByIsin = new Map<string, AssetType>();
  const assetTypeByTicker = new Map<string, AssetType>();
  const posMetaByIsin = new Map<
    string,
    { yahooSymbol: string; name: string; currentPriceEur: number }
  >();
  const posMetaByTicker = new Map<
    string,
    { yahooSymbol: string; name: string; currentPriceEur: number }
  >();

  const instrumentRows = db
    .prepare("SELECT t212_ticker, isin, asset_type FROM instruments")
    .all() as Array<{ t212_ticker: string; isin: string | null; asset_type: string | null }>;
  for (const r of instrumentRows) {
    const at = (r.asset_type === "STOCK" || r.asset_type === "BOND_ETF" ? r.asset_type : "ETF") as AssetType;
    if (r.isin) assetTypeByIsin.set(r.isin.toUpperCase(), at);
    if (r.t212_ticker) assetTypeByTicker.set(r.t212_ticker.toLowerCase(), at);
  }

  const posRows = db
    .prepare("SELECT isin, t212_ticker, yahoo_symbol, name, asset_type, current_price_eur FROM positions")
    .all() as Array<{
    isin: string;
    t212_ticker: string;
    yahoo_symbol: string;
    name: string;
    asset_type: string;
    current_price_eur: number;
  }>;
  for (const p of posRows) {
    const at = (p.asset_type === "STOCK" || p.asset_type === "BOND_ETF" ? p.asset_type : "ETF") as AssetType;
    if (p.isin) {
      assetTypeByIsin.set(p.isin.toUpperCase(), at);
      posMetaByIsin.set(p.isin.toUpperCase(), {
        yahooSymbol: p.yahoo_symbol,
        name: p.name,
        currentPriceEur: Number(p.current_price_eur),
      });
    }
    if (p.t212_ticker) {
      assetTypeByTicker.set(p.t212_ticker.toLowerCase(), at);
      posMetaByTicker.set(p.t212_ticker.toLowerCase(), {
        yahooSymbol: p.yahoo_symbol,
        name: p.name,
        currentPriceEur: Number(p.current_price_eur),
      });
    }
  }

  const rawOrders = db
    .prepare(
      `SELECT id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur, notes
       FROM orders
       WHERE source = ?
       ORDER BY executed_at ASC, CASE WHEN action = 'BUY' THEN 0 ELSE 1 END ASC`
    )
    .all(effectiveSource) as Array<Record<string, unknown>>;

  const orders: OrderRecord[] = rawOrders.map((r) => ({
    id: String(r.id),
    source: r.source as OrderRecord["source"],
    action: r.action === "SELL" ? "SELL" : "BUY",
    executedAt: String(r.executed_at),
    isin: String(r.isin),
    t212Ticker: String(r.t212_ticker),
    name: String(r.name),
    quantity: Number(r.quantity),
    priceNative: Number(r.price_native),
    currency: String(r.currency),
    fxRate: Number(r.fx_rate),
    totalEur: Number(r.total_eur),
    feeEur: Number(r.fee_eur),
    taxEur: Number(r.tax_eur),
    notes: r.notes ? String(r.notes) : undefined,
  }));

  const rawCorpActions = db
    .prepare(
      `SELECT id, source, executed_at, isin, t212_ticker, action_type, ratio, old_quantity, new_quantity, notes
       FROM corporate_actions
       WHERE source = ?
       ORDER BY executed_at ASC`
    )
    .all(effectiveSource) as Array<Record<string, unknown>>;

  const corpActions: CorporateActionRecord[] = rawCorpActions.map((r) => ({
    id: String(r.id),
    source: r.source as CorporateActionRecord["source"],
    executedAt: String(r.executed_at),
    isin: String(r.isin),
    t212Ticker: String(r.t212_ticker),
    actionType: "STOCK_SPLIT",
    ratio: Number(r.ratio),
    oldQuantity: Number(r.old_quantity),
    newQuantity: Number(r.new_quantity),
    notes: r.notes ? String(r.notes) : undefined,
  }));

  const rawDividends = db
    .prepare(
      `SELECT id, source, paid_at, isin, t212_ticker, name, quantity, gross_eur, withholding_tax_eur, net_eur, currency, country_code
       FROM dividends
       WHERE source = ?
       ORDER BY paid_at DESC`
    )
    .all(effectiveSource) as Array<Record<string, unknown>>;

  const dividends: DividendRecord[] = rawDividends.map((r) => ({
    id: String(r.id),
    source: r.source as DividendRecord["source"],
    paidAt: String(r.paid_at),
    isin: String(r.isin),
    t212Ticker: String(r.t212_ticker),
    name: String(r.name),
    quantity: Number(r.quantity),
    grossEur: Number(r.gross_eur),
    withholdingTaxEur: Number(r.withholding_tax_eur),
    netEur: Number(r.net_eur),
    currency: String(r.currency),
    countryCode: String(r.country_code),
  }));

  const rawInterest = db
    .prepare(
      `SELECT id, source, paid_at, gross_eur, withholding_tax_eur, net_eur, currency, country_code, description
       FROM cash_interest
       WHERE source = ?
       ORDER BY paid_at DESC`
    )
    .all(effectiveSource) as Array<Record<string, unknown>>;

  const cashInterest: CashInterestRecord[] = rawInterest.map((r) => ({
    id: String(r.id),
    source: r.source as CashInterestRecord["source"],
    paidAt: String(r.paid_at),
    grossEur: Number(r.gross_eur),
    withholdingTaxEur: Number(r.withholding_tax_eur),
    netEur: Number(r.net_eur),
    currency: String(r.currency),
    countryCode: String(r.country_code),
    description: r.description ? String(r.description) : undefined,
  }));

  // Determine available tax years from sells + dividends + cash interest
  const yearSet = new Set<number>();
  for (const o of orders) {
    if (o.action === "SELL") {
      yearSet.add(new Date(o.executedAt).getUTCFullYear());
    }
  }
  for (const d of dividends) {
    yearSet.add(new Date(d.paidAt).getUTCFullYear());
  }
  for (const ci of cashInterest) {
    yearSet.add(new Date(ci.paidAt).getUTCFullYear());
  }
  const currentYear = new Date().getUTCFullYear();
  if (yearSet.size === 0) yearSet.add(currentYear);
  const availableYears = Array.from(yearSet).sort((a, b) => b - a);
  const taxYear =
    requestedYear && Number.isFinite(requestedYear)
      ? requestedYear
      : availableYears[0] ?? currentYear;

  // Merge orders + corporate actions into chronological stream: BUY=0, SPLIT=1, SELL=2
  type FifoEvent =
    | { kind: "BUY" | "SELL"; executedAt: string; priority: number; order: OrderRecord }
    | { kind: "SPLIT"; executedAt: string; priority: number; action: CorporateActionRecord };

  const events: FifoEvent[] = [
    ...orders.map((order) => ({
      kind: order.action,
      executedAt: order.executedAt,
      priority: order.action === "BUY" ? 0 : 2,
      order,
    })),
    ...corpActions.map((action) => ({
      kind: "SPLIT" as const,
      executedAt: action.executedAt,
      priority: 1,
      action,
    })),
  ];

  events.sort((a, b) => {
    const cmp = a.executedAt.localeCompare(b.executedAt);
    return cmp !== 0 ? cmp : a.priority - b.priority;
  });

  // Strict FIFO engine per ISIN (with stock split replay)
  const queues = new Map<string, BuyLot[]>();
  const lastPriceByKey = new Map<string, number>();
  const foreignDisposals: FifoDisposalRow[] = [];
  const anexoGDisposals: FifoDisposalRow[] = [];
  let hasInflationCoeffFallback = false;
  let hasArt50StockAdjustment = false;
  let hasBlacklistedJurisdiction = false;

  for (const ev of events) {
    if (ev.kind === "SPLIT") {
      const key = ev.action.isin || ev.action.t212Ticker;
      const queue = queues.get(key);
      if (queue && ev.action.ratio > 0) {
        for (const lot of queue) {
          lot.remainingQty *= ev.action.ratio;
          lot.unitCostEur /= ev.action.ratio;
          lot.unitBuyFeeEur /= ev.action.ratio;
          // acquiredAt and acquiredDateStr stay unchanged
        }
        const prevPrice = lastPriceByKey.get(key);
        if (prevPrice) {
          lastPriceByKey.set(key, prevPrice / ev.action.ratio);
        }
      }
      continue;
    }

    const ord = ev.order;
    const key = ord.isin || ord.t212Ticker;
    const queue = queues.get(key) ?? [];
    if (ord.quantity > 0) {
      lastPriceByKey.set(key, ord.totalEur / ord.quantity);
    }

    if (ord.action === "BUY") {
      if (ord.quantity <= 0) continue;
      queue.push({
        orderId: ord.id,
        isin: ord.isin,
        ticker: ord.t212Ticker,
        name: ord.name,
        acquiredAt: new Date(ord.executedAt),
        acquiredDateStr: ord.executedAt.slice(0, 10),
        remainingQty: ord.quantity,
        unitCostEur: ord.totalEur / ord.quantity,
        unitBuyFeeEur: ord.feeEur / ord.quantity,
      });
      queues.set(key, queue);
    } else if (ord.action === "SELL") {
      if (ord.quantity <= 0) continue;
      const soldAt = new Date(ord.executedAt);
      const saleDateStr = ord.executedAt.slice(0, 10);
      const saleYear = soldAt.getUTCFullYear();
      const unitSalePriceEur = ord.totalEur / ord.quantity;
      const unitSellFeeEur = ord.feeEur / ord.quantity;
      const country = getPtCountryFromIsin(ord.isin);
      const isDomesticPt = country.iso2 === "PT" || country.codePt === "620";
      const assetType = inferAssetType(
        ord.isin,
        ord.t212Ticker,
        ord.name,
        assetTypeByIsin,
        assetTypeByTicker
      );
      const codigoRendimento = assetType === "STOCK" ? "G01" : etfIncomeCode;

      let remainingToSell = ord.quantity;
      let lotIndex = 0;

      while (remainingToSell > 1e-8 && queue.length > 0) {
        const lot = queue[0];
        const matchedQty = Math.min(remainingToSell, lot.remainingQty);
        lot.remainingQty -= matchedQty;
        remainingToSell -= matchedQty;
        if (lot.remainingQty <= 1e-8) {
          queue.shift();
        }

        if (saleYear === taxYear) {
          const acqValueEur = matchedQty * lot.unitCostEur;
          const saleValueEur = matchedQty * unitSalePriceEur;
          const expensesEur = matchedQty * (lot.unitBuyFeeEur + unitSellFeeEur);

          const period = classifyHoldingPeriod(lot.acquiredAt, soldAt);
          const isBlacklisted = isPtBlacklistedJurisdiction(country.iso2, saleYear);
          if (isBlacklisted) {
            hasBlacklistedJurisdiction = true;
          }

          // Art. 50.º n.º 1 CIRS: monetary devaluation applies ONLY to corporate shares
          // (partes sociais -> STOCK), NOT to OICs/UCITS ETFs, and ONLY when strictly
          // more than 24 calendar months ("mais de 24 meses") have elapsed.
          const inflationEligible =
            assetType === "STOCK" &&
            soldAt.getTime() > addCalendarYears(lot.acquiredAt, 2).getTime();

          let inflationCoefficient = 1.0;
          let inflationCoeffFallback = false;
          if (applyInflationCoeff && inflationEligible) {
            const acqYear = lot.acquiredAt.getUTCFullYear();
            const lookup = getPortugalInflationCoefficient(saleYear, acqYear);
            inflationCoefficient = lookup.coefficient;
            inflationCoeffFallback = lookup.fallback;
            if (lookup.fallback) {
              hasInflationCoeffFallback = true;
            }
            if (inflationCoefficient > 1.0) {
              hasArt50StockAdjustment = true;
            }
          }

          const adjustedAcquisitionValueEur = acqValueEur * inflationCoefficient;
          const grossGainLossEur = saleValueEur - adjustedAcquisitionValueEur - expensesEur;

          // Art. 43.º n.º 5 CIRS (Lei n.º 31/2024): holding-period exclusion applies to
          // BOTH positive AND negative balances ("quando positivo ou negativo"), and does NOT
          // apply to securities issued in blacklisted jurisdictions (Portaria n.º 150/2004).
          const effectiveExclusionRatePct = isBlacklisted ? 0 : period.exclusionRatePct;
          const excludedAmountEur = grossGainLossEur * (effectiveExclusionRatePct / 100);
          const taxableGainLossEur = grossGainLossEur - excludedAmountEur;

          const disposalRow: FifoDisposalRow = {
            id: `${ord.id}-lot-${lotIndex}`,
            taxYear: saleYear,
            isin: ord.isin,
            ticker: ord.t212Ticker,
            name: ord.name,
            assetType,
            isDomesticPt,
            countryIso2: country.iso2,
            countryCodePt: country.codePt,
            countryNamePt: country.namePt,
            counterpartyCountryIso2: isDomesticPt ? "PT" : counterpartyCountry.iso2,
            counterpartyCountryCodePt: isDomesticPt ? "620" : counterpartyCountry.codePt,
            counterpartyCountryNamePt: isDomesticPt ? "Portugal" : counterpartyCountry.namePt,
            isBlacklistedJurisdiction: isBlacklisted,
            codigoRendimento,
            quantity: Number(matchedQty.toFixed(6)),
            acquisitionDate: lot.acquiredDateStr,
            saleDate: saleDateStr,
            holdingDays: period.holdingDays,
            holdingYears: period.holdingYears,
            acquisitionValueEur: Number(acqValueEur.toFixed(2)),
            inflationEligible,
            inflationCoefficient,
            inflationCoeffFallback,
            adjustedAcquisitionValueEur: Number(adjustedAcquisitionValueEur.toFixed(2)),
            saleValueEur: Number(saleValueEur.toFixed(2)),
            expensesEur: Number(expensesEur.toFixed(2)),
            grossGainLossEur: Number(grossGainLossEur.toFixed(2)),
            holdingBucket: period.bucket,
            exclusionRatePct: effectiveExclusionRatePct,
            excludedAmountEur: Number(excludedAmountEur.toFixed(2)),
            taxableGainLossEur: Number(taxableGainLossEur.toFixed(2)),
            shortTermEnglobamentoFlag: period.shortTermEnglobamentoFlag,
          };

          if (isDomesticPt) {
            anexoGDisposals.push(disposalRow);
          } else {
            foreignDisposals.push(disposalRow);
          }
          lotIndex++;
        }
      }

      // If history started mid-stream without prior buy lot, record unmatched disposal with 0 cost warning
      if (remainingToSell > 1e-6 && saleYear === taxYear) {
        const saleValueEur = remainingToSell * unitSalePriceEur;
        const expensesEur = remainingToSell * unitSellFeeEur;
        const grossGainLossEur = saleValueEur - expensesEur;
        const isBlacklisted = isPtBlacklistedJurisdiction(country.iso2, saleYear);
        if (isBlacklisted) {
          hasBlacklistedJurisdiction = true;
        }
        const unmatchedRow: FifoDisposalRow = {
          id: `${ord.id}-unmatched`,
          taxYear: saleYear,
          isin: ord.isin,
          ticker: ord.t212Ticker,
          name: `${ord.name} (Missing Prior Buy Lot)`,
          assetType,
          isDomesticPt,
          countryIso2: country.iso2,
          countryCodePt: country.codePt,
          countryNamePt: country.namePt,
          counterpartyCountryIso2: isDomesticPt ? "PT" : counterpartyCountry.iso2,
          counterpartyCountryCodePt: isDomesticPt ? "620" : counterpartyCountry.codePt,
          counterpartyCountryNamePt: isDomesticPt ? "Portugal" : counterpartyCountry.namePt,
          isBlacklistedJurisdiction: isBlacklisted,
          codigoRendimento,
          quantity: Number(remainingToSell.toFixed(6)),
          acquisitionDate: "UNKNOWN",
          saleDate: saleDateStr,
          holdingDays: 0,
          holdingYears: 0,
          acquisitionValueEur: 0,
          inflationEligible: false,
          inflationCoefficient: 1.0,
          inflationCoeffFallback: false,
          adjustedAcquisitionValueEur: 0,
          saleValueEur: Number(saleValueEur.toFixed(2)),
          expensesEur: Number(expensesEur.toFixed(2)),
          grossGainLossEur: Number(grossGainLossEur.toFixed(2)),
          holdingBucket: "lte_2y",
          exclusionRatePct: 0,
          excludedAmountEur: 0,
          taxableGainLossEur: Number(grossGainLossEur.toFixed(2)),
          shortTermEnglobamentoFlag: true,
        };
        if (isDomesticPt) {
          anexoGDisposals.push(unmatchedRow);
        } else {
          foreignDisposals.push(unmatchedRow);
        }
      }
    }
  }

  const portariaCitation = getPortariaCitation(taxYear);

  if (hasArt50StockAdjustment) {
    warnings.push(
      `Art. 50.º CIRS monetary devaluation (${portariaCitation ?? `Portaria ${taxYear}`}) is estimated on eligible corporate shares (STOCK) held > 24 months (ETFs/OICs are excluded by law). On Portal das Finanças (Anexo J Quadro 9.2A / Anexo G), ALWAYS enter the ORIGINAL unadjusted Valor de Aquisição — AT applies Art. 50.º automatically during assessment.`
    );
  }

  if (hasInflationCoeffFallback) {
    warnings.push(
      `Art. 50.º monetary devaluation coefficient was not found for one or more (${taxYear}, acquisition year) pairs and fell back to 1.00. Verify against the official Portaria on Portal das Finanças.`
    );
  }

  const allDisposals = [...foreignDisposals, ...anexoGDisposals];

  // Bucket aggregation (across all Modelo 3 disposals: Anexo J + Anexo G)
  const buckets: PortugalTaxReport["buckets"] = {
    lte_2y: {
      count: 0,
      rawGainLossEur: 0,
      excludedEur: 0,
      taxableEur: 0,
      under365DaysCount: 0,
      under365DaysGainEur: 0,
    },
    gt_2y_lt_5y: { count: 0, rawGainLossEur: 0, excludedEur: 0, taxableEur: 0 },
    gte_5y_lt_8y: { count: 0, rawGainLossEur: 0, excludedEur: 0, taxableEur: 0 },
    gte_8y: { count: 0, rawGainLossEur: 0, excludedEur: 0, taxableEur: 0 },
  };

  for (const row of allDisposals) {
    const b = buckets[row.holdingBucket];
    b.count += 1;
    b.rawGainLossEur = Number((b.rawGainLossEur + row.grossGainLossEur).toFixed(2));
    b.excludedEur = Number((b.excludedEur + row.excludedAmountEur).toFixed(2));
    b.taxableEur = Number((b.taxableEur + row.taxableGainLossEur).toFixed(2));
    if (row.shortTermEnglobamentoFlag) {
      buckets.lte_2y.under365DaysCount += 1;
      buckets.lte_2y.under365DaysGainEur = Number(
        (buckets.lte_2y.under365DaysGainEur + row.grossGainLossEur).toFixed(2)
      );
    }
  }

  // Quadro 8 — Foreign Dividends (E11) vs Domestic Portuguese Dividends (PT)
  const yearDividends = dividends.filter(
    (d) => new Date(d.paidAt).getUTCFullYear() === taxYear
  );
  const countryMap = new Map<string, Quadro8CountryRow>();
  const domesticDividendsPT: DividendRecord[] = [];

  for (const div of yearDividends) {
    const country = getPtCountryFromIsin(div.isin);
    if (country.iso2 === "PT" || country.codePt === "620") {
      domesticDividendsPT.push(div);
      continue;
    }

    const code = country.codePt;
    const isBlacklisted = isPtBlacklistedJurisdiction(country.iso2, taxYear);
    if (isBlacklisted) {
      hasBlacklistedJurisdiction = true;
    }
    const existing = countryMap.get(code) ?? {
      countryIso2: country.iso2,
      countryCodePt: code,
      countryNamePt: country.namePt,
      treatyDividendMaxPct: country.treatyDividendMaxPct,
      isBlacklistedJurisdiction: isBlacklisted,
      codigoRendimento: "E11",
      paymentCount: 0,
      grossEur: 0,
      withholdingTaxEur: 0,
      netEur: 0,
      effectiveWhtPct: 0,
      items: [],
    };
    existing.paymentCount += 1;
    existing.grossEur = Number((existing.grossEur + div.grossEur).toFixed(2));
    existing.withholdingTaxEur = Number(
      (existing.withholdingTaxEur + div.withholdingTaxEur).toFixed(2)
    );
    existing.netEur = Number((existing.netEur + div.netEur).toFixed(2));
    existing.effectiveWhtPct =
      existing.grossEur > 0
        ? Number(((existing.withholdingTaxEur / existing.grossEur) * 100).toFixed(2))
        : 0;
    existing.items.push(div);
    countryMap.set(code, existing);
  }

  const quadro8ByCountry = Array.from(countryMap.values()).sort(
    (a, b) => b.grossEur - a.grossEur
  );

  // Quadro 8 — Cash Interest (E21) grouped by broker country code
  const yearInterest = cashInterest.filter(
    (ci) => new Date(ci.paidAt).getUTCFullYear() === taxYear
  );
  const interestCountryMap = new Map<string, Quadro8InterestRow>();

  for (const item of yearInterest) {
    const country = getPtCountryByCodePt(item.countryCode);
    const code = country.codePt;
    const isBlacklisted = isPtBlacklistedJurisdiction(country.iso2, taxYear);
    if (isBlacklisted) {
      hasBlacklistedJurisdiction = true;
    }
    const existing = interestCountryMap.get(code) ?? {
      countryIso2: country.iso2,
      countryCodePt: code,
      countryNamePt: country.namePt,
      isBlacklistedJurisdiction: isBlacklisted,
      codigoRendimento: "E21" as const,
      paymentCount: 0,
      grossEur: 0,
      withholdingTaxEur: 0,
      netEur: 0,
      effectiveWhtPct: 0,
      items: [],
    };
    existing.paymentCount += 1;
    existing.grossEur = Number((existing.grossEur + item.grossEur).toFixed(2));
    existing.withholdingTaxEur = Number(
      (existing.withholdingTaxEur + item.withholdingTaxEur).toFixed(2)
    );
    existing.netEur = Number((existing.netEur + item.netEur).toFixed(2));
    existing.effectiveWhtPct =
      existing.grossEur > 0
        ? Number(((existing.withholdingTaxEur / existing.grossEur) * 100).toFixed(2))
        : 0;
    existing.items.push(item);
    interestCountryMap.set(code, existing);
  }

  const quadro8InterestByCountry = Array.from(interestCountryMap.values()).sort(
    (a, b) => b.grossEur - a.grossEur
  );

  if (hasBlacklistedJurisdiction) {
    warnings.push(
      `One or more ${taxYear} securities or income items originate from a jurisdiction on Portugal's blacklist (Portaria n.º 150/2004, as updated by Portaria n.º 292/2025/1). Under Art. 72.º n.º 17 & Art. 43.º n.º 5 CIRS, these are taxed at 35% (instead of 28%) and excluded from holding-period relief.`
    );
  }

  // Summary totals
  const totalSaleProceedsEur = Number(
    allDisposals.reduce((s, r) => s + r.saleValueEur, 0).toFixed(2)
  );
  const totalAcquisitionCostEur = Number(
    allDisposals.reduce((s, r) => s + r.acquisitionValueEur, 0).toFixed(2)
  );
  const totalAdjustedAcquisitionCostEur = Number(
    allDisposals
      .reduce((s, r) => s + (r.adjustedAcquisitionValueEur ?? r.acquisitionValueEur), 0)
      .toFixed(2)
  );
  const totalExpensesEur = Number(
    allDisposals.reduce((s, r) => s + r.expensesEur, 0).toFixed(2)
  );
  const totalRawCapitalGainEur = Number(
    allDisposals.reduce((s, r) => s + r.grossGainLossEur, 0).toFixed(2)
  );
  const totalExcludedGainEur = Number(
    allDisposals.reduce((s, r) => s + r.excludedAmountEur, 0).toFixed(2)
  );
  const totalTaxableCapitalGainEur = Number(
    allDisposals.reduce((s, r) => s + r.taxableGainLossEur, 0).toFixed(2)
  );
  const blacklistedTaxableCapitalGainEur = Number(
    allDisposals
      .filter((r) => r.isBlacklistedJurisdiction)
      .reduce((s, r) => s + r.taxableGainLossEur, 0)
      .toFixed(2)
  );
  const estimatedCapitalGainsTax28Eur = (() => {
    if (totalTaxableCapitalGainEur <= 0) return 0;
    const taxedAt35 = Math.min(
      totalTaxableCapitalGainEur,
      Math.max(0, blacklistedTaxableCapitalGainEur)
    );
    const taxedAt28 = Math.max(0, totalTaxableCapitalGainEur - taxedAt35);
    return Number((taxedAt28 * 0.28 + taxedAt35 * 0.35).toFixed(2));
  })();

  const totalAnexoGTaxableGainEur = Number(
    anexoGDisposals.reduce((s, r) => s + r.taxableGainLossEur, 0).toFixed(2)
  );
  const totalDomesticDividendsPtGrossEur = Number(
    domesticDividendsPT.reduce((s, d) => s + d.grossEur, 0).toFixed(2)
  );

  const totalDividendsGrossEur = Number(
    quadro8ByCountry.reduce((s, r) => s + r.grossEur, 0).toFixed(2)
  );
  const totalDividendsWhtEur = Number(
    quadro8ByCountry.reduce((s, r) => s + r.withholdingTaxEur, 0).toFixed(2)
  );
  const totalDividendsNetEur = Number(
    quadro8ByCountry.reduce((s, r) => s + r.netEur, 0).toFixed(2)
  );

  const totalInterestGrossEur = Number(
    quadro8InterestByCountry.reduce((s, r) => s + r.grossEur, 0).toFixed(2)
  );
  const totalInterestWhtEur = Number(
    quadro8InterestByCountry.reduce((s, r) => s + r.withholdingTaxEur, 0).toFixed(2)
  );
  const totalInterestNetEur = Number(
    quadro8InterestByCountry.reduce((s, r) => s + r.netEur, 0).toFixed(2)
  );

  // Per-Lot FIFO Tax-Loss Harvesting from remaining open BuyLots
  const nowDate = new Date();
  const tlhCandidates: TaxLossHarvestingCandidate[] = [];

  for (const [key, lots] of queues.entries()) {
    for (const lot of lots) {
      if (lot.remainingQty <= 1e-6) continue;
      const posMeta =
        posMetaByIsin.get(lot.isin.toUpperCase()) ??
        posMetaByTicker.get(lot.ticker.toLowerCase());
      const currentPriceEur = posMeta?.currentPriceEur ?? lastPriceByKey.get(key) ?? 0;
      if (currentPriceEur <= 0) continue;

      const effectiveUnitCostEur = lot.unitCostEur + lot.unitBuyFeeEur;
      const investedEur = lot.remainingQty * effectiveUnitCostEur;
      const marketValueEur = lot.remainingQty * currentPriceEur;
      const unrealizedEur = marketValueEur - investedEur;

      if (unrealizedEur < -1) {
        const unrealizedLossPct = investedEur > 0 ? (unrealizedEur / investedEur) * 100 : 0;
        const period = classifyHoldingPeriod(lot.acquiredAt, nowDate);
        const lotCountry = getPtCountryFromIsin(lot.isin);
        const lotBlacklisted = isPtBlacklistedJurisdiction(
          lotCountry.iso2,
          nowDate.getUTCFullYear()
        );
        const effectiveTierPct = lotBlacklisted ? 0 : period.exclusionRatePct;
        // Under Art. 43.º n.º 5 CIRS ("quando positivo ou negativo"), harvesting a loss
        // on a lot held >2y/≥5y/≥8y also loses 10%/20%/30% of its deductible value.
        const effectiveDeductibleLossEur = unrealizedEur * (1 - effectiveTierPct / 100);
        const known = KNOWN_UCITS_CATALOG.find(
          (k) =>
            k.isin.toUpperCase() === lot.isin.toUpperCase() ||
            k.t212Ticker.toLowerCase() === lot.ticker.toLowerCase()
        );
        const yahooSymbol = posMeta?.yahooSymbol ?? known?.yahooSymbol ?? lot.ticker;

        tlhCandidates.push({
          lotId: lot.orderId,
          isin: lot.isin,
          yahooSymbol,
          name: posMeta?.name ?? lot.name,
          lotAcquisitionDate: lot.acquiredDateStr,
          holdingDays: period.holdingDays,
          holdingYears: period.holdingYears,
          currentExclusionTierPct: effectiveTierPct,
          resetsLongTermClock: period.holdingYears > 1.5,
          quantity: Number(lot.remainingQty.toFixed(6)),
          avgCostEur: Number(effectiveUnitCostEur.toFixed(2)),
          currentPriceEur: Number(currentPriceEur.toFixed(2)),
          investedEur: Number(investedEur.toFixed(2)),
          marketValueEur: Number(marketValueEur.toFixed(2)),
          unrealizedLossEur: Number(unrealizedEur.toFixed(2)),
          effectiveDeductibleLossEur: Number(effectiveDeductibleLossEur.toFixed(2)),
          unrealizedLossPct: Number(unrealizedLossPct.toFixed(2)),
          estimatedTaxOffset28Eur: Number(
            (Math.abs(effectiveDeductibleLossEur) * 0.28).toFixed(2)
          ),
        });
      }
    }
  }
  tlhCandidates.sort((a, b) => a.unrealizedLossEur - b.unrealizedLossEur);

  const totalHarvestableLossEur = Number(
    tlhCandidates
      .reduce((s, c) => s + Math.abs(c.effectiveDeductibleLossEur ?? c.unrealizedLossEur), 0)
      .toFixed(2)
  );
  const maxOffsettableAgainstRealizedEur =
    totalTaxableCapitalGainEur > 0
      ? Number(Math.min(totalHarvestableLossEur, totalTaxableCapitalGainEur).toFixed(2))
      : 0;

  return {
    taxYear,
    availableYears,
    dataSource: effectiveSource,
    options: {
      applyInflationCoeff,
      etfIncomeCode,
    },
    warnings,
    quadro92A: foreignDisposals,
    anexoG: anexoGDisposals,
    quadro8ByCountry,
    quadro8InterestByCountry,
    domesticDividendsPT,
    buckets,
    summary: {
      totalDisposals: allDisposals.length,
      totalSaleProceedsEur,
      totalAcquisitionCostEur,
      totalAdjustedAcquisitionCostEur,
      totalExpensesEur,
      totalRawCapitalGainEur,
      totalExcludedGainEur,
      totalTaxableCapitalGainEur,
      blacklistedTaxableCapitalGainEur,
      estimatedCapitalGainsTax28Eur,
      hasShortTermEnglobamentoRisk: buckets.lte_2y.under365DaysCount > 0,
      hasInflationCoeffFallback,
      hasArt50StockAdjustment,
      hasBlacklistedJurisdiction,
      portariaCitation,
      totalDividendsGrossEur,
      totalDividendsWhtEur,
      totalDividendsNetEur,
      totalInterestGrossEur,
      totalInterestWhtEur,
      totalInterestNetEur,
      totalAnexoGDisposals: anexoGDisposals.length,
      totalAnexoGTaxableGainEur,
      totalDomesticDividendsPtGrossEur,
    },
    taxLossHarvesting: {
      candidates: tlhCandidates,
      totalHarvestableLossEur,
      maxOffsettableAgainstRealizedEur,
      estimatedMaxTaxSavings28Eur: Number((maxOffsettableAgainstRealizedEur * 0.28).toFixed(2)),
    },
  };
}

function escapeCsvCell(val: string | number | boolean): string {
  const s = String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function formatDisposalCsvRows(rows: FifoDisposalRow[]): string[] {
  const header = [
    "Ano_Fiscal",
    "Codigo_Pais_PT",
    "Pais_Fonte",
    "Codigo_Pais_Contraparte_PT",
    "Pais_Contraparte",
    "Codigo_Rendimento",
    "ISIN",
    "Titulo",
    "Tipo_Ativo",
    "Quantidade",
    "Data_Realizacao_Ano",
    "Data_Realizacao_Mes",
    "Data_Realizacao_Dia",
    "Valor_Realizacao_EUR",
    "Data_Aquisicao_Ano",
    "Data_Aquisicao_Mes",
    "Data_Aquisicao_Dia",
    "Valor_Aquisicao_EUR",
    "Coeficiente_Desvalorizacao_Art50_Acoes",
    "Valor_Aquisicao_Corrigido_Estimativa_EUR",
    "Despesas_Encargos_EUR",
    "Dias_Detencao",
    "Mais_Menos_Valia_Bruta_EUR",
    "Exclusao_Art43_Pct",
    "Valor_Excluido_EUR",
    "Mais_Menos_Valia_Tributavel_EUR",
    "Jurisdicao_Lista_Negra_35pct",
    "Alerta_Englobamento_Menor_365d",
  ].join(",");

  const out = [header];
  for (const r of rows) {
    const [sY, sM, sD] = r.saleDate.split("-");
    const [aY, aM, aD] = r.acquisitionDate === "UNKNOWN" ? ["", "", ""] : r.acquisitionDate.split("-");
    const coeff = r.inflationCoefficient ?? 1.0;
    const adjAcq = r.adjustedAcquisitionValueEur ?? r.acquisitionValueEur;
    out.push(
      [
        r.taxYear,
        r.countryCodePt,
        r.countryNamePt,
        r.counterpartyCountryCodePt ?? "196",
        r.counterpartyCountryNamePt ?? "Chipre",
        r.codigoRendimento,
        r.isin,
        r.name,
        r.assetType ?? "ETF",
        r.quantity,
        sY ?? "",
        sM ?? "",
        sD ?? "",
        r.saleValueEur.toFixed(2),
        aY ?? "",
        aM ?? "",
        aD ?? "",
        r.acquisitionValueEur.toFixed(2),
        coeff.toFixed(2),
        adjAcq.toFixed(2),
        r.expensesEur.toFixed(2),
        r.holdingDays,
        r.grossGainLossEur.toFixed(2),
        `${r.exclusionRatePct}%`,
        r.excludedAmountEur.toFixed(2),
        r.taxableGainLossEur.toFixed(2),
        r.isBlacklistedJurisdiction ? "SIM (35%)" : "NAO",
        r.shortTermEnglobamentoFlag ? "SIM (<365d)" : "NAO",
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return out;
}

export function buildPortugalAnexoJCsv(
  report: PortugalTaxReport,
  section: "all" | "quadro92a" | "quadro8" = "all"
): string {
  const lines: string[] = [];

  if (section === "all" || section === "quadro92a") {
    lines.push(
      `# ANEXO J - QUADRO 9.2A (MAIS-VALIAS VALORES MOBILIARIOS ESTRANGEIROS) - ANO FISCAL ${report.taxYear}`
    );
    lines.push(
      `# NOTA PORTAL DAS FINANCAS: Introduza SEMPRE o Valor_Aquisicao_EUR original (nao corrigido) — a AT aplica o coeficiente Art. 50.º automaticamente para acoes detidas > 24 meses (nao aplicavel a ETFs/OICs).`
    );
    lines.push(...formatDisposalCsvRows(report.quadro92A));

    if (report.anexoG && report.anexoG.length > 0) {
      lines.push("");
      lines.push(`# ANEXO G (VALORES MOBILIARIOS PORTUGUESES - ISIN PT) - ANO FISCAL ${report.taxYear}`);
      lines.push(...formatDisposalCsvRows(report.anexoG));
    }
  }

  if (section === "all") {
    lines.push("");
  }

  if (section === "all" || section === "quadro8") {
    lines.push(`# ANEXO J - QUADRO 8 (RENDIMENTOS DE CAPITAIS - DIVIDENDOS E11 E JUROS E21) - ANO FISCAL ${report.taxYear}`);
    lines.push(
      [
        "Ano_Fiscal",
        "Codigo_Pais_PT",
        "Pais_Fonte",
        "Codigo_Rendimento",
        "Num_Pagamentos",
        "Rendimento_Bruto_EUR",
        "Imposto_Pago_Estrangeiro_EUR",
        "Rendimento_Liquido_EUR",
        "Taxa_Retencao_Efetiva_Pct",
      ].join(",")
    );

    for (const q8 of report.quadro8ByCountry) {
      lines.push(
        [
          report.taxYear,
          q8.countryCodePt,
          q8.countryNamePt,
          q8.codigoRendimento,
          q8.paymentCount,
          q8.grossEur.toFixed(2),
          q8.withholdingTaxEur.toFixed(2),
          q8.netEur.toFixed(2),
          `${q8.effectiveWhtPct.toFixed(2)}%`,
        ]
          .map(escapeCsvCell)
          .join(",")
      );
    }

    for (const q8i of report.quadro8InterestByCountry ?? []) {
      lines.push(
        [
          report.taxYear,
          q8i.countryCodePt,
          q8i.countryNamePt,
          q8i.codigoRendimento,
          q8i.paymentCount,
          q8i.grossEur.toFixed(2),
          q8i.withholdingTaxEur.toFixed(2),
          q8i.netEur.toFixed(2),
          `${q8i.effectiveWhtPct.toFixed(2)}%`,
        ]
          .map(escapeCsvCell)
          .join(",")
      );
    }
  }

  return "\uFEFF" + lines.join("\n");
}

/**
 * Replays the exact SQLite BUY / SPLIT / SELL FIFO queue and returns all currently open
 * FIFO tax lots grouped by holding, enriched with live EUR position marks.
 * Used by the What-If Sell Simulator and Weekly/Monthly Portfolio Brief.
 */
export function getOpenFifoLotsSnapshot(options?: {
  source?: DataSourceMode;
}): {
  dataSource: DataSourceMode;
  holdings: OpenFifoHoldingGroup[];
} {
  const db = getDb();
  const detected = getEffectiveTaxSource(db);
  const effectiveSource: DataSourceMode = options?.source ?? detected.source;

  const assetTypeByIsin = new Map<string, AssetType>();
  const assetTypeByTicker = new Map<string, AssetType>();
  const posMetaByIsin = new Map<
    string,
    {
      yahooSymbol: string;
      t212Ticker: string;
      name: string;
      assetType: AssetType;
      currentPriceEur: number;
      avgCostEur: number;
      quantity: number;
      updatedAt: string;
    }
  >();
  const posMetaByTicker = new Map<
    string,
    {
      yahooSymbol: string;
      isin: string;
      name: string;
      assetType: AssetType;
      currentPriceEur: number;
      avgCostEur: number;
      quantity: number;
      updatedAt: string;
    }
  >();

  const instrumentRows = db
    .prepare("SELECT t212_ticker, isin, asset_type FROM instruments")
    .all() as Array<{ t212_ticker: string; isin: string | null; asset_type: string | null }>;
  for (const r of instrumentRows) {
    const at = (r.asset_type === "STOCK" || r.asset_type === "BOND_ETF" ? r.asset_type : "ETF") as AssetType;
    if (r.isin) assetTypeByIsin.set(r.isin.toUpperCase(), at);
    if (r.t212_ticker) assetTypeByTicker.set(r.t212_ticker.toLowerCase(), at);
  }

  const posRows = db
    .prepare(
      "SELECT isin, t212_ticker, yahoo_symbol, name, asset_type, quantity, avg_cost_eur, current_price_eur, updated_at FROM positions"
    )
    .all() as Array<{
    isin: string;
    t212_ticker: string;
    yahoo_symbol: string;
    name: string;
    asset_type: string;
    quantity: number;
    avg_cost_eur: number;
    current_price_eur: number;
    updated_at: string;
  }>;

  for (const p of posRows) {
    const at = (p.asset_type === "STOCK" || p.asset_type === "BOND_ETF" ? p.asset_type : "ETF") as AssetType;
    if (p.isin) {
      assetTypeByIsin.set(p.isin.toUpperCase(), at);
      posMetaByIsin.set(p.isin.toUpperCase(), {
        yahooSymbol: p.yahoo_symbol,
        t212Ticker: p.t212_ticker,
        name: p.name,
        assetType: at,
        currentPriceEur: Number(p.current_price_eur),
        avgCostEur: Number(p.avg_cost_eur),
        quantity: Number(p.quantity),
        updatedAt: String(p.updated_at),
      });
    }
    if (p.t212_ticker) {
      assetTypeByTicker.set(p.t212_ticker.toLowerCase(), at);
      posMetaByTicker.set(p.t212_ticker.toLowerCase(), {
        yahooSymbol: p.yahoo_symbol,
        isin: p.isin,
        name: p.name,
        assetType: at,
        currentPriceEur: Number(p.current_price_eur),
        avgCostEur: Number(p.avg_cost_eur),
        quantity: Number(p.quantity),
        updatedAt: String(p.updated_at),
      });
    }
  }

  const rawOrders = db
    .prepare(
      `SELECT id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur, notes
       FROM orders
       WHERE source = ?
       ORDER BY executed_at ASC, CASE WHEN action = 'BUY' THEN 0 ELSE 1 END ASC`
    )
    .all(effectiveSource) as Array<Record<string, unknown>>;

  const orders: OrderRecord[] = rawOrders.map((r) => ({
    id: String(r.id),
    source: r.source as OrderRecord["source"],
    action: r.action === "SELL" ? "SELL" : "BUY",
    executedAt: String(r.executed_at),
    isin: String(r.isin),
    t212Ticker: String(r.t212_ticker),
    name: String(r.name),
    quantity: Number(r.quantity),
    priceNative: Number(r.price_native),
    currency: String(r.currency),
    fxRate: Number(r.fx_rate),
    totalEur: Number(r.total_eur),
    feeEur: Number(r.fee_eur),
    taxEur: Number(r.tax_eur),
    notes: r.notes ? String(r.notes) : undefined,
  }));

  const rawCorpActions = db
    .prepare(
      `SELECT id, source, executed_at, isin, t212_ticker, action_type, ratio, old_quantity, new_quantity, notes
       FROM corporate_actions
       WHERE source = ?
       ORDER BY executed_at ASC`
    )
    .all(effectiveSource) as Array<Record<string, unknown>>;

  const corpActions: CorporateActionRecord[] = rawCorpActions.map((r) => ({
    id: String(r.id),
    source: r.source as CorporateActionRecord["source"],
    executedAt: String(r.executed_at),
    isin: String(r.isin),
    t212Ticker: String(r.t212_ticker),
    actionType: "STOCK_SPLIT",
    ratio: Number(r.ratio),
    oldQuantity: Number(r.old_quantity),
    newQuantity: Number(r.new_quantity),
    notes: r.notes ? String(r.notes) : undefined,
  }));

  type FifoEvent =
    | { kind: "BUY" | "SELL"; executedAt: string; priority: number; order: OrderRecord }
    | { kind: "SPLIT"; executedAt: string; priority: number; action: CorporateActionRecord };

  const events: FifoEvent[] = [
    ...orders.map((order) => ({
      kind: order.action,
      executedAt: order.executedAt,
      priority: order.action === "BUY" ? 0 : 2,
      order,
    })),
    ...corpActions.map((action) => ({
      kind: "SPLIT" as const,
      executedAt: action.executedAt,
      priority: 1,
      action,
    })),
  ];

  events.sort((a, b) => {
    const cmp = a.executedAt.localeCompare(b.executedAt);
    return cmp !== 0 ? cmp : a.priority - b.priority;
  });

  const queues = new Map<string, BuyLot[]>();
  const lastPriceByKey = new Map<string, number>();

  for (const ev of events) {
    if (ev.kind === "SPLIT") {
      const key = ev.action.isin || ev.action.t212Ticker;
      const queue = queues.get(key);
      if (queue && ev.action.ratio > 0) {
        for (const lot of queue) {
          lot.remainingQty *= ev.action.ratio;
          lot.unitCostEur /= ev.action.ratio;
          lot.unitBuyFeeEur /= ev.action.ratio;
        }
        const prev = lastPriceByKey.get(key);
        if (prev) lastPriceByKey.set(key, prev / ev.action.ratio);
      }
      continue;
    }

    const ord = ev.order;
    const key = ord.isin || ord.t212Ticker;
    const queue = queues.get(key) ?? [];
    if (ord.quantity > 0) {
      lastPriceByKey.set(key, ord.totalEur / ord.quantity);
    }

    if (ord.action === "BUY") {
      if (ord.quantity <= 0) continue;
      queue.push({
        orderId: ord.id,
        isin: ord.isin,
        ticker: ord.t212Ticker,
        name: ord.name,
        acquiredAt: new Date(ord.executedAt),
        acquiredDateStr: ord.executedAt.slice(0, 10),
        remainingQty: ord.quantity,
        unitCostEur: ord.totalEur / ord.quantity,
        unitBuyFeeEur: ord.feeEur / ord.quantity,
      });
      queues.set(key, queue);
    } else if (ord.action === "SELL") {
      if (ord.quantity <= 0) continue;
      let rem = ord.quantity;
      while (rem > 1e-8 && queue.length > 0) {
        const lot = queue[0];
        const take = Math.min(rem, lot.remainingQty);
        lot.remainingQty -= take;
        rem -= take;
        if (lot.remainingQty <= 1e-8) {
          queue.shift();
        }
      }
      queues.set(key, queue);
    }
  }

  const groups: OpenFifoHoldingGroup[] = [];
  const seenIsins = new Set<string>();

  for (const [key, queue] of queues.entries()) {
    const activeLots = queue.filter((l) => l.remainingQty > 1e-6);
    if (activeLots.length === 0) continue;

    const first = activeLots[0];
    const isinUpper = (first.isin || key).toUpperCase();
    const posMeta =
      posMetaByIsin.get(isinUpper) ?? posMetaByTicker.get(first.ticker.toLowerCase());
    const yahooSymbol = posMeta?.yahooSymbol ?? first.ticker;
    const name = posMeta?.name ?? first.name;
    const assetType = inferAssetType(
      first.isin,
      first.ticker,
      name,
      assetTypeByIsin,
      assetTypeByTicker
    );
    const country = getPtCountryFromIsin(first.isin);
    const currentPriceEur =
      posMeta?.currentPriceEur ?? lastPriceByKey.get(key) ?? first.unitCostEur;

    const totalQty = activeLots.reduce((s, l) => s + l.remainingQty, 0);
    const totalCost = activeLots.reduce((s, l) => s + l.remainingQty * l.unitCostEur, 0);
    const avgCostEur = totalQty > 0 ? totalCost / totalQty : 0;

    const lots: OpenFifoLot[] = activeLots.map((l) => ({
      lotId: l.orderId,
      isin: l.isin,
      t212Ticker: l.ticker,
      yahooSymbol,
      name,
      assetType,
      countryIso2: country.iso2,
      countryCodePt: country.codePt,
      countryNamePt: country.namePt,
      acquiredAt: l.acquiredAt.toISOString(),
      acquiredDateStr: l.acquiredDateStr,
      remainingQty: Number(l.remainingQty.toFixed(6)),
      unitCostEur: Number(l.unitCostEur.toFixed(6)),
      unitBuyFeeEur: Number(l.unitBuyFeeEur.toFixed(6)),
    }));

    seenIsins.add(isinUpper);
    groups.push({
      isin: first.isin,
      t212Ticker: first.ticker,
      yahooSymbol,
      name,
      assetType,
      countryIso2: country.iso2,
      countryCodePt: country.codePt,
      countryNamePt: country.namePt,
      totalQty: Number(totalQty.toFixed(6)),
      avgCostEur: Number(avgCostEur.toFixed(4)),
      currentPriceEur: Number(currentPriceEur.toFixed(4)),
      marketValueEur: Number((totalQty * currentPriceEur).toFixed(2)),
      lots,
    });
  }

  // Fallback for live positions that don't yet have matching historical BUY orders
  for (const p of posRows) {
    if (p.quantity <= 1e-6) continue;
    const isinUpper = p.isin.toUpperCase();
    if (seenIsins.has(isinUpper)) continue;
    const at = (p.asset_type === "STOCK" || p.asset_type === "BOND_ETF" ? p.asset_type : "ETF") as AssetType;
    const country = getPtCountryFromIsin(p.isin);
    const fallbackDate = (p.updated_at || new Date().toISOString()).slice(0, 10);
    groups.push({
      isin: p.isin,
      t212Ticker: p.t212_ticker,
      yahooSymbol: p.yahoo_symbol,
      name: p.name,
      assetType: at,
      countryIso2: country.iso2,
      countryCodePt: country.codePt,
      countryNamePt: country.namePt,
      totalQty: Number(p.quantity.toFixed(6)),
      avgCostEur: Number(p.avg_cost_eur.toFixed(4)),
      currentPriceEur: Number(p.current_price_eur.toFixed(4)),
      marketValueEur: Number((p.quantity * p.current_price_eur).toFixed(2)),
      lots: [
        {
          lotId: `pos-fallback-${p.isin}`,
          isin: p.isin,
          t212Ticker: p.t212_ticker,
          yahooSymbol: p.yahoo_symbol,
          name: p.name,
          assetType: at,
          countryIso2: country.iso2,
          countryCodePt: country.codePt,
          countryNamePt: country.namePt,
          acquiredAt: `${fallbackDate}T12:00:00Z`,
          acquiredDateStr: fallbackDate,
          remainingQty: Number(p.quantity.toFixed(6)),
          unitCostEur: Number(p.avg_cost_eur.toFixed(6)),
          unitBuyFeeEur: 0,
        },
      ],
    });
  }

  groups.sort((a, b) => b.marketValueEur - a.marketValueEur);
  return {
    dataSource: effectiveSource,
    holdings: groups,
  };
}
