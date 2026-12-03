"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Save,
  Plus,
  Trash2,
  Sparkles,
  Zap,
  Brain,
  RefreshCw,
  Check,
  Copy,
  AlertTriangle,
  Scale,
  ArrowRight,
  SlidersHorizontal,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { computeDcaPlan } from "@/lib/dca-math";
import { formatEur, formatNum } from "@/lib/format";
import type { DcaPlanResult, EnrichedPosition, WatchlistItem } from "@/lib/types";

interface EditableTarget {
  symbol: string;
  isin: string | null;
  name: string;
  targetWeightPct: number;
  isHeld: boolean;
}

interface PlannerBootstrapResponse {
  plan: DcaPlanResult;
  hasSavedTargets: boolean;
  savedMonthlyContributionEur: number;
  geminiConfigured: boolean;
  dataSource: string;
  documentsCount: number;
  watchlist: WatchlistItem[];
}

const AMOUNT_PRESETS = [250, 500, 1000, 1500, 2500];

export default function DcaPlannerPage() {
  const [positions, setPositions] = useState<
    Array<
      Pick<
        EnrichedPosition,
        "yahooSymbol" | "isin" | "name" | "assetType" | "currentPriceEur" | "marketValueEur"
      >
    >
  >([]);
  const [freeCashEur, setFreeCashEur] = useState(0);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [targets, setTargets] = useState<EditableTarget[]>([]);
  const [monthlyInput, setMonthlyInput] = useState("500");
  const [includeFreeCash, setIncludeFreeCash] = useState(false);

  const [newSymbol, setNewSymbol] = useState("");
  const [newName, setNewName] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [copiedOrders, setCopiedOrders] = useState(false);

  const [modelTier, setModelTier] = useState<"fast" | "deep">("fast");
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewMemo, setReviewMemo] = useState<string | null>(null);
  const [reviewMeta, setReviewMeta] = useState<{
    modelLabel: string;
    configured: boolean;
    cached: boolean;
  } | null>(null);

  const loadPlanner = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/planner");
      const json = (await res.json()) as PlannerBootstrapResponse;
      if (json.plan) {
        const heldSet = new Set(
          json.plan.rows.filter((r) => r.currentValueEur > 0).map((r) => r.symbol)
        );
        setPositions(
          json.plan.rows
            .filter((r) => r.currentValueEur > 0)
            .map((r) => ({
              yahooSymbol: r.symbol,
              isin: r.isin ?? "",
              name: r.name,
              assetType: (r.assetType as EnrichedPosition["assetType"]) || "ETF",
              currentPriceEur: r.currentPriceEur,
              marketValueEur: r.currentValueEur,
            }))
        );
        setFreeCashEur(json.plan.freeCashEur);
        const urlMonthly =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("monthly")
            : null;
        const parsedUrlMonthly = urlMonthly ? Number(urlMonthly) : NaN;
        if (Number.isFinite(parsedUrlMonthly) && parsedUrlMonthly > 0) {
          setMonthlyInput(String(Math.round(parsedUrlMonthly)));
        } else {
          setMonthlyInput(String(json.savedMonthlyContributionEur ?? 500));
        }
        setWatchlist(json.watchlist ?? []);
        setTargets(
          json.plan.rows.map((r) => ({
            symbol: r.symbol,
            isin: r.isin,
            name: r.name,
            targetWeightPct: r.targetWeightPct,
            isHeld: heldSet.has(r.symbol),
          }))
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void loadPlanner();
    });
    return () => window.cancelAnimationFrame(id);
  }, [loadPlanner]);

  const monthlyNum = Math.max(0, Number(monthlyInput.replace(",", ".")) || 0);

  const livePlan = useMemo(() => {
    return computeDcaPlan({
      positions,
      targets: targets.map((t) => ({
        symbol: t.symbol,
        isin: t.isin,
        name: t.name,
        targetWeightPct: t.targetWeightPct,
      })),
      monthlyContributionEur: monthlyNum,
      freeCashEur,
      includeFreeCash,
    });
  }, [positions, targets, monthlyNum, freeCashEur, includeFreeCash]);

  const targetSum = useMemo(
    () => Math.round(targets.reduce((s, t) => s + (Number(t.targetWeightPct) || 0), 0) * 100) / 100,
    [targets]
  );

  const updateTargetPct = (symbol: string, val: string) => {
    const parsed = Math.max(0, Math.min(100, Number(val.replace(",", ".")) || 0));
    setTargets((prev) =>
      prev.map((t) => (t.symbol === symbol ? { ...t, targetWeightPct: parsed } : t))
    );
    setSavedNotice(null);
  };

  const applyEqualWeight = () => {
    if (targets.length === 0) return;
    const base = Math.floor((100 / targets.length) * 100) / 100;
    setTargets((prev) =>
      prev.map((t, idx) => ({
        ...t,
        targetWeightPct:
          idx === prev.length - 1
            ? Math.round((100 - base * (prev.length - 1)) * 100) / 100
            : base,
      }))
    );
    setSavedNotice(null);
  };

  const applyCurrentWeights = () => {
    const total = positions.reduce((s, p) => s + p.marketValueEur, 0);
    if (total <= 0) return;
    const bySym = new Map(positions.map((p) => [p.yahooSymbol.toUpperCase(), p.marketValueEur]));
    setTargets((prev) =>
      prev.map((t) => ({
        ...t,
        targetWeightPct: Math.round(((bySym.get(t.symbol) ?? 0) / total) * 10000) / 100,
      }))
    );
    setSavedNotice(null);
  };

  const normalizeTargetsTo100 = () => {
    const sum = targets.reduce((s, t) => s + t.targetWeightPct, 0);
    if (sum <= 0) {
      applyEqualWeight();
      return;
    }
    let acc = 0;
    setTargets((prev) =>
      prev.map((t, idx) => {
        if (idx === prev.length - 1) {
          return { ...t, targetWeightPct: Math.max(0, Math.round((100 - acc) * 100) / 100) };
        }
        const scaled = Math.round(((t.targetWeightPct / sum) * 100) * 100) / 100;
        acc += scaled;
        return { ...t, targetWeightPct: scaled };
      })
    );
    setSavedNotice(null);
  };

  const handleAddTarget = (e: React.FormEvent) => {
    e.preventDefault();
    const sym = newSymbol.trim().toUpperCase();
    if (!sym) return;
    if (targets.some((t) => t.symbol === sym)) {
      setNewSymbol("");
      setNewName("");
      return;
    }
    setTargets((prev) => [
      ...prev,
      {
        symbol: sym,
        isin: null,
        name: newName.trim() || sym,
        targetWeightPct: 0,
        isHeld: false,
      },
    ]);
    setNewSymbol("");
    setNewName("");
    setSavedNotice(null);
  };

  const handleRemoveTarget = (symbol: string) => {
    setTargets((prev) => prev.filter((t) => t.symbol !== symbol));
    setSavedNotice(null);
  };

  const handleSaveTargets = async () => {
    setSaving(true);
    setSavedNotice(null);
    try {
      const res = await fetch("/api/planner", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targets: targets.map((t) => ({
            symbol: t.symbol,
            isin: t.isin,
            name: t.name,
            targetWeightPct: t.targetWeightPct,
          })),
          monthlyContributionEur: monthlyNum,
          includeFreeCash,
        }),
      });
      if (res.ok) {
        setSavedNotice("Target mix & monthly cadence saved to SQLite.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCopyOrders = async () => {
    const activeBuys = livePlan.rows.filter((r) => r.buyAmountEur > 0);
    const lines = [
      `T212 Buy-Only DCA Plan — Deployable: ${formatEur(livePlan.deployableCashEur)} (€0 IRS tax)`,
      ...activeBuys.map(
        (r) =>
          `BUY ${r.symbol}: ${formatEur(r.buyAmountEur)}${r.estimatedShares !== null ? ` (~${formatNum(r.estimatedShares, 4)} shares)` : ""} [${r.currentWeightPct.toFixed(1)}% -> ${r.projectedWeightPct.toFixed(1)}% vs ${r.targetWeightPct.toFixed(1)}% target]`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedOrders(true);
      window.setTimeout(() => setCopiedOrders(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const handleRunReview = async (force = false) => {
    setReviewLoading(true);
    try {
      const res = await fetch("/api/planner/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targets: targets.map((t) => ({
            symbol: t.symbol,
            isin: t.isin,
            name: t.name,
            targetWeightPct: t.targetWeightPct,
          })),
          monthlyContributionEur: monthlyNum,
          includeFreeCash,
          modelTier,
          force,
        }),
      });
      const json = (await res.json()) as {
        memo?: string;
        modelLabel?: string;
        configured?: boolean;
        cached?: boolean;
        error?: string;
      };
      setReviewMemo(json.memo || json.error || "Unable to generate allocation review.");
      setReviewMeta({
        modelLabel: json.modelLabel || "Gemini 4",
        configured: Boolean(json.configured),
        cached: Boolean(json.cached),
      });
    } finally {
      setReviewLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-24 rounded-xl border border-border bg-surface animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 rounded-xl border border-border bg-surface animate-pulse" />
          ))}
        </div>
        <div className="h-80 rounded-xl border border-border bg-surface animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Contribution Controls */}
      <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-foreground" />
              <h2 className="text-base font-bold tracking-tight">
                Smart Monthly DCA &amp; Buy-Only Rebalance Planner
              </h2>
            </div>
            <p className="text-xs text-foreground-muted mt-1 max-w-2xl">
              Allocates your incoming cash strictly to underweight holdings using exact water-filling
              math — bringing your portfolio closer to target with{" "}
              <strong className="text-foreground">€0 realized Portugal IRS capital gains tax</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyOrders}
              disabled={livePlan.deployableCashEur <= 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-background hover:bg-surface-muted text-xs font-medium disabled:opacity-40 cursor-pointer"
            >
              {copiedOrders ? (
                <>
                  <Check className="w-3.5 h-3.5 text-positive" />
                  Copied Orders
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Buy Sheet
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleSaveTargets}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? "Saving..." : "Save Targets"}
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-medium text-foreground-muted">
              Monthly Contribution
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-foreground-muted">
                €
              </span>
              <input
                type="number"
                min={0}
                step={50}
                value={monthlyInput}
                onChange={(e) => {
                  setMonthlyInput(e.target.value);
                  setSavedNotice(null);
                }}
                className="w-32 pl-7 pr-3 py-1.5 rounded-lg border border-border bg-background text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-foreground/20"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {AMOUNT_PRESETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    setMonthlyInput(String(amt));
                    setSavedNotice(null);
                  }}
                  className={`px-2 py-1 rounded-md text-[11px] font-mono tabular-nums cursor-pointer transition-colors ${
                    Math.abs(monthlyNum - amt) < 0.01
                      ? "bg-accent text-accent-foreground font-semibold"
                      : "bg-surface-muted text-foreground-muted hover:text-foreground"
                  }`}
                >
                  €{amt}
                </button>
              ))}
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeFreeCash}
              onChange={(e) => setIncludeFreeCash(e.target.checked)}
              className="rounded border-border accent-foreground"
            />
            <span className="text-foreground-muted">
              Include T212 Free Cash (
              <strong className="text-foreground tabular-nums">{formatEur(freeCashEur)}</strong>)
            </span>
          </label>
        </div>

        {savedNotice && (
          <div className="text-xs text-positive flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            <span>{savedNotice}</span>
          </div>
        )}
      </div>

      {/* 4-Column Swiss KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="text-[11px] uppercase tracking-[0.06em] text-foreground-muted">
            Deployable Cash (Buy-Only)
          </div>
          <div className="text-2xl font-bold tracking-tight tabular-nums mt-1.5">
            {formatEur(livePlan.deployableCashEur)}
          </div>
          <div className="text-[11px] text-foreground-muted mt-1 tabular-nums">
            Portfolio {formatEur(livePlan.currentPortfolioValueEur)} →{" "}
            {formatEur(livePlan.projectedPortfolioValueEur)}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="text-[11px] uppercase tracking-[0.06em] text-foreground-muted">
            Portfolio Drift (Half-L1)
          </div>
          <div className="text-2xl font-bold tracking-tight tabular-nums mt-1.5 flex items-center gap-2">
            <span>{livePlan.totalDriftBeforePct.toFixed(1)}%</span>
            <ArrowRight className="w-4 h-4 text-foreground-muted" />
            <span className="text-positive">{livePlan.totalDriftAfterPct.toFixed(1)}%</span>
          </div>
          <div className="text-[11px] text-foreground-muted mt-1 tabular-nums">
            {livePlan.driftReductionPct > 0
              ? `-${livePlan.driftReductionPct.toFixed(2)} pp closer to target`
              : "Already aligned or €0 contribution"}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="text-[11px] uppercase tracking-[0.06em] text-foreground-muted">
            Sells Avoided (PT IRS)
          </div>
          <div className="text-2xl font-bold tracking-tight tabular-nums mt-1.5">
            {formatEur(livePlan.sellVolumeAvoidedEur)}
          </div>
          <div className="text-[11px] text-positive mt-1 font-medium">
            €0.00 realized capital gains tax
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="text-[11px] uppercase tracking-[0.06em] text-foreground-muted">
            Est. Months to 0% Drift
          </div>
          <div className="text-2xl font-bold tracking-tight tabular-nums mt-1.5">
            {livePlan.estimatedMonthsToZeroDrift === null
              ? "—"
              : livePlan.estimatedMonthsToZeroDrift === 0
                ? "0 mo"
                : `${livePlan.estimatedMonthsToZeroDrift} mo`}
          </div>
          <div className="text-[11px] text-foreground-muted mt-1">
            {livePlan.estimatedMonthsToZeroDrift === null
              ? "0%-target holding or €0 monthly"
              : `At €${monthlyNum.toLocaleString("en-IE")}/mo (constant prices)`}
          </div>
        </div>
      </div>

      {/* Warnings */}
      {livePlan.warnings.length > 0 && (
        <div className="rounded-xl border border-signal/35 bg-signal/5 px-4 py-3 flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-signal shrink-0 mt-0.5" />
          <div className="space-y-1">
            {livePlan.warnings.map((w, idx) => (
              <p key={idx} className="text-foreground">
                {w}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Target Allocation & Buy-Only Order Sheet */}
      <section className="rounded-xl border border-border bg-surface overflow-hidden">
        <div className="p-5 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold tracking-tight flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-foreground-muted" />
              Target Allocation &amp; Buy-Only Order Sheet
            </h3>
            <p className="text-xs text-foreground-muted mt-0.5">
              Edit target weights below — orders recalculate instantaneously. Target sum:{" "}
              <strong
                className={`font-mono tabular-nums ${
                  Math.abs(targetSum - 100) > 0.05 ? "text-signal" : "text-positive"
                }`}
              >
                {targetSum.toFixed(2)}%
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={applyEqualWeight}
              className="px-2.5 py-1.5 rounded-lg border border-border hover:bg-surface-muted text-foreground-muted hover:text-foreground cursor-pointer"
            >
              Equal Weight
            </button>
            <button
              type="button"
              onClick={applyCurrentWeights}
              className="px-2.5 py-1.5 rounded-lg border border-border hover:bg-surface-muted text-foreground-muted hover:text-foreground cursor-pointer"
            >
              Match Current
            </button>
            <button
              type="button"
              onClick={normalizeTargetsTo100}
              className="px-2.5 py-1.5 rounded-lg border border-border hover:bg-surface-muted text-foreground-muted hover:text-foreground cursor-pointer"
            >
              Normalize 100%
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-surface-muted/50 text-[11px] uppercase tracking-[0.05em] text-foreground-muted">
                <th className="py-3 px-4 font-medium">Instrument</th>
                <th className="py-3 px-3 font-medium text-right">Current EUR</th>
                <th className="py-3 px-3 font-medium text-right">Current %</th>
                <th className="py-3 px-3 font-medium text-right">Target %</th>
                <th className="py-3 px-3 font-medium text-right">Drift</th>
                <th className="py-3 px-4 font-medium text-right">Buy-Only Order</th>
                <th className="py-3 px-3 font-medium text-right">After %</th>
                <th className="py-3 px-4 font-medium text-right">Full Rebal. Δ</th>
                <th className="py-3 px-2 font-medium w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {livePlan.rows.map((row) => {
                const editable = targets.find((t) => t.symbol === row.symbol);
                const rawTargetVal = editable?.targetWeightPct ?? row.targetWeightPct;
                const canRemove = editable && !editable.isHeld;
                return (
                  <tr key={row.symbol} className="hover:bg-surface-muted/40 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-foreground">{row.symbol}</span>
                        {row.isOverweight && (
                          <span className="px-1.5 py-0.5 rounded bg-signal/12 text-signal text-[10px] font-semibold">
                            Overweight
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-foreground-muted truncate max-w-[210px]">
                        {row.name}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      {formatEur(row.currentValueEur)}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap text-foreground-muted">
                      {row.currentWeightPct.toFixed(1)}%
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          value={rawTargetVal}
                          onChange={(e) => updateTargetPct(row.symbol, e.target.value)}
                          className="w-16 px-2 py-1 rounded-md border border-border bg-background text-right font-mono font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-foreground/20"
                          aria-label={`Target percentage for ${row.symbol}`}
                        />
                        <span className="text-foreground-muted">%</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <span
                        className={
                          row.driftBeforePct > 0.5
                            ? "text-signal font-semibold"
                            : row.driftBeforePct < -0.5
                              ? "text-foreground font-semibold"
                              : "text-foreground-muted"
                        }
                      >
                        {row.driftBeforePct >= 0 ? "+" : ""}
                        {row.driftBeforePct.toFixed(1)}%
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {row.buyAmountEur > 0 ? (
                        <div>
                          <div className="font-bold text-foreground">
                            {formatEur(row.buyAmountEur)}
                          </div>
                          {row.estimatedShares !== null && (
                            <div className="text-[10px] text-foreground-muted">
                              ~{formatNum(row.estimatedShares, 4)} sh
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-foreground-muted">€0.00 (hold)</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="font-medium">{row.projectedWeightPct.toFixed(1)}%</div>
                      <div className="w-16 h-1.5 rounded-full bg-surface-muted overflow-hidden ml-auto mt-1">
                        <div
                          className={`h-full rounded-full ${
                            row.driftAfterPct > 1 ? "bg-signal" : "bg-foreground"
                          }`}
                          style={{ width: `${Math.min(100, row.projectedWeightPct)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <span
                        className={
                          row.fullRebalanceDeltaEur < -1
                            ? "text-signal"
                            : row.fullRebalanceDeltaEur > 1
                              ? "text-positive"
                              : "text-foreground-muted"
                        }
                      >
                        {formatEur(row.fullRebalanceDeltaEur, true)}
                      </span>
                    </td>
                    <td className="py-3 px-2 text-right">
                      {canRemove && (
                        <button
                          type="button"
                          onClick={() => handleRemoveTarget(row.symbol)}
                          className="p-1 rounded hover:bg-surface-muted text-foreground-muted hover:text-signal cursor-pointer"
                          title="Remove planned ticker"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Add Planned Target Row */}
        <div className="p-4 border-t border-border bg-surface-muted/30 flex flex-wrap items-center justify-between gap-3">
          <form onSubmit={handleAddTarget} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newSymbol}
              onChange={(e) => setNewSymbol(e.target.value)}
              placeholder="Add target ticker (e.g. AGGH.AS)"
              className="w-48 px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-mono focus:outline-none focus:ring-2 focus:ring-foreground/20"
            />
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Label (optional)"
              className="w-44 px-3 py-1.5 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-foreground/20"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-muted text-xs font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Asset
            </button>
          </form>

          {watchlist.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-foreground-muted">
              <span>From watchlist:</span>
              {watchlist.slice(0, 4).map((w) => {
                const exists = targets.some((t) => t.symbol === w.yahooSymbol.toUpperCase());
                if (exists) return null;
                return (
                  <button
                    key={w.yahooSymbol}
                    type="button"
                    onClick={() => {
                      setTargets((prev) => [
                        ...prev,
                        {
                          symbol: w.yahooSymbol.toUpperCase(),
                          isin: w.isin,
                          name: w.name,
                          targetWeightPct: 0,
                          isHeld: false,
                        },
                      ]);
                    }}
                    className="px-2 py-0.5 rounded bg-surface border border-border hover:bg-surface-muted font-mono text-foreground cursor-pointer"
                  >
                    + {w.yahooSymbol}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Gemini Allocation Coach */}
      <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-foreground" />
              <h3 className="text-sm font-bold tracking-tight">Gemini Monthly Allocation Memo</h3>
            </div>
            <p className="text-xs text-foreground-muted mt-0.5">
              Reviews your exact buy-only orders, diversification, FX/TER drag, and Portugal UCITS
              tax efficiency (cached 24h in SQLite).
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

            {reviewMemo && (
              <button
                type="button"
                onClick={() => handleRunReview(true)}
                disabled={reviewLoading}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-border hover:bg-surface-muted text-xs font-medium disabled:opacity-50 cursor-pointer"
                title="Bypass 24h cache and regenerate"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            )}

            <button
              type="button"
              onClick={() => handleRunReview(false)}
              disabled={reviewLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {reviewLoading ? "Analyzing Plan..." : "Generate Allocation Memo"}
            </button>
          </div>
        </div>

        {reviewMemo ? (
          <div className="rounded-xl border border-border bg-surface-muted/40 p-5">
            {reviewMeta && (
              <div className="flex flex-wrap items-center gap-2 mb-3 text-[11px] text-foreground-muted">
                <span className="font-mono font-semibold text-foreground">
                  {reviewMeta.modelLabel}
                </span>
                {reviewMeta.cached && (
                  <span className="px-2 py-0.5 rounded bg-surface border border-border">
                    Cached (0 tokens)
                  </span>
                )}
                {!reviewMeta.configured && (
                  <span className="px-2 py-0.5 rounded bg-signal/12 text-signal">
                    Local Quantitative Preview
                  </span>
                )}
              </div>
            )}
            <MarkdownRenderer content={reviewMemo} />
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-foreground-muted">
            Set your target weights above and click <strong>Generate Allocation Memo</strong> for a
            concise Gemini review of your monthly buy-only plan.
          </div>
        )}
      </section>
    </div>
  );
}
