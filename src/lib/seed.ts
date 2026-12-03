import type { DatabaseSync } from "node:sqlite";

interface SeedInstrument {
  t212Ticker: string;
  isin: string;
  yahooSymbol: string;
  name: string;
  assetType: "ETF" | "STOCK" | "BOND_ETF";
  distribution: "Acc" | "Dist";
  currency: string;
  ter: number | null;
  sector: string;
  region: string;
  currentPriceEur: number;
  prevCloseEur: number;
}

export const KNOWN_UCITS_CATALOG: SeedInstrument[] = [
  {
    t212Ticker: "VWCEd_EQ",
    isin: "IE00BK5BQT80",
    yahooSymbol: "VWCE.DE",
    name: "Vanguard FTSE All-World UCITS ETF (Acc)",
    assetType: "ETF",
    distribution: "Acc",
    currency: "EUR",
    ter: 0.22,
    sector: "Broad Market",
    region: "Global",
    currentPriceEur: 138.45,
    prevCloseEur: 137.12,
  },
  {
    t212Ticker: "VUAAd_EQ",
    isin: "IE00BFMXXD54",
    yahooSymbol: "VUAA.DE",
    name: "Vanguard S&P 500 UCITS ETF (Acc)",
    assetType: "ETF",
    distribution: "Acc",
    currency: "EUR",
    ter: 0.07,
    sector: "Broad Market",
    region: "North America",
    currentPriceEur: 112.8,
    prevCloseEur: 111.55,
  },
  {
    t212Ticker: "QDVEd_EQ",
    isin: "IE00B3WJKG14",
    yahooSymbol: "QDVE.DE",
    name: "iShares S&P 500 Information Technology UCITS ETF",
    assetType: "ETF",
    distribution: "Acc",
    currency: "EUR",
    ter: 0.15,
    sector: "Technology",
    region: "North America",
    currentPriceEur: 34.62,
    prevCloseEur: 33.94,
  },
  {
    t212Ticker: "IUSNd_EQ",
    isin: "IE00BF4RFH31",
    yahooSymbol: "IUSN.DE",
    name: "iShares MSCI World Small Cap UCITS ETF",
    assetType: "ETF",
    distribution: "Acc",
    currency: "EUR",
    ter: 0.35,
    sector: "Small Cap Blend",
    region: "Global",
    currentPriceEur: 8.18,
    prevCloseEur: 8.11,
  },
  {
    t212Ticker: "VHYLa_EQ",
    isin: "IE00B8GKDB10",
    yahooSymbol: "VHYL.AS",
    name: "Vanguard FTSE All-World High Dividend Yield UCITS ETF",
    assetType: "ETF",
    distribution: "Dist",
    currency: "EUR",
    ter: 0.29,
    sector: "Dividend Value",
    region: "Global",
    currentPriceEur: 67.35,
    prevCloseEur: 67.08,
  },
  {
    t212Ticker: "EUNAd_EQ",
    isin: "IE00BDBRDM35",
    yahooSymbol: "EUNA.DE",
    name: "iShares Core Global Aggregate Bond UCITS ETF EUR-H",
    assetType: "BOND_ETF",
    distribution: "Acc",
    currency: "EUR",
    ter: 0.1,
    sector: "Fixed Income",
    region: "Global",
    currentPriceEur: 4.86,
    prevCloseEur: 4.89,
  },
  {
    t212Ticker: "ASMLa_EQ",
    isin: "NL0010273215",
    yahooSymbol: "ASML.AS",
    name: "ASML Holding N.V.",
    assetType: "STOCK",
    distribution: "Dist",
    currency: "EUR",
    ter: null,
    sector: "Technology",
    region: "Europe",
    currentPriceEur: 742.5,
    prevCloseEur: 728.4,
  },
  {
    t212Ticker: "MSFT_US_EQ",
    isin: "US5949181045",
    yahooSymbol: "MSFT",
    name: "Microsoft Corporation",
    assetType: "STOCK",
    distribution: "Dist",
    currency: "USD",
    ter: null,
    sector: "Technology",
    region: "North America",
    currentPriceEur: 418.2,
    prevCloseEur: 414.1,
  },
  {
    t212Ticker: "NVDA_US_EQ",
    isin: "US67066G1040",
    yahooSymbol: "NVDA",
    name: "NVIDIA Corporation",
    assetType: "STOCK",
    distribution: "Dist",
    currency: "USD",
    ter: null,
    sector: "Technology",
    region: "North America",
    currentPriceEur: 132.9,
    prevCloseEur: 129.15,
  },
  {
    t212Ticker: "MCp_EQ",
    isin: "FR0000121014",
    yahooSymbol: "MC.PA",
    name: "LVMH Moët Hennessy Louis Vuitton SE",
    assetType: "STOCK",
    distribution: "Dist",
    currency: "EUR",
    ter: null,
    sector: "Consumer Cyclical",
    region: "Europe",
    currentPriceEur: 618.4,
    prevCloseEur: 627.8,
  },
  {
    t212Ticker: "DBMFEd_EQ",
    isin: "LU2951555403",
    yahooSymbol: "DBMFE.DE",
    name: "iMGP DBi Managed Futures Fund R EUR UCITS ETF (Acc)",
    assetType: "ETF",
    distribution: "Acc",
    currency: "EUR",
    ter: 0.75,
    sector: "Managed Futures",
    region: "Global",
    currentPriceEur: 26.4,
    prevCloseEur: 26.32,
  },
  {
    t212Ticker: "C47Bd_EQ",
    isin: "IE000UWJUW87",
    yahooSymbol: "C47B.DE",
    name: "KRC Cat Bond UCITS ETF (Acc)",
    assetType: "BOND_ETF",
    distribution: "Acc",
    currency: "EUR",
    ter: 0.69,
    sector: "Catastrophe Bonds",
    region: "Global",
    currentPriceEur: 10.45,
    prevCloseEur: 10.44,
  },
  {
    t212Ticker: "XEONd_EQ",
    isin: "LU0290358497",
    yahooSymbol: "XEON.DE",
    name: "Xtrackers II EUR Overnight Rate Swap UCITS ETF 1C (Acc)",
    assetType: "BOND_ETF",
    distribution: "Acc",
    currency: "EUR",
    ter: 0.1,
    sector: "Money Market",
    region: "Europe",
    currentPriceEur: 146.2,
    prevCloseEur: 146.18,
  },
  {
    t212Ticker: "XDEMd_EQ",
    isin: "IE00BL25JP72",
    yahooSymbol: "XDEM.DE",
    name: "Xtrackers MSCI World Momentum UCITS ETF 1C (Acc)",
    assetType: "ETF",
    distribution: "Acc",
    currency: "EUR",
    ter: 0.25,
    sector: "Factor Momentum",
    region: "Global",
    currentPriceEur: 74.8,
    prevCloseEur: 74.2,
  },
  {
    t212Ticker: "AVWSd_EQ",
    isin: "IE0003R87OG3",
    yahooSymbol: "AVWS.DE",
    name: "Avantis Global Small Cap Value UCITS ETF (Acc)",
    assetType: "ETF",
    distribution: "Acc",
    currency: "EUR",
    ter: 0.39,
    sector: "Small Cap Value",
    region: "Global",
    currentPriceEur: 22.15,
    prevCloseEur: 22.05,
  },
  {
    t212Ticker: "XDWHd_EQ",
    isin: "IE00BM67HK77",
    yahooSymbol: "XDWH.DE",
    name: "Xtrackers MSCI World Health Care UCITS ETF 1C (Acc)",
    assetType: "ETF",
    distribution: "Acc",
    currency: "EUR",
    ter: 0.25,
    sector: "Health Care",
    region: "Global",
    currentPriceEur: 55.3,
    prevCloseEur: 55.1,
  },
];

interface SeedOrder {
  id: string;
  action: "BUY" | "SELL";
  executedAt: string;
  isin: string;
  t212Ticker: string;
  name: string;
  quantity: number;
  priceNative: number;
  currency: string;
  fxRate: number;
  totalEur: number;
  feeEur: number;
  notes?: string;
}

const DEMO_ORDERS: SeedOrder[] = [
  // --- MSFT (includes >= 8 years lot for 30% Portugal IRS exclusion!) ---
  {
    id: "demo-ord-01",
    action: "BUY",
    executedAt: "2017-06-15T14:30:00Z",
    isin: "US5949181045",
    t212Ticker: "MSFT_US_EQ",
    name: "Microsoft Corporation",
    quantity: 12,
    priceNative: 70.2,
    currency: "USD",
    fxRate: 1.12,
    totalEur: 752.14,
    feeEur: 1.13,
    notes: "Long-term core lot (>8y)",
  },
  {
    id: "demo-ord-02",
    action: "BUY",
    executedAt: "2022-11-10T15:05:00Z",
    isin: "US5949181045",
    t212Ticker: "MSFT_US_EQ",
    name: "Microsoft Corporation",
    quantity: 6,
    priceNative: 241.5,
    currency: "USD",
    fxRate: 1.02,
    totalEur: 1420.59,
    feeEur: 2.13,
  },
  {
    id: "demo-ord-03",
    action: "SELL",
    executedAt: "2026-03-18T15:10:00Z",
    isin: "US5949181045",
    t212Ticker: "MSFT_US_EQ",
    name: "Microsoft Corporation",
    quantity: 5,
    priceNative: 432.0,
    currency: "USD",
    fxRate: 1.08,
    totalEur: 2000.0,
    feeEur: 3.0,
    notes: "Trim >=8y lot (30% exclusion)",
  },

  // --- VWCE.DE (core ETF, includes >= 5 years lot for 20% exclusion!) ---
  {
    id: "demo-ord-04",
    action: "BUY",
    executedAt: "2020-04-20T09:15:00Z",
    isin: "IE00BK5BQT80",
    t212Ticker: "VWCEd_EQ",
    name: "Vanguard FTSE All-World UCITS ETF (Acc)",
    quantity: 120,
    priceNative: 71.4,
    currency: "EUR",
    fxRate: 1,
    totalEur: 8568.0,
    feeEur: 0,
  },
  {
    id: "demo-ord-05",
    action: "BUY",
    executedAt: "2022-03-14T10:00:00Z",
    isin: "IE00BK5BQT80",
    t212Ticker: "VWCEd_EQ",
    name: "Vanguard FTSE All-World UCITS ETF (Acc)",
    quantity: 95,
    priceNative: 96.8,
    currency: "EUR",
    fxRate: 1,
    totalEur: 9196.0,
    feeEur: 0,
  },
  {
    id: "demo-ord-06",
    action: "BUY",
    executedAt: "2024-09-09T11:20:00Z",
    isin: "IE00BK5BQT80",
    t212Ticker: "VWCEd_EQ",
    name: "Vanguard FTSE All-World UCITS ETF (Acc)",
    quantity: 80,
    priceNative: 121.5,
    currency: "EUR",
    fxRate: 1,
    totalEur: 9720.0,
    feeEur: 0,
  },
  {
    id: "demo-ord-07",
    action: "SELL",
    executedAt: "2025-07-14T13:45:00Z",
    isin: "IE00BK5BQT80",
    t212Ticker: "VWCEd_EQ",
    name: "Vanguard FTSE All-World UCITS ETF (Acc)",
    quantity: 25,
    priceNative: 129.4,
    currency: "EUR",
    fxRate: 1,
    totalEur: 3235.0,
    feeEur: 0,
    notes: "2025 rebalance (>5y lot)",
  },
  {
    id: "demo-ord-08",
    action: "SELL",
    executedAt: "2026-05-12T10:30:00Z",
    isin: "IE00BK5BQT80",
    t212Ticker: "VWCEd_EQ",
    name: "Vanguard FTSE All-World UCITS ETF (Acc)",
    quantity: 35,
    priceNative: 136.8,
    currency: "EUR",
    fxRate: 1,
    totalEur: 4788.0,
    feeEur: 0,
    notes: "2026 partial harvest (>=5y <8y lot, 20% exclusion)",
  },

  // --- VUAA.DE (S&P 500 Acc ETF, includes >2y & <5y lot for 10% exclusion) ---
  {
    id: "demo-ord-09",
    action: "BUY",
    executedAt: "2023-02-14T10:10:00Z",
    isin: "IE00BFMXXD54",
    t212Ticker: "VUAAd_EQ",
    name: "Vanguard S&P 500 UCITS ETF (Acc)",
    quantity: 140,
    priceNative: 74.2,
    currency: "EUR",
    fxRate: 1,
    totalEur: 10388.0,
    feeEur: 0,
  },
  {
    id: "demo-ord-10",
    action: "BUY",
    executedAt: "2024-06-18T09:40:00Z",
    isin: "IE00BFMXXD54",
    t212Ticker: "VUAAd_EQ",
    name: "Vanguard S&P 500 UCITS ETF (Acc)",
    quantity: 65,
    priceNative: 96.4,
    currency: "EUR",
    fxRate: 1,
    totalEur: 6266.0,
    feeEur: 0,
  },
  {
    id: "demo-ord-11",
    action: "SELL",
    executedAt: "2026-04-09T11:15:00Z",
    isin: "IE00BFMXXD54",
    t212Ticker: "VUAAd_EQ",
    name: "Vanguard S&P 500 UCITS ETF (Acc)",
    quantity: 30,
    priceNative: 109.5,
    currency: "EUR",
    fxRate: 1,
    totalEur: 3285.0,
    feeEur: 0,
    notes: ">2y <5y lot (10% exclusion)",
  },

  // --- QDVE.DE (Tech UCITS ETF, >2y <5y lot) ---
  {
    id: "demo-ord-12",
    action: "BUY",
    executedAt: "2023-05-08T11:00:00Z",
    isin: "IE00B3WJKG14",
    t212Ticker: "QDVEd_EQ",
    name: "iShares S&P 500 Information Technology UCITS ETF",
    quantity: 310,
    priceNative: 20.6,
    currency: "EUR",
    fxRate: 1,
    totalEur: 6386.0,
    feeEur: 0,
  },
  {
    id: "demo-ord-13",
    action: "SELL",
    executedAt: "2025-10-22T14:00:00Z",
    isin: "IE00B3WJKG14",
    t212Ticker: "QDVEd_EQ",
    name: "iShares S&P 500 Information Technology UCITS ETF",
    quantity: 60,
    priceNative: 31.8,
    currency: "EUR",
    fxRate: 1,
    totalEur: 1908.0,
    feeEur: 0,
  },

  // --- IUSN.DE (World Small Cap Acc, <=2y & >=365d lot) ---
  {
    id: "demo-ord-14",
    action: "BUY",
    executedAt: "2024-11-12T10:25:00Z",
    isin: "IE00BF4RFH31",
    t212Ticker: "IUSNd_EQ",
    name: "iShares MSCI World Small Cap UCITS ETF",
    quantity: 950,
    priceNative: 7.12,
    currency: "EUR",
    fxRate: 1,
    totalEur: 6764.0,
    feeEur: 0,
  },
  {
    id: "demo-ord-15",
    action: "SELL",
    executedAt: "2026-02-19T12:10:00Z",
    isin: "IE00BF4RFH31",
    t212Ticker: "IUSNd_EQ",
    name: "iShares MSCI World Small Cap UCITS ETF",
    quantity: 150,
    priceNative: 7.98,
    currency: "EUR",
    fxRate: 1,
    totalEur: 1197.0,
    feeEur: 0,
    notes: "15 months holding (<=2y, >=365d, 0% exclusion)",
  },

  // --- VHYL.AS (High Dividend Yield Dist ETF) ---
  {
    id: "demo-ord-16",
    action: "BUY",
    executedAt: "2022-08-22T09:30:00Z",
    isin: "IE00B8GKDB10",
    t212Ticker: "VHYLa_EQ",
    name: "Vanguard FTSE All-World High Dividend Yield UCITS ETF",
    quantity: 115,
    priceNative: 55.4,
    currency: "EUR",
    fxRate: 1,
    totalEur: 6371.0,
    feeEur: 0,
  },

  // --- EUNA.DE (Global Aggregate Bond EUR-H Acc, slightly underwater for TLH) ---
  {
    id: "demo-ord-17",
    action: "BUY",
    executedAt: "2024-02-05T10:05:00Z",
    isin: "IE00BDBRDM35",
    t212Ticker: "EUNAd_EQ",
    name: "iShares Core Global Aggregate Bond UCITS ETF EUR-H",
    quantity: 1450,
    priceNative: 5.04,
    currency: "EUR",
    fxRate: 1,
    totalEur: 7308.0,
    feeEur: 0,
  },

  // --- ASML.AS (Netherlands stock, >2y <5y) ---
  {
    id: "demo-ord-18",
    action: "BUY",
    executedAt: "2023-07-19T09:50:00Z",
    isin: "NL0010273215",
    t212Ticker: "ASMLa_EQ",
    name: "ASML Holding N.V.",
    quantity: 8,
    priceNative: 634.0,
    currency: "EUR",
    fxRate: 1,
    totalEur: 5072.0,
    feeEur: 0,
  },
  {
    id: "demo-ord-19",
    action: "SELL",
    executedAt: "2026-08-14T11:20:00Z",
    isin: "NL0010273215",
    t212Ticker: "ASMLa_EQ",
    name: "ASML Holding N.V.",
    quantity: 2,
    priceNative: 765.0,
    currency: "EUR",
    fxRate: 1,
    totalEur: 1530.0,
    feeEur: 0,
  },

  // --- NVDA (US stock, < 365 days lot triggering mandatory englobamento warning!) ---
  {
    id: "demo-ord-20",
    action: "BUY",
    executedAt: "2025-11-28T15:35:00Z",
    isin: "US67066G1040",
    t212Ticker: "NVDA_US_EQ",
    name: "NVIDIA Corporation",
    quantity: 45,
    priceNative: 112.4,
    currency: "USD",
    fxRate: 1.07,
    totalEur: 4727.1,
    feeEur: 7.09,
  },
  {
    id: "demo-ord-21",
    action: "SELL",
    executedAt: "2026-06-22T16:10:00Z",
    isin: "US67066G1040",
    t212Ticker: "NVDA_US_EQ",
    name: "NVIDIA Corporation",
    quantity: 15,
    priceNative: 141.6,
    currency: "USD",
    fxRate: 1.09,
    totalEur: 1948.62,
    feeEur: 2.92,
    notes: "Short-term <365d sale (englobamento alert)",
  },

  // --- LVMH MC.PA (France stock, underwater for Tax-Loss Harvesting Helper!) ---
  {
    id: "demo-ord-22",
    action: "BUY",
    executedAt: "2024-04-11T10:15:00Z",
    isin: "FR0000121014",
    t212Ticker: "MCp_EQ",
    name: "LVMH Moët Hennessy Louis Vuitton SE",
    quantity: 7,
    priceNative: 724.0,
    currency: "EUR",
    fxRate: 1,
    totalEur: 5068.0,
    feeEur: 15.2,
  },
];

const DEMO_DIVIDENDS = [
  // 2026 dividends across IE (372), US (840), NL (528), FR (250)
  {
    id: "demo-div-26-1",
    paidAt: "2026-03-27T08:00:00Z",
    isin: "IE00B8GKDB10",
    t212Ticker: "VHYLa_EQ",
    name: "Vanguard FTSE All-World High Dividend Yield UCITS ETF",
    quantity: 115,
    grossEur: 62.1,
    withholdingTaxEur: 0,
    netEur: 62.1,
    currency: "EUR",
    countryCode: "372",
  },
  {
    id: "demo-div-26-2",
    paidAt: "2026-06-26T08:00:00Z",
    isin: "IE00B8GKDB10",
    t212Ticker: "VHYLa_EQ",
    name: "Vanguard FTSE All-World High Dividend Yield UCITS ETF",
    quantity: 115,
    grossEur: 94.3,
    withholdingTaxEur: 0,
    netEur: 94.3,
    currency: "EUR",
    countryCode: "372",
  },
  {
    id: "demo-div-26-3",
    paidAt: "2026-09-25T08:00:00Z",
    isin: "IE00B8GKDB10",
    t212Ticker: "VHYLa_EQ",
    name: "Vanguard FTSE All-World High Dividend Yield UCITS ETF",
    quantity: 115,
    grossEur: 71.88,
    withholdingTaxEur: 0,
    netEur: 71.88,
    currency: "EUR",
    countryCode: "372",
  },
  {
    id: "demo-div-26-4",
    paidAt: "2026-03-12T14:00:00Z",
    isin: "US5949181045",
    t212Ticker: "MSFT_US_EQ",
    name: "Microsoft Corporation",
    quantity: 18,
    grossEur: 13.86,
    withholdingTaxEur: 2.08,
    netEur: 11.78,
    currency: "USD",
    countryCode: "840",
  },
  {
    id: "demo-div-26-5",
    paidAt: "2026-06-11T14:00:00Z",
    isin: "US5949181045",
    t212Ticker: "MSFT_US_EQ",
    name: "Microsoft Corporation",
    quantity: 13,
    grossEur: 10.01,
    withholdingTaxEur: 1.5,
    netEur: 8.51,
    currency: "USD",
    countryCode: "840",
  },
  {
    id: "demo-div-26-6",
    paidAt: "2026-09-10T14:00:00Z",
    isin: "US5949181045",
    t212Ticker: "MSFT_US_EQ",
    name: "Microsoft Corporation",
    quantity: 13,
    grossEur: 10.92,
    withholdingTaxEur: 1.64,
    netEur: 9.28,
    currency: "USD",
    countryCode: "840",
  },
  {
    id: "demo-div-26-7",
    paidAt: "2026-05-06T09:00:00Z",
    isin: "NL0010273215",
    t212Ticker: "ASMLa_EQ",
    name: "ASML Holding N.V.",
    quantity: 8,
    grossEur: 27.2,
    withholdingTaxEur: 4.08,
    netEur: 23.12,
    currency: "EUR",
    countryCode: "528",
  },
  {
    id: "demo-div-26-8",
    paidAt: "2026-08-07T09:00:00Z",
    isin: "NL0010273215",
    t212Ticker: "ASMLa_EQ",
    name: "ASML Holding N.V.",
    quantity: 8,
    grossEur: 12.16,
    withholdingTaxEur: 1.82,
    netEur: 10.34,
    currency: "EUR",
    countryCode: "528",
  },
  {
    id: "demo-div-26-9",
    paidAt: "2026-04-28T09:00:00Z",
    isin: "FR0000121014",
    t212Ticker: "MCp_EQ",
    name: "LVMH Moët Hennessy Louis Vuitton SE",
    quantity: 7,
    grossEur: 52.5,
    withholdingTaxEur: 13.13,
    netEur: 39.37,
    currency: "EUR",
    countryCode: "250",
  },

  // 2025 dividends
  {
    id: "demo-div-25-1",
    paidAt: "2025-06-25T08:00:00Z",
    isin: "IE00B8GKDB10",
    t212Ticker: "VHYLa_EQ",
    name: "Vanguard FTSE All-World High Dividend Yield UCITS ETF",
    quantity: 115,
    grossEur: 88.55,
    withholdingTaxEur: 0,
    netEur: 88.55,
    currency: "EUR",
    countryCode: "372",
  },
  {
    id: "demo-div-25-2",
    paidAt: "2025-12-23T08:00:00Z",
    isin: "IE00B8GKDB10",
    t212Ticker: "VHYLa_EQ",
    name: "Vanguard FTSE All-World High Dividend Yield UCITS ETF",
    quantity: 115,
    grossEur: 69.0,
    withholdingTaxEur: 0,
    netEur: 69.0,
    currency: "EUR",
    countryCode: "372",
  },
  {
    id: "demo-div-25-3",
    paidAt: "2025-09-11T14:00:00Z",
    isin: "US5949181045",
    t212Ticker: "MSFT_US_EQ",
    name: "Microsoft Corporation",
    quantity: 18,
    grossEur: 13.32,
    withholdingTaxEur: 2.0,
    netEur: 11.32,
    currency: "USD",
    countryCode: "840",
  },
  {
    id: "demo-div-25-4",
    paidAt: "2025-05-07T09:00:00Z",
    isin: "NL0010273215",
    t212Ticker: "ASMLa_EQ",
    name: "ASML Holding N.V.",
    quantity: 8,
    grossEur: 25.6,
    withholdingTaxEur: 3.84,
    netEur: 21.76,
    currency: "EUR",
    countryCode: "528",
  },
  {
    id: "demo-div-25-5",
    paidAt: "2025-04-24T09:00:00Z",
    isin: "FR0000121014",
    t212Ticker: "MCp_EQ",
    name: "LVMH Moët Hennessy Louis Vuitton SE",
    quantity: 7,
    grossEur: 52.5,
    withholdingTaxEur: 13.13,
    netEur: 39.37,
    currency: "EUR",
    countryCode: "250",
  },
];

const DEMO_CASH_INTEREST = [
  {
    id: "demo-int-26-1",
    paidAt: "2026-03-31T23:55:00Z",
    grossEur: 28.45,
    withholdingTaxEur: 0,
    netEur: 28.45,
    currency: "EUR",
    countryCode: "196", // Cyprus (Trading 212 Markets Ltd)
    description: "Interest on uninvested EUR cash (Q1 2026)",
  },
  {
    id: "demo-int-26-2",
    paidAt: "2026-06-30T23:55:00Z",
    grossEur: 31.12,
    withholdingTaxEur: 0,
    netEur: 31.12,
    currency: "EUR",
    countryCode: "196",
    description: "Interest on uninvested EUR cash (Q2 2026)",
  },
  {
    id: "demo-int-26-3",
    paidAt: "2026-09-30T23:55:00Z",
    grossEur: 29.88,
    withholdingTaxEur: 0,
    netEur: 29.88,
    currency: "EUR",
    countryCode: "196",
    description: "Interest on uninvested EUR cash (Q3 2026)",
  },
  {
    id: "demo-int-25-1",
    paidAt: "2025-12-31T23:55:00Z",
    grossEur: 96.4,
    withholdingTaxEur: 0,
    netEur: 96.4,
    currency: "EUR",
    countryCode: "196",
    description: "Interest on uninvested EUR cash (FY 2025)",
  },
];

const DEMO_WATCHLIST = [
  {
    yahooSymbol: "VWCE.DE",
    name: "Vanguard FTSE All-World UCITS ETF",
    isin: "IE00BK5BQT80",
    assetType: "ETF",
  },
  {
    yahooSymbol: "SXRV.DE",
    name: "iShares NASDAQ 100 UCITS ETF (Acc)",
    isin: "IE00B53SZB19",
    assetType: "ETF",
  },
  {
    yahooSymbol: "EUNL.DE",
    name: "iShares Core MSCI World UCITS ETF",
    isin: "IE00B4L5Y983",
    assetType: "ETF",
  },
  {
    yahooSymbol: "AAPL",
    name: "Apple Inc.",
    isin: "US0378331005",
    assetType: "STOCK",
  },
  {
    yahooSymbol: "SAP.DE",
    name: "SAP SE",
    isin: "DE0007164600",
    assetType: "STOCK",
  },
  {
    yahooSymbol: "NOVO-B.CO",
    name: "Novo Nordisk A/S",
    isin: "DK0062498333",
    assetType: "STOCK",
  },
];

export function seedDemoDatabase(db: DatabaseSync): void {
  const now = new Date().toISOString();

  // 1. Instruments metadata
  const insertInstrument = db.prepare(`
    INSERT OR REPLACE INTO instruments (
      t212_ticker, isin, yahoo_symbol, name, asset_type, distribution, currency, ter, sector, region, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const inst of KNOWN_UCITS_CATALOG) {
    insertInstrument.run(
      inst.t212Ticker,
      inst.isin,
      inst.yahooSymbol,
      inst.name,
      inst.assetType,
      inst.distribution,
      inst.currency,
      inst.ter,
      inst.sector,
      inst.region,
      now
    );
  }

  // 2. Orders
  const insertOrder = db.prepare(`
    INSERT OR REPLACE INTO orders (
      id, source, action, executed_at, isin, t212_ticker, name, quantity, price_native, currency, fx_rate, total_eur, fee_eur, tax_eur, notes
    ) VALUES (?, 'demo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);

  for (const ord of DEMO_ORDERS) {
    insertOrder.run(
      ord.id,
      ord.action,
      ord.executedAt,
      ord.isin,
      ord.t212Ticker,
      ord.name,
      ord.quantity,
      ord.priceNative,
      ord.currency,
      ord.fxRate,
      ord.totalEur,
      ord.feeEur,
      ord.notes ?? null
    );
  }

  // 3. Reconstruct open positions from DEMO_ORDERS via FIFO so positions and tax history match 100%
  type Lot = { qty: number; unitCostEur: number };
  const openLots = new Map<string, Lot[]>();

  const sortedOrders = [...DEMO_ORDERS].sort((a, b) =>
    a.executedAt.localeCompare(b.executedAt)
  );

  for (const ord of sortedOrders) {
    const lots = openLots.get(ord.isin) ?? [];
    if (ord.action === "BUY") {
      lots.push({
        qty: ord.quantity,
        unitCostEur: (ord.totalEur + ord.feeEur) / ord.quantity,
      });
    } else {
      let remaining = ord.quantity;
      while (remaining > 1e-9 && lots.length > 0) {
        const lot = lots[0];
        if (lot.qty <= remaining + 1e-9) {
          remaining -= lot.qty;
          lots.shift();
        } else {
          lot.qty -= remaining;
          remaining = 0;
        }
      }
    }
    openLots.set(ord.isin, lots);
  }

  const insertPosition = db.prepare(`
    INSERT OR REPLACE INTO positions (
      id, source, t212_ticker, yahoo_symbol, isin, name, asset_type, distribution, currency, ter, sector, region, quantity, avg_cost_eur, current_price_eur, prev_close_eur, fx_rate, updated_at
    ) VALUES (?, 'demo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const inst of KNOWN_UCITS_CATALOG) {
    const lots = openLots.get(inst.isin) ?? [];
    const totalQty = lots.reduce((sum, l) => sum + l.qty, 0);
    if (totalQty <= 1e-6) continue;
    const totalCost = lots.reduce((sum, l) => sum + l.qty * l.unitCostEur, 0);
    const avgCostEur = totalCost / totalQty;

    insertPosition.run(
      `demo-pos-${inst.isin}`,
      inst.t212Ticker,
      inst.yahooSymbol,
      inst.isin,
      inst.name,
      inst.assetType,
      inst.distribution,
      inst.currency,
      inst.ter,
      inst.sector,
      inst.region,
      Number(totalQty.toFixed(6)),
      Number(avgCostEur.toFixed(4)),
      inst.currentPriceEur,
      inst.prevCloseEur,
      inst.currency === "USD" ? 1.08 : 1,
      now
    );
  }

  // 4. Dividends
  const insertDividend = db.prepare(`
    INSERT OR REPLACE INTO dividends (
      id, source, paid_at, isin, t212_ticker, name, quantity, gross_eur, withholding_tax_eur, net_eur, currency, country_code
    ) VALUES (?, 'demo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const div of DEMO_DIVIDENDS) {
    insertDividend.run(
      div.id,
      div.paidAt,
      div.isin,
      div.t212Ticker,
      div.name,
      div.quantity,
      div.grossEur,
      div.withholdingTaxEur,
      div.netEur,
      div.currency,
      div.countryCode
    );
  }

  // 4b. Cash Interest (Quadro 8 E21)
  const insertInterest = db.prepare(`
    INSERT OR REPLACE INTO cash_interest (
      id, source, paid_at, gross_eur, withholding_tax_eur, net_eur, currency, country_code, description
    ) VALUES (?, 'demo', ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const item of DEMO_CASH_INTEREST) {
    insertInterest.run(
      item.id,
      item.paidAt,
      item.grossEur,
      item.withholdingTaxEur,
      item.netEur,
      item.currency,
      item.countryCode,
      item.description
    );
  }

  // 5. Watchlist
  const insertWatch = db.prepare(`
    INSERT OR IGNORE INTO watchlist (yahoo_symbol, name, isin, asset_type, added_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  for (const w of DEMO_WATCHLIST) {
    insertWatch.run(w.yahooSymbol, w.name, w.isin, w.assetType, now);
  }

  // 6. Meta
  const upsertMeta = db.prepare(`
    INSERT INTO app_meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  upsertMeta.run("seeded", "true");
  upsertMeta.run("data_source", "demo");
  upsertMeta.run("free_cash_eur", "3842.50");
  upsertMeta.run("last_sync_at", now);
}
