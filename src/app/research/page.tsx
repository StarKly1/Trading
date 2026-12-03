"use client";

import { useSearchParams } from "next/navigation";
import React, { Suspense, useCallback, useEffect, useState } from "react";
import {
  Search,
  Sparkles,
  Zap,
  Brain,
  AlertTriangle,
  Building2,
  BarChart3,
  TrendingUp,
  Scale,
  Coins,
  Layers,
} from "lucide-react";
import { FundDocumentVault } from "@/components/FundDocumentVault";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { PriceChartCard } from "@/components/PriceChartCard";
import {
  formatCompactCurrency,
  formatCurrency,
  formatNum,
  formatPct,
} from "@/lib/format";
import type { FundamentalsData } from "@/lib/types";

const QUICK_TICKERS = [
  "VWCE.DE",
  "VUAA.DE",
  "QDVE.DE",
  "VHYL.AS",
  "ASML.AS",
  "MSFT",
  "NVDA",
  "MC.PA",
];

function MetricRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-border/60 last:border-b-0 text-xs">
      <span className="text-foreground-muted">{label}</span>
      <span className="font-semibold tabular-nums text-foreground">{value}</span>
    </div>
  );
}

function ResearchLabContent() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") || "MSFT";

  const [queryInput, setQueryInput] = useState(initialQuery);
  const [activeSymbol, setActiveSymbol] = useState(initialQuery);
  const [data, setData] = useState<FundamentalsData | null>(null);
  const [loading, setLoading] = useState(true);

  const [modelTier, setModelTier] = useState<"fast" | "deep">("fast");
  const [thesis, setThesis] = useState<string | null>(null);
  const [thesisMeta, setThesisMeta] = useState<{ modelLabel: string; configured: boolean } | null>(
    null
  );
  const [thesisLoading, setThesisLoading] = useState(false);

  const loadFundamentals = useCallback(async (ticker: string) => {
    const clean = ticker.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setThesis(null);
    setThesisMeta(null);
    try {
      const res = await fetch(`/api/research?q=${encodeURIComponent(clean)}`);
      const json = (await res.json()) as FundamentalsData;
      setData(json);
      setActiveSymbol(json.symbol || clean);
      setQueryInput(json.symbol || clean);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void loadFundamentals(initialQuery);
    });
    return () => window.cancelAnimationFrame(id);
  }, [initialQuery, loadFundamentals]);

  const handleGenerateThesis = async () => {
    if (!data || thesisLoading) return;
    setThesisLoading(true);
    try {
      const res = await fetch("/api/research/thesis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: data.symbol,
          fundamentals: data,
          modelTier,
        }),
      });
      const json = (await res.json()) as {
        thesis?: string;
        modelLabel?: string;
        configured?: boolean;
        error?: string;
      };
      setThesis(json.thesis || json.error || "Unable to generate thesis.");
      setThesisMeta({
        modelLabel: json.modelLabel || "Gemini 4",
        configured: Boolean(json.configured),
      });
    } finally {
      setThesisLoading(false);
    }
  };

  const rangePct =
    data &&
    data.fiftyTwoWeekLow !== null &&
    data.fiftyTwoWeekHigh !== null &&
    data.fiftyTwoWeekHigh > data.fiftyTwoWeekLow
      ? Math.min(
          100,
          Math.max(
            0,
            ((data.price - data.fiftyTwoWeekLow) /
              (data.fiftyTwoWeekHigh - data.fiftyTwoWeekLow)) *
              100
          )
        )
      : null;

  return (
    <div className="space-y-6">
      {/* Search Bar & Quick Chips */}
      <div className="rounded-xl border border-border bg-surface p-5 space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadFundamentals(queryInput);
          }}
          className="flex flex-wrap gap-2.5"
        >
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-foreground-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search any stock, UCITS ETF ticker, or ISIN (e.g. VWCE.DE, MSFT, IE00BK5BQT80)..."
              className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 rounded-lg bg-accent text-accent-foreground text-sm font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            Analyze
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-foreground-muted mr-1">Quick jump:</span>
          {QUICK_TICKERS.map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => loadFundamentals(sym)}
              className={`px-2.5 py-1 rounded-md font-mono transition-colors cursor-pointer ${
                activeSymbol === sym
                  ? "bg-accent text-accent-foreground font-semibold"
                  : "bg-surface-muted text-foreground-muted hover:text-foreground"
              }`}
            >
              {sym}
            </button>
          ))}
        </div>
      </div>

      {loading || !data ? (
        <div className="space-y-4">
          <div className="h-72 rounded-2xl border border-border bg-surface animate-pulse" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-48 rounded-2xl border border-border bg-surface animate-pulse" />
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* Asset Summary + Interactive Chart */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-8">
              <PriceChartCard symbol={data.symbol} title={data.name} height={270} />
            </div>

            <div className="xl:col-span-4 rounded-xl border border-border bg-surface p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className="px-2 py-0.5 rounded bg-accent text-accent-foreground text-[11px] font-semibold">
                    {data.quoteType}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-surface-muted text-foreground-muted text-[11px]">
                    {data.exchange} · {data.currency}
                  </span>
                  {data.isin && (
                    <span className="font-mono text-[11px] text-foreground-muted">
                      {data.isin}
                    </span>
                  )}
                </div>
                <h2 className="text-base font-bold tracking-tight leading-snug">{data.name}</h2>
                <p className="text-xs text-foreground-muted mt-1">
                  {[data.sector, data.industry || data.category].filter(Boolean).join(" · ")}
                </p>
                {data.description && (
                  <p className="text-xs text-foreground-muted mt-3 leading-relaxed line-clamp-5">
                    {data.description}
                  </p>
                )}
              </div>

              <div className="space-y-3 pt-3 border-t border-border">
                {data.marketCap !== null && (
                  <div className="flex justify-between text-xs">
                    <span className="text-foreground-muted">Market Cap</span>
                    <span className="font-semibold tabular-nums">
                      {formatCompactCurrency(data.marketCap, data.currency)}
                    </span>
                  </div>
                )}

                {rangePct !== null && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px] text-foreground-muted tabular-nums">
                      <span>52W Low {formatCurrency(data.fiftyTwoWeekLow, data.currency)}</span>
                      <span>52W High {formatCurrency(data.fiftyTwoWeekHigh, data.currency)}</span>
                    </div>
                    <div className="h-2 rounded-full bg-surface-muted overflow-hidden relative">
                      <div
                        className="h-full bg-accent rounded-full"
                        style={{ width: `${rangePct}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Quantitative Scorecard */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {/* Valuation */}
            <div className="rounded-xl border border-border bg-surface p-5">
              <div className="flex items-center gap-2 mb-3">
                <BarChart3 className="w-3.5 h-3.5 text-foreground-muted" />
                <h3 className="text-sm font-bold tracking-[-0.015em]">Valuation</h3>
              </div>
              <MetricRow
                label="Trailing P/E"
                value={data.valuation.trailingPE !== null ? `${formatNum(data.valuation.trailingPE)}x` : "—"}
              />
              <MetricRow
                label="Forward P/E"
                value={data.valuation.forwardPE !== null ? `${formatNum(data.valuation.forwardPE)}x` : "—"}
              />
              <MetricRow
                label="PEG Ratio"
                value={data.valuation.pegRatio !== null ? formatNum(data.valuation.pegRatio) : "—"}
              />
              <MetricRow
                label="EV / EBITDA"
                value={data.valuation.evToEbitda !== null ? `${formatNum(data.valuation.evToEbitda)}x` : "—"}
              />
              <MetricRow
                label="Price / Book"
                value={data.valuation.priceToBook !== null ? `${formatNum(data.valuation.priceToBook)}x` : "—"}
              />
              <MetricRow
                label="Price / Sales"
                value={data.valuation.priceToSales !== null ? `${formatNum(data.valuation.priceToSales)}x` : "—"}
              />
            </div>

            {/* Growth & Profitability */}
            <div className="rounded-xl border border-border bg-surface p-5">
              <div className="flex items-center gap-2 mb-3">
                <TrendingUp className="w-3.5 h-3.5 text-foreground-muted" />
                <h3 className="text-sm font-bold tracking-[-0.015em]">Growth &amp; Profitability</h3>
              </div>
              <MetricRow
                label="Revenue Growth (YoY)"
                value={formatPct(data.growth.revenueGrowthPct)}
              />
              <MetricRow
                label="Earnings Growth (YoY)"
                value={formatPct(data.growth.earningsGrowthPct)}
              />
              <MetricRow
                label="Gross Margin"
                value={formatPct(data.profitability.grossMarginPct, false)}
              />
              <MetricRow
                label="Operating Margin"
                value={formatPct(data.profitability.operatingMarginPct, false)}
              />
              <MetricRow
                label="Net Profit Margin"
                value={formatPct(data.profitability.profitMarginPct, false)}
              />
              <MetricRow
                label="Return on Equity (ROE)"
                value={formatPct(data.profitability.roePct, false)}
              />
            </div>

            {/* Balance Sheet & Dividends */}
            <div className="rounded-xl border border-border bg-surface p-5">
              <div className="flex items-center gap-2 mb-3">
                <Scale className="w-3.5 h-3.5 text-foreground-muted" />
                <h3 className="text-sm font-bold tracking-[-0.015em]">Balance Sheet &amp; Dividends</h3>
              </div>
              <MetricRow
                label="Debt / Equity"
                value={
                  data.balanceSheet.debtToEquity !== null
                    ? `${formatNum(data.balanceSheet.debtToEquity)}%`
                    : "—"
                }
              />
              <MetricRow
                label="Total Cash"
                value={formatCompactCurrency(data.balanceSheet.totalCash, data.currency)}
              />
              <MetricRow
                label="Free Cash Flow"
                value={formatCompactCurrency(data.balanceSheet.freeCashflow, data.currency)}
              />
              <MetricRow
                label="Dividend Yield"
                value={formatPct(data.dividends.dividendYieldPct, false)}
              />
              <MetricRow
                label="Payout Ratio"
                value={formatPct(data.dividends.payoutRatioPct, false)}
              />
              <MetricRow
                label="Ex-Dividend Date"
                value={data.dividends.exDividendDate || "—"}
              />
            </div>
          </div>

          {/* ETF-Specific Metrics Panel */}
          {data.etfMetrics && (
            <div className="rounded-2xl border border-border bg-surface p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5">
                <div className="flex items-center gap-2 mb-3">
                  <Layers className="w-4 h-4 text-accent" />
                  <h3 className="text-sm font-semibold">UCITS / ETF Fund Profile</h3>
                </div>
                <MetricRow
                  label="Ongoing Charge (TER)"
                  value={
                    data.etfMetrics.expenseRatioPct !== null
                      ? `${data.etfMetrics.expenseRatioPct.toFixed(2)}%`
                      : "—"
                  }
                />
                <MetricRow
                  label="Total Net Assets (AUM)"
                  value={formatCompactCurrency(data.etfMetrics.totalAssets, data.currency)}
                />
                <MetricRow label="Fund Family" value={data.etfMetrics.fundFamily || "—"} />
                <MetricRow
                  label="YTD / 3Y / 5Y Return"
                  value={`${formatPct(data.etfMetrics.ytdReturnPct)} / ${formatPct(data.etfMetrics.threeYearReturnPct)} / ${formatPct(data.etfMetrics.fiveYearReturnPct)}`}
                />
                <MetricRow
                  label="3Y Beta"
                  value={
                    data.etfMetrics.beta3Year !== null
                      ? formatNum(data.etfMetrics.beta3Year)
                      : "—"
                  }
                />
              </div>

              <div className="lg:col-span-7">
                <div className="flex items-center gap-2 mb-3">
                  <Building2 className="w-4 h-4 text-sky-500" />
                  <h3 className="text-sm font-semibold">Top Underlying Holdings</h3>
                </div>
                {data.etfMetrics.topHoldings.length === 0 ? (
                  <p className="text-xs text-foreground-muted">
                    Top constituent breakdown not published via Yahoo Finance for this listing.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {data.etfMetrics.topHoldings.map((h) => (
                      <div key={`${h.symbol}-${h.name}`} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium truncate">
                            <span className="font-mono text-foreground-muted mr-1.5">
                              {h.symbol}
                            </span>
                            {h.name}
                          </span>
                          <span className="font-semibold tabular-nums">{h.weightPct.toFixed(2)}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-surface-muted overflow-hidden">
                          <div
                            className="h-full bg-accent rounded-full"
                            style={{ width: `${Math.min(100, h.weightPct * 8)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Gemini Long-Term Thesis Generator */}
          <div className="rounded-2xl border border-border bg-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-accent" />
                  <h3 className="text-base font-semibold tracking-tight">
                    Gemini Long-Term Investment Thesis
                  </h3>
                </div>
                <p className="text-xs text-foreground-muted mt-0.5">
                  Synthesizes moat, bull vs. bear case, key risks, and valuation sanity check for{" "}
                  <strong className="text-foreground">{data.symbol}</strong>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex p-0.5 rounded-lg bg-background border border-border text-xs">
                  <button
                    type="button"
                    onClick={() => setModelTier("fast")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                      modelTier === "fast"
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground-muted hover:text-foreground"
                    }`}
                  >
                    <Zap className="w-3 h-3" />
                    Neon
                  </button>
                  <button
                    type="button"
                    onClick={() => setModelTier("deep")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                      modelTier === "deep"
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground-muted hover:text-foreground"
                    }`}
                  >
                    <Brain className="w-3 h-3" />
                    Carbon
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleGenerateThesis}
                  disabled={thesisLoading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <Coins className="w-3.5 h-3.5" />
                  {thesisLoading ? "Generating Thesis..." : "Generate Thesis"}
                </button>
              </div>
            </div>

            {thesis ? (
              <div className="rounded-xl bg-surface-muted/50 border border-border p-5">
                {thesisMeta && (
                  <div className="flex items-center gap-2 mb-3 text-xs text-foreground-muted">
                    <span className="font-medium text-accent">{thesisMeta.modelLabel}</span>
                    {!thesisMeta.configured && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        Local Quantitative Preview
                      </span>
                    )}
                  </div>
                )}
                <MarkdownRenderer content={thesis} />
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-foreground-muted">
                Click <strong>Generate Thesis</strong> to build a structured bull/bear memo grounded
                in {data.symbol}&apos;s live fundamentals above.
              </div>
            )}

            <div className="flex items-start gap-2 text-[11px] text-foreground-muted pt-1">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
              <span>
                Research &amp; educational analysis only — not regulated financial advice.
              </span>
            </div>
          </div>
        </>
      )}

      {/* UCITS PRIIPs KID & Factsheet Multimodal PDF Extractor */}
      <FundDocumentVault activeSymbol={data?.symbol || activeSymbol} activeIsin={data?.isin} />
    </div>
  );
}

export default function ResearchPage() {
  return (
    <Suspense
      fallback={
        <div className="h-96 rounded-2xl border border-border bg-surface animate-pulse" />
      }
    >
      <ResearchLabContent />
    </Suspense>
  );
}
