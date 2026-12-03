"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Brain,
  Check,
  PiggyBank,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wallet,
  Zap,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { SavingsGuardrailPanel } from "@/components/SavingsGuardrailPanel";
import { ALL_CASHFLOW_CATEGORIES } from "@/lib/cashflow-parser";
import { formatEur } from "@/lib/format";
import type { CashflowAnalytics, CashflowCategory, CashflowTransaction } from "@/lib/types";

interface CashflowBootstrapResponse {
  transactions: CashflowTransaction[];
  analytics: CashflowAnalytics;
  settings: {
    emergencyFundEur: number;
    emergencyTargetMonths: number;
  };
  geminiConfigured: boolean;
}

export default function CashflowPage() {
  const [transactions, setTransactions] = useState<CashflowTransaction[]>([]);
  const [analytics, setAnalytics] = useState<CashflowAnalytics | null>(null);
  const [efInput, setEfInput] = useState("0");
  const [efMonthsInput, setEfMonthsInput] = useState("6");
  const [loading, setLoading] = useState(true);
  const [savingEf, setSavingEf] = useState(false);
  const [efSaved, setEfSaved] = useState(false);

  // Manual entry form
  const [entryType, setEntryType] = useState<"expense" | "income">("expense");
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [entryDesc, setEntryDesc] = useState("");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryCategory, setEntryCategory] = useState<CashflowCategory>("Groceries");
  const [entryEssential, setEntryEssential] = useState(true);
  const [entryRecurring, setEntryRecurring] = useState(false);
  const [addingEntry, setAddingEntry] = useState(false);

  // CSV upload
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [categorizing, setCategorizing] = useState(false);

  // Gemini Coach
  const [modelTier, setModelTier] = useState<"fast" | "deep">("fast");
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewMemo, setReviewMemo] = useState<string | null>(null);
  const [reviewMeta, setReviewMeta] = useState<{
    modelLabel: string;
    cached: boolean;
  } | null>(null);

  const loadCashflow = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/cashflow");
      const json = (await res.json()) as CashflowBootstrapResponse;
      setTransactions(json.transactions ?? []);
      setAnalytics(json.analytics ?? null);
      if (json.settings) {
        setEfInput(String(json.settings.emergencyFundEur));
        setEfMonthsInput(String(json.settings.emergencyTargetMonths));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void loadCashflow();
    });
    return () => window.cancelAnimationFrame(id);
  }, [loadCashflow]);

  const handleSaveEmergencyFund = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEf(true);
    setEfSaved(false);
    try {
      const res = await fetch("/api/cashflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_settings",
          emergencyFundEur: Math.max(0, Number(efInput.replace(",", ".")) || 0),
          emergencyTargetMonths: Math.max(1, Math.min(24, Number(efMonthsInput) || 6)),
        }),
      });
      const json = (await res.json()) as { analytics?: CashflowAnalytics };
      if (json.analytics) setAnalytics(json.analytics);
      setEfSaved(true);
    } finally {
      setSavingEf(false);
    }
  };

  const handleAddTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawAmt = Math.abs(Number(entryAmount.replace(",", ".")) || 0);
    if (!entryDesc.trim() || rawAmt <= 0) return;

    const signedAmt = entryType === "income" ? rawAmt : -rawAmt;
    setAddingEntry(true);
    try {
      const res = await fetch("/api/cashflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_tx",
          bookedDate: entryDate,
          description: entryDesc.trim(),
          amountEur: signedAmt,
          category: entryType === "income" ? "Income" : entryCategory,
          isEssential: entryType === "income" ? false : entryEssential,
          isRecurring: entryRecurring,
        }),
      });
      const json = (await res.json()) as {
        transaction?: CashflowTransaction;
        analytics?: CashflowAnalytics;
      };
      if (json.transaction) {
        setTransactions((prev) => [json.transaction!, ...prev]);
        setEntryDesc("");
        setEntryAmount("");
      }
      if (json.analytics) setAnalytics(json.analytics);
    } finally {
      setAddingEntry(false);
    }
  };

  const handleCsvUpload = async (file: File) => {
    setImporting(true);
    setImportNotice(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("useGemini", "true");
      const res = await fetch("/api/cashflow/import", {
        method: "POST",
        body: form,
      });
      const json = (await res.json()) as {
        detectedBank?: string;
        insertedCount?: number;
        duplicateCount?: number;
        aiCategorizedCount?: number;
        transactions?: CashflowTransaction[];
        analytics?: CashflowAnalytics;
        error?: string;
      };
      if (!res.ok) {
        setImportNotice(json.error || "Import failed.");
        return;
      }
      if (json.transactions) setTransactions(json.transactions);
      if (json.analytics) setAnalytics(json.analytics);
      setImportNotice(
        `Imported ${json.insertedCount ?? 0} transaction(s) from ${json.detectedBank ?? "CSV"}${
          (json.duplicateCount ?? 0) > 0 ? ` (${json.duplicateCount} duplicates skipped)` : ""
        }${(json.aiCategorizedCount ?? 0) > 0 ? ` · Gemini categorized ${json.aiCategorizedCount}` : ""}.`
      );
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleAiCategorize = async () => {
    setCategorizing(true);
    setImportNotice(null);
    try {
      const res = await fetch("/api/cashflow/categorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "other" }),
      });
      const json = (await res.json()) as {
        updatedCount?: number;
        transactions?: CashflowTransaction[];
        analytics?: CashflowAnalytics;
        error?: string;
      };
      if (json.transactions) setTransactions(json.transactions);
      if (json.analytics) setAnalytics(json.analytics);
      setImportNotice(
        json.error
          ? json.error
          : `Gemini 4 Neon updated ${json.updatedCount ?? 0} uncategorized transaction(s) in 1 batch call.`
      );
    } finally {
      setCategorizing(false);
    }
  };

  const handleCategoryChange = async (id: string, category: CashflowCategory) => {
    const res = await fetch(`/api/cashflow/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category,
        isEssential: ["Housing", "Groceries", "Utilities", "Health", "Transport"].includes(category),
      }),
    });
    const json = (await res.json()) as {
      transactions?: CashflowTransaction[];
      analytics?: CashflowAnalytics;
    };
    if (json.transactions) setTransactions(json.transactions);
    if (json.analytics) setAnalytics(json.analytics);
  };

  const handleDeleteTx = async (id: string) => {
    const res = await fetch(`/api/cashflow/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const json = (await res.json()) as {
      transactions?: CashflowTransaction[];
      analytics?: CashflowAnalytics;
    };
    if (json.transactions) setTransactions(json.transactions);
    if (json.analytics) setAnalytics(json.analytics);
  };

  const handleRunCoach = async (forceRefresh = false) => {
    setReviewLoading(true);
    try {
      const res = await fetch("/api/cashflow/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelTier, forceRefresh }),
      });
      const json = (await res.json()) as {
        memo?: string;
        modelLabel?: string;
        cached?: boolean;
        error?: string;
      };
      setReviewMemo(json.memo || json.error || "Unable to run cashflow review.");
      setReviewMeta({
        modelLabel: json.modelLabel || "Gemini",
        cached: Boolean(json.cached),
      });
    } finally {
      setReviewLoading(false);
    }
  };

  const efProgressPct =
    analytics && analytics.emergencyTargetEur > 0
      ? Math.min(100, Math.round((analytics.emergencyFundEur / analytics.emergencyTargetEur) * 100))
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="pb-5 border-b border-border flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.11em] text-foreground-muted font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-signal" />
            <span>PERSONAL CASHFLOW · EMERGENCY RUNWAY</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.04em] mt-1">
            Cashflow &amp; Emergency Fund Tracker
          </h2>
          <p className="text-xs text-foreground-muted mt-1">
            Import Portuguese bank CSVs (ActivoBank, Millennium, CGD, Revolut, Moey) or add
            recurring items — Gemini categorizes transactions in 1 batch call and calculates your
            safe monthly DCA surplus.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleCsvUpload(f);
            }}
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {importing ? "Importing..." : "Import Bank CSV"}
          </button>

          {analytics && analytics.uncategorizedCount > 0 && (
            <button
              type="button"
              disabled={categorizing}
              onClick={() => void handleAiCategorize()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface hover:bg-surface-muted text-xs font-medium cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-signal" />
              {categorizing
                ? "Categorizing..."
                : `AI Categorize (${analytics.uncategorizedCount})`}
            </button>
          )}

          {analytics && analytics.safeMonthlyDcaSurplusEur > 0 && (
            <Link
              href={`/planner?monthly=${Math.round(analytics.safeMonthlyDcaSurplusEur)}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-foreground/30 bg-background hover:bg-surface-muted text-xs font-semibold"
            >
              Deploy {formatEur(analytics.safeMonthlyDcaSurplusEur)}/mo in DCA Planner
              <ArrowRight className="w-3.5 h-3.5 text-signal" />
            </Link>
          )}
        </div>
      </div>

      {importNotice && (
        <div className="rounded-lg border border-border bg-surface px-4 py-2.5 text-xs text-foreground">
          {importNotice}
        </div>
      )}

      {/* Trading 212 Paycheck Savings Rate & Guardrail Telemetry */}
      <SavingsGuardrailPanel />

      {/* KPI Hero Strip */}
      {loading || !analytics ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 rounded-xl border border-border bg-surface animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums">
          <div className="rounded-xl border border-border bg-surface p-4">
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Avg Income / Mo
            </div>
            <div className="text-xl font-bold mt-1 whitespace-nowrap">
              {formatEur(analytics.avgMonthlyIncomeEur)}
            </div>
            <div className="text-[11px] text-foreground-muted mt-0.5">
              {analytics.monthsAnalyzed} mo analyzed
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-4">
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Living Burn / Mo
            </div>
            <div className="text-xl font-bold mt-1 whitespace-nowrap">
              {formatEur(analytics.avgMonthlyExpenseEur)}
            </div>
            <div className="text-[11px] text-foreground-muted mt-0.5 whitespace-nowrap">
              Ess. {formatEur(analytics.avgMonthlyEssentialEur)}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-4">
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Savings Rate
            </div>
            <div
              className={`text-xl font-bold mt-1 whitespace-nowrap ${
                analytics.savingsRatePct >= 20
                  ? "text-positive"
                  : analytics.savingsRatePct < 0
                    ? "text-negative"
                    : "text-foreground"
              }`}
            >
              {analytics.savingsRatePct.toFixed(1)}%
            </div>
            <div className="text-[11px] text-foreground-muted mt-0.5 whitespace-nowrap">
              Surplus {formatEur(analytics.avgMonthlySurplusEur, true)}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-4">
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Emergency Runway
            </div>
            <div className="text-xl font-bold mt-1 whitespace-nowrap">
              {analytics.essentialRunwayMonths !== null
                ? `${analytics.essentialRunwayMonths.toFixed(1)} mo`
                : "—"}
            </div>
            <div className="text-[11px] text-foreground-muted mt-0.5 whitespace-nowrap">
              Target: {analytics.emergencyTargetMonths} mo ({formatEur(analytics.emergencyTargetEur)})
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-4 col-span-2 lg:col-span-1">
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Safe DCA Surplus
            </div>
            <div className="text-xl font-bold text-positive mt-1 whitespace-nowrap">
              {formatEur(analytics.safeMonthlyDcaSurplusEur)}
            </div>
            <div className="text-[11px] text-foreground-muted mt-0.5">
              Ready for monthly buy-only DCA
            </div>
          </div>
        </div>
      )}

      {/* Emergency Fund Reserve & Manual Quick-Add */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Emergency Fund Settings Card */}
        <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-signal" />
                Emergency Fund Runway
              </h3>
              <p className="text-xs text-foreground-muted mt-0.5">
                Liquid cash reserve (Certificados de Aforro, savings account, MMF)
              </p>
            </div>
            {analytics && (
              <span className="font-mono text-xs font-bold tabular-nums">{efProgressPct}%</span>
            )}
          </div>

          <div className="h-2 w-full rounded-xs bg-surface-muted overflow-hidden">
            <div
              className="h-full transition-all"
              style={{
                width: `${efProgressPct}%`,
                backgroundColor: efProgressPct >= 100 ? "var(--positive)" : "var(--signal)",
              }}
            />
          </div>

          <form onSubmit={handleSaveEmergencyFund} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div className="space-y-1">
              <label className="text-[11px] uppercase tracking-[0.06em] text-foreground-muted">
                Liquid Reserve (€)
              </label>
              <input
                type="number"
                min={0}
                step="100"
                value={efInput}
                onChange={(e) => {
                  setEfInput(e.target.value);
                  setEfSaved(false);
                }}
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] uppercase tracking-[0.06em] text-foreground-muted">
                Target Months
              </label>
              <input
                type="number"
                min={1}
                max={24}
                value={efMonthsInput}
                onChange={(e) => {
                  setEfMonthsInput(e.target.value);
                  setEfSaved(false);
                }}
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={savingEf}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              {efSaved ? <Check className="w-3.5 h-3.5" /> : <PiggyBank className="w-3.5 h-3.5" />}
              {efSaved ? "Saved" : "Update Reserve"}
            </button>
          </form>

          {analytics && analytics.emergencyTargetEur > 0 && (
            <div className="text-xs text-foreground-muted tabular-nums flex flex-wrap justify-between gap-2 pt-2 border-t border-border/70">
              <span>
                {analytics.emergencyGapEur > 0
                  ? `Shortfall to ${analytics.emergencyTargetMonths}m target: ${formatEur(analytics.emergencyGapEur)}`
                  : `Fully funded (+${formatEur(Math.abs(analytics.emergencyGapEur))} buffer)`}
              </span>
              {analytics.totalRunwayMonths !== null && (
                <span>Total-spend runway: {analytics.totalRunwayMonths.toFixed(1)} mo</span>
              )}
            </div>
          )}
        </section>

        {/* Manual Quick Entry Card */}
        <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-signal" />
                Quick Add Income or Expense
              </h3>
              <p className="text-xs text-foreground-muted mt-0.5">
                Log monthly salary, rent, or recurring bills directly without a CSV
              </p>
            </div>
            <div className="inline-flex rounded-md border border-border bg-background text-xs">
              <button
                type="button"
                onClick={() => setEntryType("expense")}
                className={`px-2.5 py-1 rounded-l-md cursor-pointer ${
                  entryType === "expense"
                    ? "bg-accent text-accent-foreground font-semibold"
                    : "text-foreground-muted"
                }`}
              >
                Expense
              </button>
              <button
                type="button"
                onClick={() => setEntryType("income")}
                className={`px-2.5 py-1 rounded-r-md cursor-pointer ${
                  entryType === "income"
                    ? "bg-accent text-accent-foreground font-semibold"
                    : "text-foreground-muted"
                }`}
              >
                Income
              </button>
            </div>
          </div>

          <form onSubmit={handleAddTransaction} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono"
              />
              <input
                type="text"
                placeholder={entryType === "income" ? "e.g. Monthly Salary" : "e.g. Continente / Rent"}
                value={entryDesc}
                onChange={(e) => setEntryDesc(e.target.value)}
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-border bg-background text-xs"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-center">
              <input
                type="number"
                min={0.01}
                step="0.01"
                placeholder="Amount (€)"
                value={entryAmount}
                onChange={(e) => setEntryAmount(e.target.value)}
                className="px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono tabular-nums"
              />
              {entryType === "expense" ? (
                <select
                  value={entryCategory}
                  onChange={(e) => {
                    const cat = e.target.value as CashflowCategory;
                    setEntryCategory(cat);
                    setEntryEssential(
                      ["Housing", "Groceries", "Utilities", "Health", "Transport"].includes(cat)
                    );
                  }}
                  className="px-2.5 py-2 rounded-lg border border-border bg-background text-xs"
                >
                  {ALL_CASHFLOW_CATEGORIES.filter((c) => c !== "Income").map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="px-2.5 py-2 rounded-lg border border-border bg-surface-muted/50 text-xs text-foreground-muted">
                  Income
                </div>
              )}

              <button
                type="submit"
                disabled={addingEntry || !entryDesc.trim() || !entryAmount}
                className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Entry
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-foreground-muted">
              {entryType === "expense" && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={entryEssential}
                    onChange={(e) => setEntryEssential(e.target.checked)}
                    className="rounded border-border"
                  />
                  Essential living cost
                </label>
              )}
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={entryRecurring}
                  onChange={(e) => setEntryRecurring(e.target.checked)}
                  className="rounded border-border"
                />
                Recurring monthly
              </label>
            </div>
          </form>
        </section>
      </div>

      {/* Category Breakdown + Monthly Trend */}
      {analytics && analytics.categoryBreakdown.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="rounded-xl border border-border bg-surface p-5 space-y-3.5">
            <div className="pb-3 border-b border-border">
              <h3 className="text-sm font-bold">Spending Breakdown (Monthly Avg)</h3>
              <p className="text-xs text-foreground-muted mt-0.5">
                Excludes internal transfers and broker investments
              </p>
            </div>
            <div className="space-y-3 tabular-nums">
              {analytics.categoryBreakdown.map((c, idx) => (
                <div key={c.category} className="space-y-1">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="font-medium">
                      {c.category}
                      <span className="ml-2 text-[10px] text-foreground-muted">
                        {c.isEssential ? "Essential" : "Discretionary"} · {c.txCount} tx
                      </span>
                    </span>
                    <span className="whitespace-nowrap">
                      <span className="text-foreground-muted mr-2">
                        {formatEur(c.monthlyAvgEur)}/mo
                      </span>
                      <strong>{c.sharePct.toFixed(1)}%</strong>
                    </span>
                  </div>
                  <div className="h-1.5 rounded-xs bg-surface-muted overflow-hidden">
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.max(2, c.sharePct)}%`,
                        backgroundColor: idx === 0 ? "var(--ink-1)" : idx === 1 ? "var(--signal)" : "var(--ink-3)",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-border bg-surface p-5 space-y-3.5">
            <div className="pb-3 border-b border-border">
              <h3 className="text-sm font-bold">Monthly Cashflow Ledger</h3>
              <p className="text-xs text-foreground-muted mt-0.5">
                Income vs living expenses &amp; monthly savings rate
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-border text-[10px] uppercase tracking-[0.06em] text-foreground-muted">
                    <th className="py-2 px-2">Month</th>
                    <th className="py-2 px-2 text-right">Income</th>
                    <th className="py-2 px-2 text-right">Expenses</th>
                    <th className="py-2 px-2 text-right">Surplus</th>
                    <th className="py-2 px-2 text-right">Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {[...analytics.monthlySeries].reverse().map((m) => (
                    <tr key={m.month}>
                      <td className="py-2 px-2 font-mono font-semibold">{m.month}</td>
                      <td className="py-2 px-2 text-right whitespace-nowrap">
                        {formatEur(m.incomeEur)}
                      </td>
                      <td className="py-2 px-2 text-right whitespace-nowrap">
                        {formatEur(m.expenseEur)}
                      </td>
                      <td
                        className={`py-2 px-2 text-right font-semibold whitespace-nowrap ${
                          m.netSurplusEur >= 0 ? "text-positive" : "text-negative"
                        }`}
                      >
                        {formatEur(m.netSurplusEur, true)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono">{m.savingsRatePct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Gemini Cashflow Coach */}
      <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-signal" />
              Gemini Cashflow &amp; Savings Coach
            </h3>
            <p className="text-xs text-foreground-muted mt-0.5">
              Audits your burn rate, recurring subscriptions, emergency runway, and safe DCA budget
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
                    : "text-foreground-muted"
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
                    : "text-foreground-muted"
                }`}
              >
                <Brain className="w-3 h-3" />
                Carbon
              </button>
            </div>
            <button
              type="button"
              disabled={reviewLoading || transactions.length === 0}
              onClick={() => void handleRunCoach(Boolean(reviewMemo))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {reviewLoading ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {reviewLoading ? "Reviewing..." : reviewMemo ? "Refresh Review" : "Run Cashflow Audit"}
            </button>
          </div>
        </div>

        {reviewMemo ? (
          <div className="space-y-2">
            {reviewMeta && (
              <div className="text-[11px] font-mono text-foreground-muted">
                {reviewMeta.modelLabel} · {reviewMeta.cached ? "Cached (24h)" : "Fresh"}
              </div>
            )}
            <MarkdownRenderer content={reviewMemo} />
          </div>
        ) : (
          <p className="text-xs text-foreground-muted">
            Import a Portuguese bank CSV or log a few monthly income &amp; expense entries, then run
            the Gemini Cashflow Audit for actionable runway and savings recommendations.
          </p>
        )}
      </section>

      {/* Transactions Ledger */}
      <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <div>
            <h3 className="text-sm font-bold">
              Transactions ({transactions.length})
            </h3>
            <p className="text-xs text-foreground-muted mt-0.5">
              Stored strictly in your local SQLite vault — adjust any category inline
            </p>
          </div>
        </div>

        {transactions.length === 0 ? (
          <div className="py-8 text-center text-xs text-foreground-muted">
            No cashflow entries yet. Use <strong className="text-foreground">Import Bank CSV</strong>{" "}
            above (ActivoBank, Millennium BCP, CGD, Revolut, Moey) or add recurring monthly entries.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-[10px] uppercase tracking-[0.06em] text-foreground-muted">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3">Source</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3 text-right">Amount (€)</th>
                  <th className="py-2.5 px-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {transactions.slice(0, 120).map((tx) => (
                  <tr key={tx.id} className="hover:bg-surface-muted/40">
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">{tx.bookedDate}</td>
                    <td className="py-2.5 px-3 max-w-xs truncate" title={tx.description}>
                      <span className="font-medium text-foreground">{tx.description}</span>
                      {tx.isRecurring && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-surface-muted text-[10px] text-foreground-muted">
                          Recurring
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-foreground-muted whitespace-nowrap">
                      {tx.sourceBank}
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={tx.category}
                        onChange={(e) =>
                          void handleCategoryChange(tx.id, e.target.value as CashflowCategory)
                        }
                        className="px-2 py-1 rounded border border-border bg-background text-[11px]"
                      >
                        {ALL_CASHFLOW_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono font-semibold whitespace-nowrap ${
                        tx.amountEur >= 0 ? "text-positive" : "text-foreground"
                      }`}
                    >
                      {formatEur(tx.amountEur, true)}
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDeleteTx(tx.id)}
                        className="p-1 rounded hover:bg-surface-muted text-foreground-muted hover:text-negative cursor-pointer"
                        aria-label="Delete transaction"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
