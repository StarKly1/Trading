"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Globe2,
  Layers,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Zap,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { formatEur, formatPct } from "@/lib/format";
import type { PortfolioRiskXRay as PortfolioRiskXRayType } from "@/lib/types";

interface XRayApiResponse {
  xray: PortfolioRiskXRayType;
  cachedMemo?: {
    memo: string;
    modelLabel: string;
    configured: boolean;
    cached: boolean;
    generatedAt: string;
  } | null;
  geminiConfigured: boolean;
}

function corrCellClass(val: number, isDiag: boolean): string {
  if (isDiag) return "bg-surface-muted text-foreground-muted font-mono";
  if (val >= 0.75) return "bg-signal/18 text-signal font-bold font-mono";
  if (val >= 0.35) return "bg-signal/8 text-foreground font-mono";
  if (val <= 0.05) return "bg-positive/12 text-positive font-semibold font-mono";
  return "bg-background text-foreground-muted font-mono";
}

export function PortfolioRiskXRay({
  modelTier,
  onModelTierChange,
}: {
  modelTier: "fast" | "deep";
  onModelTierChange: (tier: "fast" | "deep") => void;
}) {
  const [xray, setXray] = useState<PortfolioRiskXRayType | null>(null);
  const [loading, setLoading] = useState(true);
  const [memo, setMemo] = useState<string | null>(null);
  const [memoMeta, setMemoMeta] = useState<{
    modelLabel: string;
    cached: boolean;
    generatedAt: string;
  } | null>(null);
  const [memoLoading, setMemoLoading] = useState(false);

  const loadXRay = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/analyst/xray?modelTier=${modelTier}`);
      const json = (await res.json()) as XRayApiResponse;
      if (json.xray) {
        setXray(json.xray);
        if (json.cachedMemo) {
          setMemo(json.cachedMemo.memo);
          setMemoMeta({
            modelLabel: json.cachedMemo.modelLabel,
            cached: true,
            generatedAt: json.cachedMemo.generatedAt,
          });
        }
      }
    } finally {
      setLoading(false);
    }
  }, [modelTier]);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void loadXRay();
    });
    return () => window.cancelAnimationFrame(id);
  }, [loadXRay]);

  const generateMemo = async (forceRefresh = false) => {
    setMemoLoading(true);
    try {
      const res = await fetch("/api/analyst/xray", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelTier, forceRefresh }),
      });
      const json = (await res.json()) as {
        xray?: PortfolioRiskXRayType;
        memo?: string;
        modelLabel?: string;
        cached?: boolean;
        generatedAt?: string;
        error?: string;
      };
      if (json.xray) setXray(json.xray);
      setMemo(json.memo || json.error || "Unable to generate X-Ray memo.");
      setMemoMeta({
        modelLabel: json.modelLabel || "Gemini",
        cached: Boolean(json.cached),
        generatedAt: json.generatedAt || new Date().toISOString(),
      });
    } finally {
      setMemoLoading(false);
    }
  };

  if (loading || !xray) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl border border-border bg-surface animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl border border-border bg-surface animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
            Diversification Score
          </div>
          <div className="text-2xl font-bold tracking-tight mt-1">
            {xray.concentration.diversificationScore}
            <span className="text-sm font-normal text-foreground-muted">/100</span>
          </div>
          <div className="text-xs text-foreground-muted mt-0.5">
            {xray.concentration.diversificationLabel}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
            Avg Pairwise Corr.
          </div>
          <div
            className={`text-2xl font-bold tracking-tight mt-1 ${
              xray.correlation.weightedAvgPairwiseCorr <= 0.35
                ? "text-positive"
                : xray.correlation.weightedAvgPairwiseCorr >= 0.75
                  ? "text-signal"
                  : "text-foreground"
            }`}
          >
            {xray.correlation.weightedAvgPairwiseCorr.toFixed(2)}
          </div>
          <div className="text-xs text-foreground-muted mt-0.5">
            Effective bets: {xray.concentration.effectiveHoldings.toFixed(2)}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
            Hidden Economic USD
          </div>
          <div className="text-2xl font-bold tracking-tight mt-1 whitespace-nowrap">
            {xray.unhedgedUsdPct.toFixed(1)}%
          </div>
          <div className="text-xs text-foreground-muted mt-0.5 whitespace-nowrap">
            {formatEur(xray.unhedgedUsdEur)} unhedged USD risk
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
            KID / Factsheet Data
          </div>
          <div className="text-2xl font-bold tracking-tight mt-1">
            {xray.kidDocumentsUsed}
            <span className="text-sm font-normal text-foreground-muted">
              {" "}
              doc{xray.kidDocumentsUsed === 1 ? "" : "s"}
            </span>
          </div>
          <div className="text-xs text-foreground-muted mt-0.5">
            {xray.kidDocumentsUsed > 0
              ? "Blended with institutional priors"
              : "Using UCITS institutional priors"}
          </div>
        </div>
      </div>

      {/* Overlap & Hidden Risk Flags */}
      {xray.overlapFlags.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {xray.overlapFlags.map((flag, idx) => (
            <div
              key={idx}
              className={`rounded-xl border p-4 flex items-start gap-3 text-xs ${
                flag.severity === "warn"
                  ? "border-signal/35 bg-signal/5"
                  : "border-border bg-surface"
              }`}
            >
              {flag.severity === "warn" ? (
                <AlertTriangle className="w-4 h-4 text-signal shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-positive shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-bold text-foreground">{flag.title}</div>
                <p className="text-foreground-muted mt-1 leading-relaxed">{flag.detail}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Listing vs Economic FX + Macro Sleeves */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* True FX Look-Through */}
        <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Globe2 className="w-4 h-4 text-signal" />
                Listing Currency vs. Economic FX Exposure
              </h3>
              <p className="text-xs text-foreground-muted mt-0.5">
                EUR-traded UCITS ETFs still carry underlying USD / global currency exposure
              </p>
            </div>
          </div>

          <div className="space-y-3 tabular-nums">
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted font-medium">
              True Economic Currency Mix
            </div>
            {xray.economicFxExposure.map((item, idx) => (
              <div key={item.label} className="space-y-1">
                <div className="flex items-baseline justify-between text-xs">
                  <span className="font-mono font-semibold">
                    {item.label}
                    <span className="ml-2 text-[10px] font-sans font-normal text-foreground-muted">
                      ({item.source === "kid" ? "KID-backed" : item.source === "prior" ? "UCITS prior" : "Direct"})
                    </span>
                  </span>
                  <span className="whitespace-nowrap">
                    <span className="text-foreground-muted mr-2">{formatEur(item.valueEur)}</span>
                    <strong>{item.weightPct.toFixed(1)}%</strong>
                  </span>
                </div>
                <div className="h-1.5 rounded-xs bg-surface-muted overflow-hidden">
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.max(2, item.weightPct)}%`,
                      backgroundColor: item.label === "USD" ? "var(--signal)" : idx === 0 ? "var(--ink-1)" : "var(--ink-3)",
                    }}
                  />
                </div>
              </div>
            ))}

            <div className="pt-2 border-t border-border text-[11px] text-foreground-muted flex flex-wrap gap-3">
              <span>Listing currency:</span>
              {xray.listingCurrencyExposure.map((l) => (
                <span key={l.label} className="font-mono text-foreground">
                  {l.label} {l.weightPct.toFixed(1)}%
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Macro Sleeves & Decorrelation */}
        <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
          <div className="pb-3 border-b border-border">
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-signal" />
              Macro Risk Sleeves
            </h3>
            <p className="text-xs text-foreground-muted mt-0.5">
              True return-driver buckets across equities, trend/CTA, ILS/cat bonds, and cash
            </p>
          </div>
          <div className="space-y-3 tabular-nums">
            {xray.sleeveExposure.map((s, idx) => (
              <div key={s.sleeve} className="space-y-1">
                <div className="flex items-baseline justify-between text-xs gap-2">
                  <span className="font-semibold truncate">
                    {s.sleeve}
                    <span className="ml-2 text-[11px] font-mono font-normal text-foreground-muted">
                      {s.holdings.join(", ")}
                    </span>
                  </span>
                  <span className="shrink-0 whitespace-nowrap">
                    <span className="text-foreground-muted mr-2">{formatEur(s.valueEur)}</span>
                    <strong>{s.weightPct.toFixed(1)}%</strong>
                  </span>
                </div>
                <div className="h-1.5 rounded-xs bg-surface-muted overflow-hidden">
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.max(2, s.weightPct)}%`,
                      backgroundColor: idx === 1 ? "var(--signal)" : "var(--ink-1)",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Pairwise Correlation Matrix */}
      {xray.correlation.labels.length >= 2 && (
        <section className="rounded-xl border border-border bg-surface p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-signal" />
                Pairwise Expected Correlation Matrix
              </h3>
              <p className="text-xs text-foreground-muted mt-0.5">
                Green (&le;0.05) indicates strong crisis decorrelation; Vermilion (&ge;0.75) marks overlapping risk
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse tabular-nums">
              <thead>
                <tr>
                  <th className="py-2 px-3 text-left text-[11px] text-foreground-muted font-medium">
                    Holding
                  </th>
                  {xray.correlation.labels.map((lbl, idx) => (
                    <th key={lbl} className="py-2 px-2 text-center font-mono font-semibold">
                      <div>{lbl}</div>
                      <div className="text-[10px] font-normal text-foreground-muted">
                        {xray.correlation.weightsPct[idx]}%
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {xray.correlation.labels.map((rowLbl, rIdx) => (
                  <tr key={rowLbl}>
                    <td className="py-2 px-3 font-mono font-semibold whitespace-nowrap">
                      {rowLbl}
                      <span className="ml-2 text-[10px] font-sans font-normal text-foreground-muted">
                        {xray.correlation.sleeves[rIdx]}
                      </span>
                    </td>
                    {xray.correlation.matrix[rIdx].map((val, cIdx) => (
                      <td
                        key={`${rowLbl}-${cIdx}`}
                        className={`py-2 px-2 text-center border border-border/60 ${corrCellClass(
                          val,
                          rIdx === cIdx
                        )}`}
                      >
                        {val.toFixed(2)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Stress Tests */}
      <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
        <div className="pb-3 border-b border-border">
          <h3 className="text-sm font-bold flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-signal" />
            Macro Stress-Test Scenarios
          </h3>
          <p className="text-xs text-foreground-muted mt-0.5">
            Deterministic EUR impact estimates across equity, currency, rate, and catastrophe shocks
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 tabular-nums">
          {xray.stressTests.map((st) => (
            <div key={st.id} className="rounded-lg border border-border bg-background p-4 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="font-bold text-xs text-foreground">{st.name}</div>
                <div
                  className={`text-xs font-mono font-bold whitespace-nowrap ${
                    st.estimatedImpactEur >= 0 ? "text-positive" : "text-negative"
                  }`}
                >
                  {formatEur(st.estimatedImpactEur, true)} ({formatPct(st.estimatedImpactPct)})
                </div>
              </div>
              <p className="text-[11px] text-foreground-muted leading-relaxed">{st.description}</p>
              <div className="text-[11px] text-foreground pt-1 flex items-center justify-between gap-2 border-t border-border/60">
                <span className="truncate text-foreground-muted">{st.driverNote}</span>
                <span className="font-mono shrink-0 whitespace-nowrap">
                  Post: <strong>{formatEur(st.projectedValueEur)}</strong>
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Gemini Risk X-Ray Memo */}
      <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-signal" />
              Gemini Institutional Risk X-Ray Memo
            </h3>
            <p className="text-xs text-foreground-muted mt-0.5">
              Cached 7 days in local SQLite per portfolio &amp; KID fingerprint to save API quota
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-0.5 rounded-lg bg-background border border-border text-xs">
              <button
                type="button"
                onClick={() => onModelTierChange("fast")}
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
                onClick={() => onModelTierChange("deep")}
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
              disabled={memoLoading}
              onClick={() => void generateMemo(Boolean(memo))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {memoLoading ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {memoLoading ? "Analyzing..." : memo ? "Regenerate X-Ray Memo" : "Generate Risk Memo"}
            </button>
          </div>
        </div>

        {memo ? (
          <div className="space-y-2">
            {memoMeta && (
              <div className="text-[11px] font-mono text-foreground-muted">
                {memoMeta.modelLabel} · {memoMeta.cached ? "Cached (7d SQLite)" : "Fresh"} ·{" "}
                {new Date(memoMeta.generatedAt).toLocaleString()}
              </div>
            )}
            <MarkdownRenderer content={memo} />
          </div>
        ) : (
          <div className="py-6 text-center text-xs text-foreground-muted">
            Click <strong className="text-foreground">Generate Risk Memo</strong> to run a grounded
            Gemini institutional commentary over your correlation matrix, hidden USD exposure, and
            stress tests.
          </div>
        )}
      </section>
    </div>
  );
}
