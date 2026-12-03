import { GoogleGenAI } from "@google/genai";
import type { PortugalIrsSimulation } from "./pt-irs-simulator";
import type {
  CashflowAnalytics,
  CashflowCategory,
  DcaPlanResult,
  DistributionPolicy,
  ExtractedWeightItem,
  FundDocType,
  FundDocumentRecord,
  FundamentalsData,
  PortfolioBriefMetrics,
  PortfolioRiskXRay,
  PortfolioSnapshot,
  PortugalFilingBlueprint,
  PortugalTaxReport,
  WhatIfSellResult,
} from "./types";

export type ModelTier = "fast" | "deep";

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function getGeminiModelName(tier: ModelTier): string {
  if (tier === "deep") {
    return process.env.GEMINI_MODEL_DEEP?.trim() || "gemini-4-carbon";
  }
  return process.env.GEMINI_MODEL_FAST?.trim() || "gemini-4-neon";
}

export function getGeminiDisplayLabel(tier: ModelTier): string {
  return tier === "deep" ? "Gemini 4 Carbon (Deep)" : "Gemini 4 Neon (Fast)";
}

function getClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

export const AI_DISCLAIMER =
  "Research & educational analysis only — not regulated financial, investment, or tax advice. Verify all metrics independently before making investment decisions.";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export async function runPortfolioAnalystChat(params: {
  messages: ChatTurn[];
  modelTier: ModelTier;
  portfolio: PortfolioSnapshot;
}): Promise<{
  reply: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}> {
  const modelUsed = getGeminiModelName(params.modelTier);
  const modelLabel = getGeminiDisplayLabel(params.modelTier);
  const client = getClient();

  const p = params.portfolio;
  const holdingsLines = p.positions
    .map(
      (h) =>
        `- ${h.yahooSymbol} (${h.name}) | ISIN: ${h.isin} | Type: ${h.assetType} (${h.distribution}) | Currency: ${h.currency} | TER: ${h.ter !== null ? `${h.ter}%` : "N/A"} | Sector: ${h.sector} | Region: ${h.region} | Value: €${h.marketValueEur.toFixed(2)} | Weight: ${h.weightPct.toFixed(2)}% | Unrealized P&L: €${h.unrealizedPnlEur.toFixed(2)} (${h.unrealizedPnlPct.toFixed(2)}%)`
    )
    .join("\n");

  const systemPrompt = `You are a senior European portfolio & UCITS ETF analyst advising a EUR-denominated Trading 212 investor based in Portugal.
Use the live portfolio context below strictly as your ground truth. Always cite concrete figures (EUR amounts, weights %, TERs, ISINs, currencies) from the portfolio.
Keep responses crisp, structured with clear markdown headings and bullet points, and actionable without giving personalized regulated financial advice.
Note Portugal UCITS nuances when relevant (e.g., Accumulating UCITS ETFs avoid annual dividend tax drag in Portugal compared to Distributing ETFs; Irish-domiciled IE ISINs benefit from 15% US dividend treaty withholding at fund level).

PORTFOLIO SNAPSHOT (${p.dataSource.toUpperCase()} MODE):
- Total Portfolio Value: €${p.kpis.totalValueEur.toFixed(2)} (Positions: €${p.kpis.positionsValueEur.toFixed(2)} + Free Cash: €${p.kpis.freeCashEur.toFixed(2)})
- Total Invested Cost: €${p.kpis.investedEur.toFixed(2)}
- Unrealized P&L: €${p.kpis.unrealizedPnlEur.toFixed(2)} (${p.kpis.unrealizedPnlPct.toFixed(2)}%)
- Portfolio Weighted TER: ${p.kpis.weightedTerPct.toFixed(3)}%

HOLDINGS:
${holdingsLines}

ALLOCATION BY ASSET TYPE:
${p.allocations.byAssetType.map((a) => `- ${a.name}: ${a.weightPct}% (€${a.valueEur})`).join("\n")}

ALLOCATION BY SECTOR:
${p.allocations.bySector.map((a) => `- ${a.name}: ${a.weightPct}% (€${a.valueEur})`).join("\n")}

ALLOCATION BY REGION:
${p.allocations.byRegion.map((a) => `- ${a.name}: ${a.weightPct}% (€${a.valueEur})`).join("\n")}

CURRENCY EXPOSURE (LISTING):
${p.allocations.byCurrency.map((a) => `- ${a.name}: ${a.weightPct}% (€${a.valueEur})`).join("\n")}`;

  if (!client) {
    return {
      reply: buildOfflinePortfolioAnalysis(params.messages[params.messages.length - 1]?.content || "", p),
      modelUsed,
      modelLabel,
      configured: false,
    };
  }

  const contents = params.messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  try {
    const response = await client.models.generateContent({
      model: modelUsed,
      contents,
      config: {
        systemInstruction: systemPrompt,
        temperature: params.modelTier === "deep" ? 0.35 : 0.45,
      },
    });
    const text = response.text?.trim() || "No response returned by Gemini.";
    return { reply: text, modelUsed, modelLabel, configured: true };
  } catch (err) {
    return {
      reply: `> **Gemini API Error (${modelUsed}):** ${(err as Error).message}\n\nVerify \`GEMINI_API_KEY\` and model names (\`GEMINI_MODEL_FAST\`, \`GEMINI_MODEL_DEEP\`) in \`.env.local\`. Below is a local quantitative snapshot of your portfolio:\n\n${buildOfflinePortfolioAnalysis(params.messages[params.messages.length - 1]?.content || "", p)}`,
      modelUsed,
      modelLabel,
      configured: true,
    };
  }
}

function buildOfflinePortfolioAnalysis(userPrompt: string, p: PortfolioSnapshot): string {
  const top3 = p.positions.slice(0, 3);
  const top3Weight = top3.reduce((s, h) => s + h.weightPct, 0);
  const etfs = p.positions.filter((h) => h.assetType !== "STOCK");
  const etfWeight = etfs.reduce((s, h) => s + h.weightPct, 0);
  const distEtfs = etfs.filter((h) => h.distribution === "Dist");
  const techPositions = p.positions.filter((h) => h.sector.toLowerCase().includes("tech"));
  const techWeight = techPositions.reduce((s, h) => s + h.weightPct, 0);

  return `> **Local Preview Mode** — Add \`GEMINI_API_KEY\` to \`.env.local\` to unlock live **Gemini 4 Neon** and **Gemini 4 Carbon** reasoning. Here is an automated quantitative summary grounded in your current portfolio for: *"${userPrompt.slice(0, 120)}"*

### 1. Portfolio Snapshot & Concentration
- **Total Value:** €${p.kpis.totalValueEur.toLocaleString("en-IE", { minimumFractionDigits: 2 })} across **${p.positions.length} positions** + €${p.kpis.freeCashEur.toLocaleString("en-IE", { minimumFractionDigits: 2 })} free cash (${((p.kpis.freeCashEur / Math.max(1, p.kpis.totalValueEur)) * 100).toFixed(1)}%).
- **Top 3 Holdings Weight:** **${top3Weight.toFixed(1)}%** (${top3.map((h) => `${h.yahooSymbol} ${h.weightPct.toFixed(1)}%`).join(", ")}).
- **Direct Technology Tilt:** **${techWeight.toFixed(1)}%** in explicitly tech-classified holdings (${techPositions.map((h) => h.yahooSymbol).join(", ") || "None"}), plus embedded Big Tech weights inside global/US ETFs (VWCE / VUAA).

### 2. UCITS ETF Structure & Fee Audit
- **ETF Allocation:** **${etfWeight.toFixed(1)}%** of invested holdings across ${etfs.length} ETFs, with a portfolio-wide weighted TER of **${p.kpis.weightedTerPct.toFixed(3)}%** (~€${((p.kpis.positionsValueEur * p.kpis.weightedTerPct) / 100).toFixed(2)}/year estimated ongoing fee drag).
- **Accumulating vs. Distributing:** ${distEtfs.length > 0 ? `${distEtfs.map((e) => e.yahooSymbol).join(", ")} distribute dividends (taxable annually in Portugal under Anexo J Quadro 8), whereas accumulating UCITS ETFs compound tax-deferred until disposal.` : "Your ETFs are accumulating, maximizing tax deferral in Portugal."}
- **Potential Overlap:** If holding broad World (\`VWCE.DE\`), S&P 500 (\`VUAA.DE\`), and US Tech (\`QDVE.DE\`) alongside individual US megacaps (\`MSFT\`, \`NVDA\`), top US tech names carry compounded look-through weight.

### 3. Currency & Rebalancing Observations
- **Listing Currency Split:** ${p.allocations.byCurrency.map((c) => `${c.name} ${c.weightPct}%`).join(" · ")}. Note that EUR-traded unhedged equity ETFs (VWCE, VUAA, QDVE) still carry ~60–100% underlying **USD** economic exposure.
- **Cash Deployment:** €${p.kpis.freeCashEur.toFixed(2)} free cash can rebalance under-target diversifiers (e.g., Fixed Income or ex-US equities) without triggering capital gains taxes.`;
}

export async function generateFundamentalThesis(params: {
  fundamentals: FundamentalsData;
  modelTier: ModelTier;
}): Promise<{
  thesis: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}> {
  const modelUsed = getGeminiModelName(params.modelTier);
  const modelLabel = getGeminiDisplayLabel(params.modelTier);
  const client = getClient();
  const f = params.fundamentals;

  const isEtf = f.quoteType === "ETF" || f.quoteType === "MUTUALFUND";

  const prompt = `Produce a structured, institutional-grade long-term investment research memo for ${f.name} (${f.symbol}, ${f.quoteType}, Currency: ${f.currency}, Price: ${f.price}).

QUANTITATIVE SNAPSHOT:
- Exchange: ${f.exchange} | Sector: ${f.sector ?? "N/A"} | Industry/Category: ${f.industry ?? f.category ?? "N/A"}
- 52-Week Range: ${f.fiftyTwoWeekLow ?? "N/A"} – ${f.fiftyTwoWeekHigh ?? "N/A"} | Market Cap: ${f.marketCap ?? "N/A"}
- Valuation: Trailing P/E=${f.valuation.trailingPE ?? "N/A"}, Forward P/E=${f.valuation.forwardPE ?? "N/A"}, PEG=${f.valuation.pegRatio ?? "N/A"}, EV/EBITDA=${f.valuation.evToEbitda ?? "N/A"}, P/B=${f.valuation.priceToBook ?? "N/A"}
- Growth: Revenue=${f.growth.revenueGrowthPct ?? "N/A"}%, Earnings=${f.growth.earningsGrowthPct ?? "N/A"}%
- Profitability: Gross Margin=${f.profitability.grossMarginPct ?? "N/A"}%, Operating Margin=${f.profitability.operatingMarginPct ?? "N/A"}%, Net Margin=${f.profitability.profitMarginPct ?? "N/A"}%, ROE=${f.profitability.roePct ?? "N/A"}%
- Balance Sheet: Debt/Equity=${f.balanceSheet.debtToEquity ?? "N/A"}, Cash=${f.balanceSheet.totalCash ?? "N/A"}, Debt=${f.balanceSheet.totalDebt ?? "N/A"}, FCF=${f.balanceSheet.freeCashflow ?? "N/A"}
- Dividends: Yield=${f.dividends.dividendYieldPct ?? "N/A"}%, Payout Ratio=${f.dividends.payoutRatioPct ?? "N/A"}%
${
  f.etfMetrics
    ? `- ETF Metrics: TER=${f.etfMetrics.expenseRatioPct ?? "N/A"}%, AUM=${f.etfMetrics.totalAssets ?? "N/A"}, Fund Family=${f.etfMetrics.fundFamily ?? "N/A"}, 3Y Return=${f.etfMetrics.threeYearReturnPct ?? "N/A"}%, 5Y Return=${f.etfMetrics.fiveYearReturnPct ?? "N/A"}%, Top Holdings=${f.etfMetrics.topHoldings.map((h) => `${h.symbol} (${h.weightPct}%)`).join(", ")}`
    : ""
}
- Profile: ${f.description ?? "N/A"}

Format your memo strictly with these 5 concise markdown sections:
1. **${isEtf ? "Index Methodology & Structural Edge" : "Business Moat & Competitive Advantage"}**
2. **Bull Case (3–5 Year Horizon)**
3. **Bear Case & Structural Headwinds**
4. **Key Risks & European/EUR Investor Considerations** (FX, UCITS domicile/WHT if applicable)
5. **Valuation Sanity Check** (grounded in the actual multiples above)`;

  if (!client) {
    return {
      thesis: buildOfflineThesis(f),
      modelUsed,
      modelLabel,
      configured: false,
    };
  }

  try {
    const response = await client.models.generateContent({
      model: modelUsed,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        temperature: params.modelTier === "deep" ? 0.35 : 0.45,
      },
    });
    return {
      thesis: response.text?.trim() || "No thesis returned by Gemini.",
      modelUsed,
      modelLabel,
      configured: true,
    };
  } catch (err) {
    return {
      thesis: `> **Gemini API Error (${modelUsed}):** ${(err as Error).message}\n\n${buildOfflineThesis(f)}`,
      modelUsed,
      modelLabel,
      configured: true,
    };
  }
}

function buildOfflineThesis(f: FundamentalsData): string {
  const isEtf = Boolean(f.etfMetrics);
  return `> **Local Preview Mode** — Set \`GEMINI_API_KEY\` in \`.env.local\` to generate live **Gemini 4 Neon / Carbon** theses. Quantitative summary for **${f.name} (${f.symbol})**:

### 1. ${isEtf ? "Index Methodology & Structural Edge" : "Business Moat & Positioning"}
${
  isEtf
    ? `- Broad, rules-based UCITS vehicle (${f.etfMetrics?.fundFamily || "Institutional Issuer"}) offering low-cost diversification at a **${f.etfMetrics?.expenseRatioPct ?? "—"}%** TER.\n- Eliminates single-issuer blowup risk while maintaining high secondary market liquidity on ${f.exchange}.`
    : `- Operates in **${f.sector || "Global Equities"}** (${f.industry || "Core Industry"}) with a gross margin of **${f.profitability.grossMarginPct ?? "—"}%** and operating margin of **${f.profitability.operatingMarginPct ?? "—"}%**.`
}

### 2. Bull Case (3–5 Year Horizon)
- ${isEtf ? "Compounding global earnings growth combined with ultra-low fee drag and disciplined rebalancing." : `Sustained revenue expansion (${f.growth.revenueGrowthPct ?? "—"}% YoY) and strong return on equity (${f.profitability.roePct ?? "—"}%) support long-term intrinsic value compounding.`}
- Current price (**${f.price} ${f.currency}**) sits relative to its 52-week range of **${f.fiftyTwoWeekLow ?? "—"} – ${f.fiftyTwoWeekHigh ?? "—"}**.

### 3. Bear Case
- Multiple compression risk if interest rates remain elevated or earnings momentum slows.
- ${isEtf ? "Market-cap weighting increases concentration in top mega-cap constituents during late-cycle rallies." : `Valuation multiples (Trailing P/E ${f.valuation.trailingPE ?? "—"}x, Forward P/E ${f.valuation.forwardPE ?? "—"}x) leave limited margin of safety if growth decelerates.`}

### 4. Key Risks for EUR / Portugal Investors
- **FX Exposure:** Even EUR-listed ETFs hold underlying USD/global assets unless explicitly EUR-hedged.
- **Tax Efficiency:** In Portugal, holding securities **>2 / >=5 / >=8 years** unlocks **10% / 20% / 30%** capital gains exclusion under IRS Anexo J; accumulating UCITS ETFs avoid annual 28% dividend tax drag.

### 5. Valuation Sanity Check
- Trailing P/E: **${f.valuation.trailingPE ?? "N/A"}x** | Forward P/E: **${f.valuation.forwardPE ?? "N/A"}x** | EV/EBITDA: **${f.valuation.evToEbitda ?? "N/A"}x** | Dividend Yield: **${f.dividends.dividendYieldPct ?? "0"}%**.`;
}

// ============================================================================
// Feature 1: Smart Monthly DCA & Rebalance Planner Memo
// ============================================================================

export async function generateDcaPlanReview(params: {
  plan: DcaPlanResult;
  portfolio: PortfolioSnapshot;
  documents?: FundDocumentRecord[];
  modelTier: ModelTier;
}): Promise<{
  memo: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}> {
  const modelUsed = getGeminiModelName(params.modelTier);
  const modelLabel = getGeminiDisplayLabel(params.modelTier);
  const client = getClient();
  const { plan, portfolio, documents = [] } = params;

  const docContext =
    documents.length > 0
      ? documents
          .slice(0, 8)
          .map(
            (d) =>
              `- ${d.matchedSymbol || d.isin || d.fundName} (${d.docType}): TER=${d.terPct ?? "N/A"}%, Domicile=${d.domicile ?? "N/A"}, Dist=${d.distributionPolicy ?? "N/A"}, AssetClass=${d.assetClass ?? "N/A"}, SRI=${d.sriRiskScore ?? "N/A"}/7`
          )
          .join("\n")
      : "None uploaded yet.";

  const rowsText = plan.rows
    .map(
      (r) =>
        `- ${r.symbol} (${r.name}): Current €${r.currentValueEur.toFixed(2)} (${r.currentWeightPct.toFixed(2)}%) -> Target ${r.targetWeightPct.toFixed(2)}% | Buy-Only Order: €${r.buyAmountEur.toFixed(2)}${r.estimatedShares !== null ? ` (~${r.estimatedShares.toFixed(4)} sh)` : ""} | Projected: ${r.projectedWeightPct.toFixed(2)}% (Drift ${r.driftBeforePct >= 0 ? "+" : ""}${r.driftBeforePct.toFixed(2)}% -> ${r.driftAfterPct >= 0 ? "+" : ""}${r.driftAfterPct.toFixed(2)}%)`
    )
    .join("\n");

  const prompt = `You are a quantitative European portfolio & UCITS ETF allocation coach advising a Portugal-based EUR Trading 212 investor.
Review the EXACT, already-computed buy-only DCA & rebalance plan below. NEVER invent or alter EUR numbers — cite the exact figures provided.

DCA PLAN SUMMARY:
- Monthly Contribution: €${plan.monthlyContributionEur.toFixed(2)} | Include Free Cash: ${plan.includeFreeCash ? `Yes (€${plan.freeCashEur.toFixed(2)})` : "No"} | Total Deployable Cash: €${plan.deployableCashEur.toFixed(2)}
- Current Portfolio: €${plan.currentPortfolioValueEur.toFixed(2)} -> Projected: €${plan.projectedPortfolioValueEur.toFixed(2)}
- Portfolio Drift (Half-L1): ${plan.totalDriftBeforePct.toFixed(2)}% -> ${plan.totalDriftAfterPct.toFixed(2)}% (Reduction: -${plan.driftReductionPct.toFixed(2)}%)
- Sell Volume Avoided (vs Full Rebalance): €${plan.sellVolumeAvoidedEur.toFixed(2)} (€0 realized Portugal IRS capital gains tax!)
- Estimated Months to Zero Drift (constant prices): ${plan.estimatedMonthsToZeroDrift === null ? "N/A (0%-target holding or €0 monthly)" : `${plan.estimatedMonthsToZeroDrift} month(s)`}
- Weighted Portfolio TER: ${portfolio.kpis.weightedTerPct.toFixed(3)}%

ASSET-BY-ASSET BUY-ONLY PLAN:
${rowsText}

UPLOADED KID / FACTSHEET METADATA:
${docContext}

Write a crisp, high-signal markdown memo with strictly 4 short sections:
1. **Execution Summary (Buy-Only Tax Efficiency)** — Confirm the exact buy orders and explain why avoiding €${plan.sellVolumeAvoidedEur.toFixed(2)} in sells preserves Portugal IRS long-term holding clocks (Art. 43.º n.º 5 CIRS 10%/20%/30% exclusions) and triggers €0 capital gains tax.
2. **Target Mix & Diversification Check** — Comment on the balance between growth equities, diversifiers/alternatives, and currency/FX exposure (especially EUR investor nuances).
3. **Drift & Cadence Outlook** — Interpret the before/after drift and timeline to zero drift.
4. **Watch-Outs** — Flag any high TER, single-position concentration, missing target balance, or UCITS distribution drag.`;

  if (!client) {
    return {
      memo: buildOfflineDcaMemo(plan),
      modelUsed,
      modelLabel,
      configured: false,
    };
  }

  try {
    const response = await client.models.generateContent({
      model: modelUsed,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        temperature: params.modelTier === "deep" ? 0.3 : 0.4,
      },
    });
    return {
      memo: response.text?.trim() || buildOfflineDcaMemo(plan),
      modelUsed,
      modelLabel,
      configured: true,
    };
  } catch (err) {
    return {
      memo: `> **Gemini API Error (${modelUsed}):** ${(err as Error).message}\n\n${buildOfflineDcaMemo(plan)}`,
      modelUsed,
      modelLabel,
      configured: true,
    };
  }
}

function buildOfflineDcaMemo(plan: DcaPlanResult): string {
  const buys = plan.rows.filter((r) => r.buyAmountEur > 0);
  return `> **Local Quantitative Summary** — Configure \`GEMINI_API_KEY\` in \`.env.local\` for live Gemini commentary.

### 1. Execution Summary (Buy-Only Tax Efficiency)
- Deploying **€${plan.deployableCashEur.toFixed(2)}** across **${buys.length} underweight asset(s)**: ${buys.map((b) => `**${b.symbol}** (€${b.buyAmountEur.toFixed(2)})`).join(", ") || "None"}.
- By rebalancing exclusively through new cash inflows, you avoid **€${plan.sellVolumeAvoidedEur.toFixed(2)}** in sells — keeping realized Portugal IRS capital gains at **€0.00** and preserving existing FIFO holding clocks.

### 2. Drift & Cadence Outlook
- Portfolio drift improves from **${plan.totalDriftBeforePct.toFixed(2)}%** to **${plan.totalDriftAfterPct.toFixed(2)}%** (${plan.driftReductionPct > 0 ? `-${plan.driftReductionPct.toFixed(2)} pp` : "unchanged"}).
- At **€${plan.monthlyContributionEur.toFixed(2)}/month** (holding prices constant), estimated time to reach zero drift without selling is **${plan.estimatedMonthsToZeroDrift === null ? "N/A" : `${plan.estimatedMonthsToZeroDrift} month(s)`}**.`;
}

// ============================================================================
// Feature 2: UCITS Factsheet / PRIIPs KID Native Multimodal PDF Extractor
// ============================================================================

export interface ExtractedFundDocumentPayload {
  fundName: string;
  docType: FundDocType;
  isin: string | null;
  issuer: string | null;
  domicile: string | null;
  terPct: number | null;
  distributionPolicy: DistributionPolicy | null;
  replicationMethod: string | null;
  currency: string | null;
  assetClass: string | null;
  benchmark: string | null;
  sriRiskScore: number | null;
  recommendedHoldingYears: number | null;
  topHoldings: ExtractedWeightItem[];
  sectorWeights: ExtractedWeightItem[];
  regionWeights: ExtractedWeightItem[];
  keyRisks: string[];
  summaryMd: string;
}

function sanitizeWeightList(raw: unknown, maxItems = 10): ExtractedWeightItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ExtractedWeightItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const weight = Number(rec.weightPct ?? rec.weight ?? NaN);
    if (name && Number.isFinite(weight) && weight >= 0 && weight <= 100) {
      out.push({ name: name.slice(0, 80), weightPct: Number(weight.toFixed(2)) });
    }
    if (out.length >= maxItems) break;
  }
  return out;
}

function parseCleanString(val: unknown, maxLen = 120): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed.toLowerCase() === "null" || trimmed.toLowerCase() === "n/a") return null;
  return trimmed.slice(0, maxLen);
}

function parseCleanNumber(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Number(n.toFixed(4));
}

export async function extractFundDocumentFromPdf(params: {
  pdfBuffer: Buffer;
  fileName: string;
  symbolHint?: string | null;
  modelTier: ModelTier;
}): Promise<{
  extracted: ExtractedFundDocumentPayload;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}> {
  const modelUsed = getGeminiModelName(params.modelTier);
  const modelLabel = getGeminiDisplayLabel(params.modelTier);
  const client = getClient();

  if (!client) {
    return {
      extracted: {
        fundName: params.symbolHint || params.fileName.replace(/\.pdf$/i, ""),
        docType: "KID",
        isin: null,
        issuer: null,
        domicile: null,
        terPct: null,
        distributionPolicy: null,
        replicationMethod: null,
        currency: "EUR",
        assetClass: null,
        benchmark: null,
        sriRiskScore: null,
        recommendedHoldingYears: null,
        topHoldings: [],
        sectorWeights: [],
        regionWeights: [],
        keyRisks: ["GEMINI_API_KEY is not configured — PDF multimodal extraction requires a live Gemini API key."],
        summaryMd:
          "> **Local Preview Mode** — Set `GEMINI_API_KEY` in `.env.local` to enable Gemini native PDF extraction for UCITS PRIIPs KIDs and factsheets.",
      },
      modelUsed,
      modelLabel,
      configured: false,
    };
  }

  const extractionPrompt = `Extract structured metadata from this financial PDF (typically a UCITS ETF PRIIPs KID, factsheet, KIID, or broker document).
${params.symbolHint ? `User symbol hint: ${params.symbolHint}` : ""}
Return STRICT JSON matching this exact schema (use null if a field is not stated in the PDF; NEVER guess or hallucinate numbers):
{
  "fundName": "string (official fund/instrument name)",
  "docType": "KID" | "FACTSHEET" | "BROKER_DOC" | "OTHER",
  "isin": "string | null (12-character ISIN e.g. IE00BK5BQT80)",
  "issuer": "string | null (e.g. Vanguard, iShares, Amundi, iMGP, King Ridge)",
  "domicile": "string | null (e.g. Ireland, Luxembourg, France)",
  "terPct": "number | null (Ongoing charges / TER as a percentage number, e.g. 0.22 for 0.22%, NOT 0.0022)",
  "distributionPolicy": "Acc" | "Dist" | null,
  "replicationMethod": "string | null (e.g. Physical Full, Physical Optimized, Synthetic Swap, Active)",
  "currency": "string | null (base/share class currency e.g. EUR, USD)",
  "assetClass": "string | null (e.g. Global Equities, Managed Futures, Catastrophe Bonds, Fixed Income)",
  "benchmark": "string | null (tracked index or strategy benchmark)",
  "sriRiskScore": "integer 1..7 | null (PRIIPs Summary Risk Indicator)",
  "recommendedHoldingYears": "integer | null (PRIIPs Recommended Holding Period in years)",
  "topHoldings": [{ "name": "string", "weightPct": 4.2 }],
  "sectorWeights": [{ "name": "string", "weightPct": 24.5 }],
  "regionWeights": [{ "name": "string", "weightPct": 60.1 }],
  "keyRisks": ["string (up to 5 concise bullet strings of material risks stated in the document)"],
  "summaryMd": "string (concise 3-5 bullet markdown briefing for a Portugal EUR investor summarizing strategy, fee structure, UCITS tax/domicile takeaways, and main risks)"
}`;

  const response = await client.models.generateContent({
    model: modelUsed,
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: "application/pdf",
              data: params.pdfBuffer.toString("base64"),
            },
          },
          { text: extractionPrompt },
        ],
      },
    ],
    config: {
      temperature: 0.1,
      responseMimeType: "application/json",
    },
  });

  const rawText = response.text?.trim() || "{}";
  const cleanedJson = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(cleanedJson) as Record<string, unknown>;
  } catch {
    throw new Error("Gemini returned non-JSON output while extracting PDF metadata.");
  }

  const rawDocType = String(parsed.docType || "KID").toUpperCase();
  const docType: FundDocType =
    rawDocType === "FACTSHEET" || rawDocType === "BROKER_DOC" || rawDocType === "OTHER"
      ? rawDocType
      : "KID";

  const rawDist = String(parsed.distributionPolicy || "").toLowerCase();
  const distributionPolicy: DistributionPolicy | null =
    rawDist.startsWith("acc") || rawDist.includes("accumulat") || rawDist.includes("capitalis")
      ? "Acc"
      : rawDist.startsWith("dist") || rawDist.includes("inc")
        ? "Dist"
        : null;

  const isinRaw = parseCleanString(parsed.isin, 16);
  const isin = isinRaw && /^[A-Z]{2}[A-Z0-9]{10}$/i.test(isinRaw) ? isinRaw.toUpperCase() : null;

  const keyRisks = Array.isArray(parsed.keyRisks)
    ? parsed.keyRisks
        .filter((r): r is string => typeof r === "string" && r.trim().length > 0)
        .map((r) => r.trim().slice(0, 260))
        .slice(0, 6)
    : [];

  const extracted: ExtractedFundDocumentPayload = {
    fundName:
      parseCleanString(parsed.fundName, 160) ||
      params.symbolHint ||
      params.fileName.replace(/\.pdf$/i, ""),
    docType,
    isin,
    issuer: parseCleanString(parsed.issuer, 100),
    domicile: parseCleanString(parsed.domicile, 60),
    terPct: parseCleanNumber(parsed.terPct, 0, 10),
    distributionPolicy,
    replicationMethod: parseCleanString(parsed.replicationMethod, 80),
    currency: parseCleanString(parsed.currency, 10)?.toUpperCase() ?? null,
    assetClass: parseCleanString(parsed.assetClass, 80),
    benchmark: parseCleanString(parsed.benchmark, 160),
    sriRiskScore: (() => {
      const sri = parseCleanNumber(parsed.sriRiskScore, 1, 7);
      return sri !== null ? Math.round(sri) : null;
    })(),
    recommendedHoldingYears: (() => {
      const yrs = parseCleanNumber(parsed.recommendedHoldingYears, 1, 50);
      return yrs !== null ? Math.round(yrs) : null;
    })(),
    topHoldings: sanitizeWeightList(parsed.topHoldings, 10),
    sectorWeights: sanitizeWeightList(parsed.sectorWeights, 10),
    regionWeights: sanitizeWeightList(parsed.regionWeights, 10),
    keyRisks,
    summaryMd:
      (typeof parsed.summaryMd === "string" && parsed.summaryMd.trim()) ||
      `Extracted structured metadata for **${parseCleanString(parsed.fundName, 120) || params.fileName}**.`,
  };

  return {
    extracted,
    modelUsed,
    modelLabel,
    configured: true,
  };
}

// ============================================================================
// Feature 3: Modelo 3 / Anexo J Filing Walkthrough Assistant
// ============================================================================

export async function runPortugalFilingAssistant(params: {
  report: PortugalTaxReport;
  simulation: PortugalIrsSimulation;
  blueprint: PortugalFilingBlueprint;
  messages: ChatTurn[];
  modelTier: ModelTier;
}): Promise<{
  reply: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}> {
  const modelUsed = getGeminiModelName(params.modelTier);
  const modelLabel = getGeminiDisplayLabel(params.modelTier);
  const client = getClient();
  const { report, simulation, blueprint } = params;
  const best = simulation.bestStrategy;

  const compactContext = {
    taxYear: report.taxYear,
    filingWindow: blueprint.filingWindowLabel,
    requiredAnnexes: blueprint.requiredAnnexes,
    options: report.options,
    summary: {
      totalDisposals: report.summary.totalDisposals,
      totalSaleProceedsEur: report.summary.totalSaleProceedsEur,
      totalAcquisitionCostEur: report.summary.totalAcquisitionCostEur,
      totalAdjustedAcquisitionCostEur: report.summary.totalAdjustedAcquisitionCostEur,
      totalExpensesEur: report.summary.totalExpensesEur,
      totalRawCapitalGainEur: report.summary.totalRawCapitalGainEur,
      totalExcludedGainEur: report.summary.totalExcludedGainEur,
      totalTaxableCapitalGainEur: report.summary.totalTaxableCapitalGainEur,
      blacklistedTaxableCapitalGainEur: report.summary.blacklistedTaxableCapitalGainEur,
      hasShortTermEnglobamentoRisk: report.summary.hasShortTermEnglobamentoRisk,
      hasArt50StockAdjustment: report.summary.hasArt50StockAdjustment,
      hasBlacklistedJurisdiction: report.summary.hasBlacklistedJurisdiction,
      portariaCitation: report.summary.portariaCitation,
      totalDividendsGrossEur: report.summary.totalDividendsGrossEur,
      totalDividendsWhtEur: report.summary.totalDividendsWhtEur,
      totalInterestGrossEur: report.summary.totalInterestGrossEur,
      totalAnexoGDisposals: report.summary.totalAnexoGDisposals,
    },
    simulation: {
      otherAnnualIncomeEur: simulation.baseIncomeEur,
      scheduleYear: simulation.schedule.yearLabel,
      scheduleCitation: simulation.schedule.citation,
      topBracketThresholdEur: simulation.schedule.topBracketThresholdEur,
      mandatoryShortTermAggregation: simulation.mandatoryShortTermTriggered,
      recommendedEnglobarCatG: best.englobarCatG,
      recommendedEnglobarCatE: best.englobarCatE,
      recommendedStrategyLabel: best.label,
      recommendedInvestmentTaxEur: best.totalNetTaxEur,
      autonomousTotalTaxEur: simulation.allAutonomousBaseline.totalNetTaxEur,
      creditableForeignWhtEur: best.whtCreditEur,
      excessNonCreditableWhtEur: best.excessNonCreditableWhtEur,
      lossCarryForwardEligible: simulation.hasLossCarryForwardOption,
    },
    quadro8Dividends: report.quadro8ByCountry.map((r) => ({
      code: r.codigoRendimento,
      country: `${r.countryCodePt} (${r.countryNamePt})`,
      grossEur: r.grossEur,
      whtEur: r.withholdingTaxEur,
      treatyCapPct: r.treatyDividendMaxPct,
    })),
    quadro8Interest: (report.quadro8InterestByCountry ?? []).map((r) => ({
      code: r.codigoRendimento,
      country: `${r.countryCodePt} (${r.countryNamePt})`,
      grossEur: r.grossEur,
      whtEur: r.withholdingTaxEur,
    })),
    quadro92ASample: report.quadro92A.slice(0, 15).map((r) => ({
      isin: r.isin,
      code: r.codigoRendimento,
      sourceCountry: `${r.countryCodePt} (${r.countryNamePt})`,
      counterpartyCountry: r.counterpartyCountryCodePt,
      acqDate: r.acquisitionDate,
      saleDate: r.saleDate,
      acqEurOriginal: r.acquisitionValueEur,
      saleEur: r.saleValueEur,
      expensesEur: r.expensesEur,
      holdingDays: r.holdingDays,
      exclusionPct: r.exclusionRatePct,
      taxableEur: r.taxableGainLossEur,
      shortTermUnder365d: r.shortTermEnglobamentoFlag,
      blacklisted: Boolean(r.isBlacklistedJurisdiction),
    })),
    warnings: report.warnings ?? [],
  };

  const systemPrompt = `You are a meticulous Portugal IRS (Modelo 3 / Anexo J / Anexo G) filing preparation assistant helping a Portuguese resident Trading 212 investor fill out Portal das Finanças.

STRICT LEGAL & ACCURACY RULES:
1. NEVER alter, round differently, or re-calculate any EUR figure — always quote the EXACT figures from the verified JSON below.
2. ALWAYS remind the user to enter ORIGINAL UNADJUSTED acquisition values (Valor de Aquisição) in Portal das Finanças — the AT automatically applies Art. 50.º monetary devaluation coefficients (eligible corporate shares >24m only; ETFs/OICs excluded) and Art. 43.º n.º 5 holding-period exclusions (10%/20%/30% symmetrically on gains & losses).
3. Respect independent Category G (Quadro 9.2) vs Category E (Quadro 8) englobamento options, Art. 72.º n.º 14 mandatory short-term (<365d) englobamento at the top bracket threshold, Art. 81.º bilateral CDT WHT credit caps, Art. 55.º n.º 1 al. d) 5-year capital loss carry-forward, and Quadro 11 foreign bank account IBAN verification.
4. Reply in clear English (using exact official Portuguese Portal das Finanças field names like "Anexo J", "Quadro 9.2A", "Valor de Aquisição", "País da Contraparte", "Englobamento") unless the user asks in Portuguese — if the user writes in Portuguese, answer in European Portuguese.
5. End with a concise 1-line reminder that this is preparation assistance and final filing should be confirmed with a Contabilista Certificado or Autoridade Tributária (AT).

VERIFIED TAX RETURN DATA (GROUND TRUTH):
${JSON.stringify(compactContext, null, 2)}`;

  if (!client) {
    return {
      reply: buildOfflineFilingWalkthrough(report, simulation, blueprint),
      modelUsed,
      modelLabel,
      configured: false,
    };
  }

  const contents = params.messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  try {
    const response = await client.models.generateContent({
      model: modelUsed,
      contents,
      config: {
        systemInstruction: systemPrompt,
        temperature: params.modelTier === "deep" ? 0.2 : 0.25,
      },
    });
    return {
      reply: response.text?.trim() || buildOfflineFilingWalkthrough(report, simulation, blueprint),
      modelUsed,
      modelLabel,
      configured: true,
    };
  } catch (err) {
    return {
      reply: `> **Gemini API Error (${modelUsed}):** ${(err as Error).message}\n\n${buildOfflineFilingWalkthrough(report, simulation, blueprint)}`,
      modelUsed,
      modelLabel,
      configured: true,
    };
  }
}

function buildOfflineFilingWalkthrough(
  report: PortugalTaxReport,
  simulation: PortugalIrsSimulation,
  blueprint: PortugalFilingBlueprint
): string {
  return `> **Local Deterministic Filing Guide** — Add \`GEMINI_API_KEY\` in \`.env.local\` for interactive Gemini Q&A.

### Modelo 3 (${report.taxYear}) — Portal das Finanças Walkthrough
- **Filing Window:** ${blueprint.filingWindowLabel}
- **Annexes Needed:** ${blueprint.requiredAnnexes.join(" + ")}
- **Category G (Quadro 9.2A):** **${report.quadro92A.length}** foreign FIFO disposal(s) | Original Acq. Cost: **€${report.summary.totalAcquisitionCostEur.toFixed(2)}** | Sale Proceeds: **€${report.summary.totalSaleProceedsEur.toFixed(2)}** | Taxable Gain/Loss: **€${report.summary.totalTaxableCapitalGainEur.toFixed(2)}** | Recommended: **${blueprint.recommendedCatGAction}**
- **Category E (Quadro 8):** Dividends gross **€${report.summary.totalDividendsGrossEur.toFixed(2)}** (WHT **€${report.summary.totalDividendsWhtEur.toFixed(2)}**) | Interest gross **€${(report.summary.totalInterestGrossEur ?? 0).toFixed(2)}** | Recommended: **${blueprint.recommendedCatEAction}**
- **Estimated Optimal Investment Tax:** **€${simulation.bestStrategy.totalNetTaxEur.toFixed(2)}** (${simulation.bestStrategy.label})

*Preparation guidance only — always enter original unadjusted acquisition values on Portal das Finanças and confirm with a Contabilista Certificado before submitting.*`;
}

// ============================================================================
// Feature 4: Tax-Aware "What-If Sell" Simulator Verdict
// ============================================================================

export async function reviewWhatIfSell(params: {
  simulation: WhatIfSellResult;
  modelTier: ModelTier;
}): Promise<{
  memo: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}> {
  const modelUsed = getGeminiModelName(params.modelTier);
  const modelLabel = getGeminiDisplayLabel(params.modelTier);
  const client = getClient();
  const s = params.simulation;

  const compactPayload = {
    asset: `${s.yahooSymbol} (${s.name})`,
    isin: s.isin,
    assetType: s.assetType,
    saleDate: s.saleDateStr,
    salePriceEur: s.salePriceEur,
    qtySold: s.totalQtySold,
    availableQty: s.availableQty,
    proceedsEur: s.totalProceedsEur,
    originalCostEur: s.totalOriginalCostEur,
    adjustedCostEur: s.totalAdjustedCostEur,
    grossGainLossEur: s.totalGrossGainLossEur,
    excludedArt43Eur: s.totalExcludedEur,
    taxableGainLossEur: s.totalTaxableGainLossEur,
    taxRatePct: s.taxRatePct,
    estimatedTaxEur: s.estimatedTaxEur,
    effectiveTaxRateOnGainPct: s.effectiveTaxRateOnGainPct,
    netCashAfterTaxEur: s.netCashAfterTaxEur,
    hasShortTermRisk: s.hasShortTermRisk,
    hasBlacklistedJurisdiction: s.hasBlacklistedJurisdiction,
    hasArt50Adjustment: s.hasArt50Adjustment,
    matchedLotsCount: s.matchedLots.length,
    matchedLotsSample: s.matchedLots.slice(0, 8).map((l) => ({
      acqDate: l.acquiredDateStr,
      qty: l.matchedQty,
      days: l.holdingDays,
      exclPct: l.exclusionRatePct,
      grossGainEur: l.grossGainLossEur,
      taxEur: l.estimatedTaxEur,
      shortTerm: l.shortTermEnglobamentoFlag,
    })),
    waitAlerts: s.waitAlerts.slice(0, 4),
  };

  const prompt = `You are a Portugal-focused tax-aware portfolio strategist reviewing a hypothetical FIFO disposal on Trading 212.

STRICT RULES:
- Quote ONLY the exact EUR amounts, dates, days, and tax percentages from the verified JSON below. Never recalculate or invent numbers.
- Do not give regulated tax or financial advice; frame as structured trade-off analysis.

Provide 4 crisp markdown sections:
1. **FIFO Tax Impact Summary** (gross gain/loss, Art. 43.º n.º 5 exclusion, estimated tax, net cash kept)
2. **Wait-Clock Trade-Off** (if waitAlerts exist, highlight exact days to wait & EUR tax saved vs market risk; if none, confirm no imminent cliff)
3. **Portugal IRS Watchouts** (<365d mandatory englobamento if top bracket, Art. 50.º stock-only eligibility, or loss harvesting offset if negative)
4. **Execution Alternatives** (e.g. partial sale of oldest lots only, waiting for cliff date, or using buy-only DCA instead of trimming)

SIMULATION JSON:
${JSON.stringify(compactPayload, null, 2)}`;

  if (!client) {
    return {
      memo: buildOfflineWhatIfMemo(s),
      modelUsed,
      modelLabel,
      configured: false,
    };
  }

  try {
    const response = await client.models.generateContent({
      model: modelUsed,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { temperature: params.modelTier === "deep" ? 0.25 : 0.35 },
    });
    return {
      memo: response.text?.trim() || buildOfflineWhatIfMemo(s),
      modelUsed,
      modelLabel,
      configured: true,
    };
  } catch (err) {
    return {
      memo: `> **Gemini API Error (${modelUsed}):** ${(err as Error).message}\n\n${buildOfflineWhatIfMemo(s)}`,
      modelUsed,
      modelLabel,
      configured: true,
    };
  }
}

function buildOfflineWhatIfMemo(s: WhatIfSellResult): string {
  const alertLine = s.bestWaitAlert
    ? `Waiting **${s.bestWaitAlert.daysToWait} days** until **${s.bestWaitAlert.targetDateStr}** (${s.bestWaitAlert.milestoneLabel}) could save an estimated **€${s.bestWaitAlert.estimatedTaxSavedEur.toFixed(2)}** at today's price.`
    : "No imminent Art. 43.º holding-period cliff is triggered on the matched lots within the next 3 years.";

  return `> **Local Quantitative Verdict** — Set \`GEMINI_API_KEY\` in \`.env.local\` for live Gemini reasoning.

### 1. FIFO Tax Impact Summary
- Selling **${s.totalQtySold}** units of **${s.yahooSymbol}** on **${s.saleDateStr}** at **€${s.salePriceEur.toFixed(2)}** generates **€${s.totalProceedsEur.toFixed(2)}** proceeds across **${s.matchedLots.length}** FIFO lot(s).
- Gross gain/loss: **€${s.totalGrossGainLossEur.toFixed(2)}** · Art. 43.º exclusion: **€${s.totalExcludedEur.toFixed(2)}** · Taxable: **€${s.totalTaxableGainLossEur.toFixed(2)}**.
- Estimated tax (${s.taxRatePct}%): **€${s.estimatedTaxEur.toFixed(2)}** (effective **${s.effectiveTaxRateOnGainPct}%** on gain) · Net cash kept: **€${s.netCashAfterTaxEur.toFixed(2)}**.

### 2. Wait-Clock Trade-Off
- ${alertLine}

### 3. Portugal IRS Watchouts
- ${s.hasShortTermRisk ? "**Short-term (<365d) flag active:** If total taxable income exceeds the top IRS bracket threshold, Art. 72.º n.º 14 mandates englobamento." : "All matched lots are held >= 365 days (no mandatory short-term englobamento risk)."}

*Estimation only — verify with a Contabilista Certificado before executing tax-sensitive disposals.*`;
}

// ============================================================================
// Feature 5: Portfolio Overlap, Correlation & Hidden Risk X-Ray
// ============================================================================

export async function generateRiskXRayMemo(params: {
  xray: PortfolioRiskXRay;
  modelTier: ModelTier;
}): Promise<{
  memo: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}> {
  const modelUsed = getGeminiModelName(params.modelTier);
  const modelLabel = getGeminiDisplayLabel(params.modelTier);
  const client = getClient();
  const x = params.xray;

  const prompt = `You are an institutional multi-asset risk analyst reviewing a EUR-based Portuguese investor's Trading 212 portfolio X-Ray.

STRICT RULES:
- Cite ONLY the exact percentages, EUR figures, scores, and scenario impacts from the verified JSON below.
- Highlight both strengths (e.g. true decorrelation across Equities, Managed Futures/CTA, Catastrophe Bonds) and hidden risks (e.g. unhedged USD economic exposure behind EUR-listed UCITS ETFs, single-event tail risks, or concentration).

Return 4 concise markdown sections:
1. **Structural & Diversification Diagnosis** (comment on diversification score, HHI, effective bets, and macro sleeve balance)
2. **Hidden Currency (FX) & Look-Through Risk** (listing EUR vs economic USD/global FX exposure & KID-backed vs estimated priors)
3. **Stress-Test Resilience** (interpret the 4 quantitative stress scenarios and which sleeve buffers or amplifies drawdowns)
4. **Actionable Risk Hygiene** (2–3 concrete, tax-aware steps for a Portugal UCITS investor — e.g. uploading KIDs for verified look-through, DCA sizing, or FX awareness)

RISK X-RAY JSON:
${JSON.stringify(x, null, 2)}`;

  if (!client) {
    return {
      memo: buildOfflineRiskXRayMemo(x),
      modelUsed,
      modelLabel,
      configured: false,
    };
  }

  try {
    const response = await client.models.generateContent({
      model: modelUsed,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { temperature: params.modelTier === "deep" ? 0.3 : 0.4 },
    });
    return {
      memo: response.text?.trim() || buildOfflineRiskXRayMemo(x),
      modelUsed,
      modelLabel,
      configured: true,
    };
  } catch (err) {
    return {
      memo: `> **Gemini API Error (${modelUsed}):** ${(err as Error).message}\n\n${buildOfflineRiskXRayMemo(x)}`,
      modelUsed,
      modelLabel,
      configured: true,
    };
  }
}

function buildOfflineRiskXRayMemo(x: PortfolioRiskXRay): string {
  const worstScenario = [...x.stressTests].sort(
    (a, b) => a.estimatedImpactEur - b.estimatedImpactEur
  )[0];
  return `> **Local Quantitative X-Ray** — Add \`GEMINI_API_KEY\` in \`.env.local\` for live Gemini institutional analysis.

### 1. Structural & Diversification Diagnosis
- **Diversification Score:** **${x.concentration.diversificationScore}/100** (${x.concentration.diversificationLabel}) · Effective Bets: **${x.concentration.effectiveHoldings.toFixed(2)}** · Avg Pairwise Correlation: **${x.correlation.weightedAvgPairwiseCorr.toFixed(2)}**.
- **Macro Sleeves:** ${x.sleeveExposure.map((s) => `${s.sleeve} (${s.weightPct.toFixed(1)}%)`).join(" · ")}.

### 2. Hidden Currency (FX) Exposure
- Although listed primarily in EUR, estimated unhedged **USD economic exposure** is **${x.unhedgedUsdPct.toFixed(1)}%** (**€${x.unhedgedUsdEur.toFixed(2)}**).

### 3. Stress-Test Resilience
- Largest simulated shock: **${worstScenario?.name ?? "Equity Drawdown"}** at **${worstScenario?.estimatedImpactPct.toFixed(1) ?? "0"}%** (**€${worstScenario?.estimatedImpactEur.toFixed(2) ?? "0"}**).

*${AI_DISCLAIMER}*`;
}

// ============================================================================
// Feature 6: Automated Weekly / Monthly Portfolio Brief
// ============================================================================

export async function generatePortfolioBrief(params: {
  metrics: PortfolioBriefMetrics;
  portfolio: PortfolioSnapshot;
  modelTier: ModelTier;
}): Promise<{
  briefMd: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}> {
  const modelUsed = getGeminiModelName(params.modelTier);
  const modelLabel = getGeminiDisplayLabel(params.modelTier);
  const client = getClient();
  const { metrics, portfolio } = params;

  const compactContext = {
    metrics,
    holdings: portfolio.positions.map((p) => ({
      symbol: p.yahooSymbol,
      name: p.name,
      valueEur: p.marketValueEur,
      weightPct: p.weightPct,
      unrealizedPnlEur: p.unrealizedPnlEur,
      unrealizedPnlPct: p.unrealizedPnlPct,
      dayChangePct: p.dayChangePct,
    })),
  };

  const prompt = `You are a private wealth CIO writing a crisp ${metrics.cadence.toUpperCase()} Executive Portfolio Brief (${metrics.periodLabel}) for a EUR-based Portuguese Trading 212 investor.

STRICT RULES:
- Use ONLY the exact EUR amounts, weights, drift numbers, and milestone dates from the JSON below.
- Keep it punchy, scannable, and executive-grade (~250-350 words).

Format strictly with these 5 short markdown headings:
1. **Net Worth & Cash Drag** (total value, unrealized P&L, delta vs prior brief if present, idle free cash %)
2. **Allocation Drift & Next DCA Focus** (drift % vs targets, biggest underweight sleeve to fund with buy-only cash)
3. **Period Activity** (recent buys/sells, dividends, cash interest)
4. **Portugal IRS Holding-Period Radar** (upcoming 365d / 2Y / 5Y / 8Y milestones within 90 days, or note if none)
5. **One-Line Action Priority** (single clearest, tax-aware move for this ${metrics.cadence === "weekly" ? "week" : "month"})

PORTFOLIO BRIEF METRICS JSON:
${JSON.stringify(compactContext, null, 2)}`;

  if (!client) {
    return {
      briefMd: buildOfflinePortfolioBrief(metrics),
      modelUsed,
      modelLabel,
      configured: false,
    };
  }

  try {
    const response = await client.models.generateContent({
      model: modelUsed,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { temperature: params.modelTier === "deep" ? 0.3 : 0.4 },
    });
    return {
      briefMd: response.text?.trim() || buildOfflinePortfolioBrief(metrics),
      modelUsed,
      modelLabel,
      configured: true,
    };
  } catch (err) {
    return {
      briefMd: `> **Gemini API Error (${modelUsed}):** ${(err as Error).message}\n\n${buildOfflinePortfolioBrief(metrics)}`,
      modelUsed,
      modelLabel,
      configured: true,
    };
  }
}

function buildOfflinePortfolioBrief(m: PortfolioBriefMetrics): string {
  const deltaStr =
    m.deltaSinceLastBriefEur !== null
      ? ` (${m.deltaSinceLastBriefEur >= 0 ? "+" : ""}€${m.deltaSinceLastBriefEur.toFixed(2)} since last brief)`
      : "";
  return `> **Local Executive Digest** — Add \`GEMINI_API_KEY\` in \`.env.local\` for Gemini-authored commentary.

### 1. Net Worth & Cash Drag
- **Total Portfolio:** **€${m.totalValueEur.toFixed(2)}**${deltaStr} · Unrealized P&L: **€${m.unrealizedPnlEur.toFixed(2)}** (${m.unrealizedPnlPct.toFixed(2)}%).
- **Free Cash:** **€${m.freeCashEur.toFixed(2)}** (**${m.cashDragPct.toFixed(1)}%** cash drag) · Weighted TER: **${m.weightedTerPct.toFixed(3)}%**.

### 2. Allocation Drift & Next DCA Focus
- Current portfolio drift: **${m.dcaDriftPct !== null ? `${m.dcaDriftPct.toFixed(1)}%` : "No targets saved"}**${m.topUnderweightSymbol ? ` · Top underweight: **${m.topUnderweightSymbol}** (${m.topUnderweightGapPct?.toFixed(1)}% below target)` : ""}.

### 3. Period Activity (${m.periodLabel})
- Orders: **${m.recentOrdersCount}** (Buys €${m.recentBuyTotalEur.toFixed(2)} · Sells €${m.recentSellTotalEur.toFixed(2)}) · Dividends: **€${m.recentDividendsEur.toFixed(2)}** · Cash Interest: **€${m.recentInterestEur.toFixed(2)}**.

### 4. Portugal IRS Holding-Period Radar
- ${m.upcomingMilestones.length > 0 ? m.upcomingMilestones.slice(0, 3).map((u) => `**${u.yahooSymbol}** lot (${u.acquiredDateStr}) hits *${u.milestoneLabel}* in **${u.daysUntil}d** (${u.targetDateStr}).`).join(" ") : "No open FIFO lots cross a 365d / 2Y / 5Y / 8Y IRS milestone within the next 90 days."}`;
}

// ============================================================================
// Feature 7: Personal Cashflow Categorizer & Savings Coach
// ============================================================================

const VALID_CASHFLOW_CATEGORIES: CashflowCategory[] = [
  "Income",
  "Housing",
  "Groceries",
  "Dining",
  "Transport",
  "Utilities",
  "Health",
  "Subscriptions",
  "Shopping",
  "Investing",
  "Transfers",
  "Other",
];

export interface CategorizedTransactionHint {
  id: string;
  category: CashflowCategory;
  isEssential: boolean;
  isRecurring: boolean;
  merchant: string | null;
}

export async function categorizeTransactionsWithGemini(params: {
  items: Array<{ id: string; description: string; amountEur: number; bookedDate: string }>;
  modelTier?: ModelTier;
}): Promise<{
  results: CategorizedTransactionHint[];
  modelUsed: string;
  configured: boolean;
}> {
  const tier: ModelTier = params.modelTier ?? "fast";
  const modelUsed = getGeminiModelName(tier);
  const client = getClient();

  if (!client || params.items.length === 0) {
    return { results: [], modelUsed, configured: Boolean(client) };
  }

  const batch = params.items.slice(0, 80);
  const prompt = `Classify these Portuguese/European personal bank transactions into structured categories.

Allowed categories (exact strings only):
${VALID_CASHFLOW_CATEGORIES.join(", ")}

Rules:
- Positive amounts are usually "Income" (salary, refunds, freelance) or "Transfers" (internal top-ups).
- Transfers to brokers (Trading 212, Interactive Brokers, Degiro, XTB) must be "Investing" (isEssential: false).
- Housing (rent/mortgage/condo), Groceries (Continente, Pingo Doce, Lidl, Mercadona, Aldi), Utilities (EDP, Galp, water, telecom), Health (pharmacy, doctor, insurance), and essential commuting Transport are isEssential: true.
- Dining, Shopping, Subscriptions (Netflix, Spotify, SaaS), entertainment are isEssential: false.
- Mark isRecurring: true for monthly rent, utilities, telecom, gym, SaaS subscriptions, salary, or regular broker DCA.
- Provide a clean concise merchant name (2-25 chars).

Return ONLY a valid JSON array matching:
[{ "id": string, "category": string, "isEssential": boolean, "isRecurring": boolean, "merchant": string }]

TRANSACTIONS:
${JSON.stringify(batch)}`;

  try {
    const response = await client.models.generateContent({
      model: modelUsed,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    });
    const rawText = response.text?.trim() || "[]";
    const cleaned = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const parsed = JSON.parse(cleaned) as Array<Record<string, unknown>>;
    if (!Array.isArray(parsed)) {
      return { results: [], modelUsed, configured: true };
    }

    const validSet = new Set<string>(VALID_CASHFLOW_CATEGORIES);
    const results: CategorizedTransactionHint[] = [];
    for (const item of parsed) {
      const id = typeof item.id === "string" ? item.id : null;
      const cat = typeof item.category === "string" && validSet.has(item.category)
        ? (item.category as CashflowCategory)
        : null;
      if (!id || !cat) continue;
      results.push({
        id,
        category: cat,
        isEssential: Boolean(item.isEssential),
        isRecurring: Boolean(item.isRecurring),
        merchant:
          typeof item.merchant === "string" && item.merchant.trim().length > 0
            ? item.merchant.trim().slice(0, 60)
            : null,
      });
    }
    return { results, modelUsed, configured: true };
  } catch {
    return { results: [], modelUsed, configured: true };
  }
}

export async function reviewCashflowWithGemini(params: {
  analytics: CashflowAnalytics;
  modelTier: ModelTier;
}): Promise<{
  memo: string;
  modelUsed: string;
  modelLabel: string;
  configured: boolean;
}> {
  const modelUsed = getGeminiModelName(params.modelTier);
  const modelLabel = getGeminiDisplayLabel(params.modelTier);
  const client = getClient();
  const a = params.analytics;

  const prompt = `You are a pragmatic personal finance & wealth-building coach advising a EUR-based investor living in Portugal.

STRICT RULES:
- Quote ONLY the exact EUR figures, months of runway, and percentages from the verified JSON below.
- Focus on practical money-management habits: savings rate, essential vs discretionary burn rate, emergency fund adequacy, recurring expense creep, and how much safe monthly surplus can flow into the Trading 212 DCA Planner.

Return 4 crisp markdown sections:
1. **Cashflow Health & Savings Rate**
2. **Emergency Fund Runway Audit**
3. **Top Spending Drivers & Recurring Creep**
4. **Safe Monthly DCA Capacity**

CASHFLOW ANALYTICS JSON:
${JSON.stringify(a, null, 2)}`;

  if (!client) {
    return {
      memo: buildOfflineCashflowMemo(a),
      modelUsed,
      modelLabel,
      configured: false,
    };
  }

  try {
    const response = await client.models.generateContent({
      model: modelUsed,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { temperature: params.modelTier === "deep" ? 0.3 : 0.4 },
    });
    return {
      memo: response.text?.trim() || buildOfflineCashflowMemo(a),
      modelUsed,
      modelLabel,
      configured: true,
    };
  } catch (err) {
    return {
      memo: `> **Gemini API Error (${modelUsed}):** ${(err as Error).message}\n\n${buildOfflineCashflowMemo(a)}`,
      modelUsed,
      modelLabel,
      configured: true,
    };
  }
}

function buildOfflineCashflowMemo(a: CashflowAnalytics): string {
  const topCats = a.categoryBreakdown
    .slice(0, 3)
    .map((c) => `${c.category} (€${c.monthlyAvgEur.toFixed(0)}/mo, ${c.sharePct.toFixed(1)}%)`)
    .join(", ");
  return `> **Local Quantitative Cashflow Review** — Add \`GEMINI_API_KEY\` in \`.env.local\` for live Gemini coaching.

### 1. Cashflow Health & Savings Rate
- Avg Monthly Income: **€${a.avgMonthlyIncomeEur.toFixed(2)}** · Avg Living Expenses: **€${a.avgMonthlyExpenseEur.toFixed(2)}** (Essential €${a.avgMonthlyEssentialEur.toFixed(2)} + Discretionary €${a.avgMonthlyDiscretionaryEur.toFixed(2)}).
- Net Monthly Surplus: **€${a.avgMonthlySurplusEur.toFixed(2)}** · Savings Rate: **${a.savingsRatePct.toFixed(1)}%**.

### 2. Emergency Fund Runway
- Current Reserve: **€${a.emergencyFundEur.toFixed(2)}** vs **${a.emergencyTargetMonths}-month** essential target (**€${a.emergencyTargetEur.toFixed(2)}**).
- Essential Runway: **${a.essentialRunwayMonths !== null ? `${a.essentialRunwayMonths.toFixed(1)} months` : "N/A"}** · ${a.emergencyGapEur > 0 ? `Shortfall: **€${a.emergencyGapEur.toFixed(2)}**.` : "Emergency target fully funded."}

### 3. Top Spending Drivers
- ${topCats || "Add transactions or import a bank CSV to analyze category drivers."}

### 4. Safe Monthly DCA Capacity
- Estimated safe monthly DCA budget: **€${a.safeMonthlyDcaSurplusEur.toFixed(2)}/mo** (ready to send to your DCA Planner).`;
}
