"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Brain,
  Calendar,
  Clock,
  RefreshCw,
  Scissors,
  Sparkles,
  Zap,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { formatEur, formatNum, formatPct } from "@/lib/format";
import type { OpenFifoHoldingGroup } from "@/lib/types";
import { addDaysUtc, simulateHypotheticalSale, toIsoDateUtc } from "@/lib/what-if-sell-math";

interface WhatIfBootstrapResponse {
  dataSource: string;
  holdings: OpenFifoHoldingGroup[];
  geminiConfigured: boolean;
}

export function WhatIfSellSimulator({
  applyInflationCoeff = true,
}: {
  applyInflationCoeff?: boolean;
}) {
  const [holdings, setHoldings] = useState<OpenFifoHoldingGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIsin, setSelectedIsin] = useState<string>("");
  const [mode, setMode] = useState<"shares" | "eur">("eur");
  const [amountInput, setAmountInput] = useState<string>("1000");
  const [saleDateStr, setSaleDateStr] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [customPriceInput, setCustomPriceInput] = useState<string>("");
  const [taxRatePct, setTaxRatePct] = useState<number>(28);

  const [modelTier, setModelTier] = useState<"fast" | "deep">("fast");
  const [verdictLoading, setVerdictLoading] = useState(false);
  const [verdictMemo, setVerdictMemo] = useState<string | null>(null);
  const [verdictMeta, setVerdictMeta] = useState<{
    modelLabel: string;
    configured: boolean;
    cached: boolean;
  } | null>(null);

  const loadHoldings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/taxes/what-if");
      const json = (await res.json()) as WhatIfBootstrapResponse;
      const list = json.holdings ?? [];
      setHoldings(list);
      if (list.length > 0) {
        setSelectedIsin((prev) => prev || list[0].isin);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void loadHoldings();
    });
    return () => window.cancelAnimationFrame(id);
  }, [loadHoldings]);

  const activeHolding = useMemo(
    () => holdings.find((h) => h.isin === selectedIsin) ?? holdings[0] ?? null,
    [holdings, selectedIsin]
  );

  const parsedPrice = useMemo(() => {
    const num = Number(customPriceInput.replace(",", "."));
    if (customPriceInput.trim().length > 0 && Number.isFinite(num) && num > 0) {
      return num;
    }
    return activeHolding?.currentPriceEur ?? 1;
  }, [customPriceInput, activeHolding]);

  const parsedAmount = Math.max(0, Number(amountInput.replace(",", ".")) || 0);

  const simulation = useMemo(() => {
    if (!activeHolding) return null;
    return simulateHypotheticalSale({
      holding: activeHolding,
      mode,
      amount: parsedAmount,
      saleDateStr,
      salePriceEur: parsedPrice,
      sellFeeEur: 0,
      applyInflationCoeff,
      taxRatePct,
    });
  }, [activeHolding, mode, parsedAmount, saleDateStr, parsedPrice, applyInflationCoeff, taxRatePct]);

  const applyPctPreset = (pct: number) => {
    if (!activeHolding) return;
    if (mode === "shares") {
      setAmountInput(String(Number(((activeHolding.totalQty * pct) / 100).toFixed(4))));
    } else {
      const val = activeHolding.totalQty * parsedPrice * (pct / 100);
      setAmountInput(String(Math.round(val * 100) / 100));
    }
    setVerdictMemo(null);
  };

  const applyDatePreset = (kind: "today" | "30d" | "90d" | "nextYear") => {
    const now = new Date();
    if (kind === "today") {
      setSaleDateStr(toIsoDateUtc(now));
    } else if (kind === "30d") {
      setSaleDateStr(toIsoDateUtc(addDaysUtc(now, 30)));
    } else if (kind === "90d") {
      setSaleDateStr(toIsoDateUtc(addDaysUtc(now, 90)));
    } else {
      setSaleDateStr(`${now.getUTCFullYear() + 1}-01-02`);
    }
    setVerdictMemo(null);
  };

  const runGeminiVerdict = async (forceRefresh = false) => {
    if (!activeHolding || parsedAmount <= 0) return;
    setVerdictLoading(true);
    try {
      const res = await fetch("/api/taxes/what-if", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isin: activeHolding.isin,
          yahooSymbol: activeHolding.yahooSymbol,
          mode,
          amount: parsedAmount,
          saleDateStr,
          salePriceEur: parsedPrice,
          applyInflationCoeff,
          taxRatePct,
          modelTier,
          forceRefresh,
        }),
      });
      const json = (await res.json()) as {
        memo?: string;
        modelLabel?: string;
        configured?: boolean;
        cached?: boolean;
        error?: string;
      };
      setVerdictMemo(json.memo || json.error || "Unable to generate sell verdict.");
      setVerdictMeta({
        modelLabel: json.modelLabel || "Gemini",
        configured: Boolean(json.configured),
        cached: Boolean(json.cached),
      });
    } catch (err) {
      setVerdictMemo(`Request failed: ${(err as Error).message}`);
    } finally {
      setVerdictLoading(false);
    }
  };

  if (loading) {
    return (
      <section className="rounded-xl border border-border bg-surface p-6">
        <div className="h-28 rounded-lg bg-surface-muted/60 animate-pulse" />
      </section>
    );
  }

  if (!activeHolding || !simulation) {
    return null;
  }

  const gainPositive = simulation.totalGrossGainLossEur >= 0;

  return (
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-border">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.11em] text-foreground-muted font-medium">
            <Scissors className="w-3.5 h-3.5 text-signal" />
            <span>PRE-TRADE FIFO TAX &amp; WAIT-CLOCK SIMULATOR</span>
          </div>
          <h3 className="text-base sm:text-lg font-bold tracking-[-0.02em] mt-1">
            Tax-Aware &ldquo;What-If Sell&rdquo; Simulator
          </h3>
          <p className="text-xs text-foreground-muted mt-0.5">
            Preview exact SQLite FIFO lot consumption, Art. 43.º n.º 5 exclusions, and tax saved by
            waiting for upcoming holding-period cliffs before placing an order.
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
            disabled={verdictLoading || simulation.totalQtySold <= 0}
            onClick={() => void runGeminiVerdict(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {verdictLoading ? "Evaluating..." : "Gemini Sell Verdict"}
          </button>
        </div>
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Holding selector */}
        <div className="space-y-1.5">
          <label className="text-[11px] uppercase tracking-[0.06em] font-medium text-foreground-muted">
            Holding ({activeHolding.lots.length} open FIFO lot{activeHolding.lots.length === 1 ? "" : "s"})
          </label>
          <select
            value={activeHolding.isin}
            onChange={(e) => {
              setSelectedIsin(e.target.value);
              setCustomPriceInput("");
              setVerdictMemo(null);
            }}
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-medium"
          >
            {holdings.map((h) => (
              <option key={h.isin} value={h.isin}>
                {h.yahooSymbol} · {formatEur(h.marketValueEur)} ({formatNum(h.totalQty, 2)} sh)
              </option>
            ))}
          </select>
          <div className="text-[11px] text-foreground-muted truncate" title={activeHolding.name}>
            {activeHolding.name} · {activeHolding.isin}
          </div>
        </div>

        {/* Amount + Mode */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[11px] uppercase tracking-[0.06em] font-medium text-foreground-muted">
              Sell Amount
            </label>
            <div className="inline-flex rounded-md border border-border bg-background text-[10px]">
              <button
                type="button"
                onClick={() => {
                  setMode("eur");
                  setVerdictMemo(null);
                }}
                className={`px-2 py-0.5 rounded-l-md cursor-pointer ${
                  mode === "eur" ? "bg-accent text-accent-foreground font-semibold" : "text-foreground-muted"
                }`}
              >
                EUR €
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("shares");
                  setVerdictMemo(null);
                }}
                className={`px-2 py-0.5 rounded-r-md cursor-pointer ${
                  mode === "shares" ? "bg-accent text-accent-foreground font-semibold" : "text-foreground-muted"
                }`}
              >
                Shares
              </button>
            </div>
          </div>
          <input
            type="number"
            min={0}
            step={mode === "eur" ? "50" : "0.1"}
            value={amountInput}
            onChange={(e) => {
              setAmountInput(e.target.value);
              setVerdictMemo(null);
            }}
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono tabular-nums"
          />
          <div className="flex items-center gap-1.5">
            {[25, 50, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => applyPctPreset(pct)}
                className="px-2 py-0.5 rounded border border-border bg-background hover:bg-surface-muted text-[10px] font-mono cursor-pointer"
              >
                {pct}%
              </button>
            ))}
            <span className="text-[10px] text-foreground-muted ml-auto tabular-nums">
              Max {formatNum(activeHolding.totalQty, 2)} sh
            </span>
          </div>
        </div>

        {/* Sale Date */}
        <div className="space-y-1.5">
          <label className="text-[11px] uppercase tracking-[0.06em] font-medium text-foreground-muted inline-flex items-center gap-1">
            <Calendar className="w-3 h-3" />
            Hypothetical Sale Date
          </label>
          <input
            type="date"
            value={saleDateStr}
            onChange={(e) => {
              setSaleDateStr(e.target.value);
              setVerdictMemo(null);
            }}
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono tabular-nums"
          />
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "today", label: "Today" },
                { id: "30d", label: "+30d" },
                { id: "90d", label: "+90d" },
                { id: "nextYear", label: "Next Jan" },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyDatePreset(p.id)}
                className="px-1.5 py-0.5 rounded border border-border bg-background hover:bg-surface-muted text-[10px] font-mono cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Price & Tax Rate */}
        <div className="space-y-1.5">
          <label className="text-[11px] uppercase tracking-[0.06em] font-medium text-foreground-muted">
            Sale Price (€) &amp; Tax Rate
          </label>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min={0.01}
              step="0.01"
              placeholder={activeHolding.currentPriceEur.toFixed(2)}
              value={customPriceInput}
              onChange={(e) => {
                setCustomPriceInput(e.target.value);
                setVerdictMemo(null);
              }}
              className="w-full px-2.5 py-2 rounded-lg border border-border bg-background text-xs font-mono tabular-nums"
            />
            <select
              value={taxRatePct}
              onChange={(e) => {
                setTaxRatePct(Number(e.target.value));
                setVerdictMemo(null);
              }}
              className="w-full px-2 py-2 rounded-lg border border-border bg-background text-xs font-mono"
            >
              <option value={28}>28% (Autón.)</option>
              <option value={13}>13% (Englob.)</option>
              <option value={22}>22% (Englob.)</option>
              <option value={32}>32% (Englob.)</option>
              <option value={40}>40% (Englob.)</option>
              <option value={48}>48% (Top)</option>
            </select>
          </div>
          <div className="text-[11px] text-foreground-muted tabular-nums">
            Live mark: {formatEur(activeHolding.currentPriceEur)}
          </div>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums">
        <div className="rounded-lg border border-border bg-background p-3.5">
          <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted">
            Gross Proceeds
          </div>
          <div className="text-base font-bold mt-1 whitespace-nowrap">
            {formatEur(simulation.totalProceedsEur)}
          </div>
          <div className="text-[11px] text-foreground-muted mt-0.5">
            {formatNum(simulation.totalQtySold, 4)} sh · {simulation.matchedLots.length} lot(s)
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background p-3.5">
          <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted">
            FIFO Gain / Loss
          </div>
          <div
            className={`text-base font-bold mt-1 whitespace-nowrap ${
              gainPositive ? "text-positive" : "text-negative"
            }`}
          >
            {formatEur(simulation.totalGrossGainLossEur, true)}
          </div>
          <div className="text-[11px] text-foreground-muted mt-0.5">
            Cost {formatEur(simulation.totalOriginalCostEur)}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background p-3.5">
          <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted">
            Art. 43.º Exclusion
          </div>
          <div className="text-base font-bold mt-1 whitespace-nowrap">
            {formatEur(simulation.totalExcludedEur)}
          </div>
          <div className="text-[11px] text-foreground-muted mt-0.5">
            Taxable {formatEur(simulation.totalTaxableGainLossEur, true)}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background p-3.5">
          <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted">
            Est. IRS Tax ({simulation.taxRatePct}%)
          </div>
          <div className="text-base font-bold text-signal mt-1 whitespace-nowrap">
            {formatEur(simulation.estimatedTaxEur)}
          </div>
          <div className="text-[11px] text-foreground-muted mt-0.5">
            Eff. rate {simulation.effectiveTaxRateOnGainPct.toFixed(1)}% on gain
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background p-3.5 col-span-2 lg:col-span-1">
          <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted">
            Net Cash After Tax
          </div>
          <div className="text-base font-bold text-positive mt-1 whitespace-nowrap">
            {formatEur(simulation.netCashAfterTaxEur)}
          </div>
          <div className="text-[11px] text-foreground-muted mt-0.5">
            Rem. {formatNum(simulation.remainingQtyAfterSale, 2)} sh
          </div>
        </div>
      </div>

      {/* Short-Term or Blacklist Alerts */}
      {(simulation.hasShortTermRisk || simulation.hasBlacklistedJurisdiction) && (
        <div className="rounded-lg border border-signal/35 bg-signal/5 px-4 py-3 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-signal shrink-0 mt-0.5" />
          <div className="space-y-1">
            {simulation.hasShortTermRisk && (
              <p>
                <strong className="text-foreground">Short-Term (&lt;365 days) Alert:</strong> One or
                more matched FIFO lots are held under 365 days. If your total taxable income reaches
                the top IRS bracket, Art. 72.º n.º 14 CIRS mandates englobamento.
              </p>
            )}
            {simulation.hasBlacklistedJurisdiction && (
              <p>
                <strong className="text-foreground">Blacklisted Jurisdiction (35%):</strong>{" "}
                Art. 43.º holding-period exclusions do not apply and gains are taxed at 35%.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Wait-Clock Alerts */}
      {simulation.waitAlerts.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-[0.07em] text-foreground flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-signal" />
              Wait-Clock Tax-Saving Alerts
            </h4>
            <span className="text-[11px] text-foreground-muted">
              Click a milestone to re-simulate on that exact date
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {simulation.waitAlerts.slice(0, 4).map((alert) => (
              <div
                key={`${alert.lotId}-${alert.milestoneLabel}`}
                className="rounded-lg border border-border bg-background p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-foreground">
                      {alert.milestoneLabel}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-signal/12 text-signal font-mono text-[10px] font-semibold">
                      Wait {alert.daysToWait}d
                    </span>
                  </div>
                  <div className="text-[11px] text-foreground-muted tabular-nums">
                    Lot acq. {alert.acquiredDateStr} · Unlocks on{" "}
                    <strong className="text-foreground font-mono">{alert.targetDateStr}</strong>
                  </div>
                  <div className="text-[11px] text-positive font-medium tabular-nums">
                    {alert.estimatedTaxSavedEur > 0
                      ? `Est. tax saved: ${formatEur(alert.estimatedTaxSavedEur)} (${alert.currentExclusionPct}% -> ${alert.nextExclusionPct}% excl.)`
                      : "Eliminates <365d mandatory englobamento risk"}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSaleDateStr(alert.targetDateStr);
                    setVerdictMemo(null);
                  }}
                  className="shrink-0 px-2.5 py-1.5 rounded-md border border-border bg-surface hover:bg-surface-muted text-[11px] font-medium cursor-pointer"
                >
                  Jump to Date
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Matched FIFO Lots Table */}
      {simulation.matchedLots.length > 0 && (
        <div className="overflow-x-auto border border-border rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-background text-[10px] uppercase tracking-[0.06em] text-foreground-muted">
                <th className="py-2.5 px-3 font-medium">FIFO Lot Acq.</th>
                <th className="py-2.5 px-3 font-medium text-right">Qty Sold</th>
                <th className="py-2.5 px-3 font-medium text-right">Holding Age</th>
                <th className="py-2.5 px-3 font-medium text-right">Art. 43.º</th>
                <th className="py-2.5 px-3 font-medium text-right">Cost Basis</th>
                <th className="py-2.5 px-3 font-medium text-right">Proceeds</th>
                <th className="py-2.5 px-3 font-medium text-right">Gross P&amp;L</th>
                <th className="py-2.5 px-3 font-medium text-right">Est. Tax</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {simulation.matchedLots.map((lot) => (
                <tr key={lot.lotId} className="hover:bg-surface-muted/40">
                  <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                    {lot.acquiredDateStr}
                    {lot.shortTermEnglobamentoFlag && (
                      <span className="ml-1.5 px-1 py-0.5 rounded bg-signal/12 text-signal text-[10px] font-sans font-semibold">
                        &lt;365d
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    {formatNum(lot.matchedQty, 4)}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap text-foreground-muted">
                    {lot.holdingDays}d ({lot.holdingYears.toFixed(1)}y)
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono">
                    {lot.exclusionRatePct}%
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    {formatEur(lot.originalCostEur)}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    {formatEur(lot.proceedsEur)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right whitespace-nowrap font-medium ${
                      lot.grossGainLossEur >= 0 ? "text-positive" : "text-negative"
                    }`}
                  >
                    {formatEur(lot.grossGainLossEur, true)} (
                    {formatPct(
                      lot.originalCostEur > 0
                        ? (lot.grossGainLossEur / lot.originalCostEur) * 100
                        : 0
                    )}
                    )
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap font-semibold">
                    {formatEur(lot.estimatedTaxEur)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Gemini Verdict Drawer */}
      {verdictMemo && (
        <div className="rounded-xl border border-border bg-background p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border">
            <div className="flex items-center gap-2 text-xs">
              <Sparkles className="w-3.5 h-3.5 text-signal" />
              <span className="font-bold">Gemini Pre-Trade Tax Verdict</span>
              {verdictMeta && (
                <span className="font-mono text-[11px] text-foreground-muted">
                  · {verdictMeta.modelLabel}
                  {verdictMeta.cached ? " (Cached 24h)" : ""}
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={verdictLoading}
              onClick={() => void runGeminiVerdict(true)}
              className="inline-flex items-center gap-1 text-[11px] text-foreground-muted hover:text-foreground cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${verdictLoading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
          <MarkdownRenderer content={verdictMemo} />
        </div>
      )}
    </section>
  );
}
