"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Lock,
  Settings2,
  ShieldCheck,
  TrendingUp,
  Upload,
} from "lucide-react";
import { formatEur } from "@/lib/format";
import type { SavingsGuardrailTelemetry } from "@/lib/types";

export function SavingsGuardrailPanel() {
  const [data, setData] = useState<SavingsGuardrailTelemetry | null>(null);
  const [loading, setLoading] = useState(true);
  const [showDetails, setShowDetails] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedTick, setSavedTick] = useState(false);

  // Editable local SQLite settings (stored in local data/t212.sqlite)
  const [netBaseInput, setNetBaseInput] = useState("2200");
  const [mealInput, setMealInput] = useState("200");
  const [seedCutoffInput, setSeedCutoffInput] = useState("2026-01-15");
  const [zeroStartInput, setZeroStartInput] = useState("2026-01-01");
  const [zeroTargetInput, setZeroTargetInput] = useState("2026-07-01");
  const [internalDatesInput, setInternalDatesInput] = useState("");
  const [bufferInput, setBufferInput] = useState("1000");
  const [houseGoalInput, setHouseGoalInput] = useState("50000");

  const loadTelemetry = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/telemetry");
      if (!res.ok) return;
      const json = (await res.json()) as SavingsGuardrailTelemetry;
      setData(json);
      if (json.settings) {
        setNetBaseInput(String(json.settings.monthlyNetBaseEur));
        setMealInput(String(json.settings.monthlyMealAllowanceEur));
        setSeedCutoffInput(json.settings.seedCutoffDate);
        setZeroStartInput(json.settings.zeroSellStartDate);
        setZeroTargetInput(json.settings.zeroSellTargetDate);
        setInternalDatesInput(json.settings.internalTransferDates);
        setBufferInput(String(json.settings.externalBufferEur));
        setHouseGoalInput(String(json.settings.houseGoalTargetEur));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void loadTelemetry();
    });
    return () => window.cancelAnimationFrame(id);
  }, [loadTelemetry]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedTick(false);
    try {
      const res = await fetch("/api/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          monthlyNetBaseEur: Math.max(1, Number(netBaseInput.replace(",", ".")) || 2200),
          monthlyMealAllowanceEur: Math.max(0, Number(mealInput.replace(",", ".")) || 0),
          seedCutoffDate: seedCutoffInput,
          zeroSellStartDate: zeroStartInput,
          zeroSellTargetDate: zeroTargetInput,
          internalTransferDates: internalDatesInput,
          externalBufferEur: Math.max(0, Number(bufferInput.replace(",", ".")) || 0),
          houseGoalTargetEur: Math.max(1000, Number(houseGoalInput.replace(",", ".")) || 50000),
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as SavingsGuardrailTelemetry;
        setData(json);
        setSavedTick(true);
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return <div className="h-44 rounded-xl border border-border bg-surface animate-pulse" />;
  }

  if (!data) return null;

  const { savings, guardrails, shieldsAndGoals, seedCapital, pieBenchmark } = data;
  const totalTakeHome = data.settings.monthlyNetBaseEur + data.settings.monthlyMealAllowanceEur;

  return (
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-border">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.11em] text-foreground-muted font-medium">
            <ShieldCheck className="w-3.5 h-3.5 text-signal" />
            <span>SALARY SAVINGS TELEMETRY · ZERO-SELL GUARDRAIL · WEALTH TARGETS</span>
          </div>
          <h2 className="text-sm sm:text-base font-bold tracking-[-0.015em] mt-1">
            Paycheck Investment Rate, Zero-Sell Discipline &amp; Shield Progress
          </h2>
          <p className="text-xs text-foreground-muted mt-0.5">
            Separates initial seed capital ({seedCapital.cutoffDate}) from monthly take-home (
            {formatEur(totalTakeHome)}/mo) and tracks your {guardrails.zeroSellTargetDate} zero-sell
            window.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSettings((s) => !s)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-surface-muted text-xs font-medium cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Configure Salary / Buffers
          </button>
          <button
            type="button"
            onClick={() => setShowDetails((d) => !d)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-surface-muted text-xs font-semibold cursor-pointer"
          >
            {showDetails ? (
              <>
                Hide Ledger &amp; Pie Comparison <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                Monthly Ledger &amp; Pie Benchmark <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>
      </div>

      {showSettings && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-lg border border-border bg-background p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end text-xs"
        >
          <label className="space-y-1">
            <span className="text-[11px] text-foreground-muted">Net Base Salary (€/mo)</span>
            <input
              type="number"
              step="0.01"
              value={netBaseInput}
              onChange={(e) => setNetBaseInput(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md border border-border bg-surface font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-foreground-muted">Meal Allowance (€/mo)</span>
            <input
              type="number"
              step="0.01"
              value={mealInput}
              onChange={(e) => setMealInput(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md border border-border bg-surface font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-foreground-muted">Seed Cutoff Date</span>
            <input
              type="date"
              value={seedCutoffInput}
              onChange={(e) => setSeedCutoffInput(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md border border-border bg-surface font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-foreground-muted">External Cash Buffer (€)</span>
            <input
              type="number"
              step="0.01"
              value={bufferInput}
              onChange={(e) => setBufferInput(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md border border-border bg-surface font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-foreground-muted">Zero-Sell Start Date</span>
            <input
              type="date"
              value={zeroStartInput}
              onChange={(e) => setZeroStartInput(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md border border-border bg-surface font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-foreground-muted">Zero-Sell Target Date</span>
            <input
              type="date"
              value={zeroTargetInput}
              onChange={(e) => setZeroTargetInput(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md border border-border bg-surface font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-foreground-muted">House / Major Goal (€)</span>
            <input
              type="number"
              step="100"
              value={houseGoalInput}
              onChange={(e) => setHouseGoalInput(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md border border-border bg-surface font-mono"
            />
          </label>
          <div className="flex items-end gap-2">
            <label className="space-y-1 flex-1">
              <span className="text-[11px] text-foreground-muted">
                Internal Sweep Dates (optional)
              </span>
              <input
                type="text"
                placeholder="YYYY-MM-DD, ..."
                value={internalDatesInput}
                onChange={(e) => setInternalDatesInput(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-md border border-border bg-surface font-mono"
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-accent text-accent-foreground font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
            >
              {savedTick && <Check className="w-3.5 h-3.5" />}
              {saving ? "Saving..." : savedTick ? "Saved" : "Save"}
            </button>
          </div>
        </form>
      )}

      {!data.hasCashEvents ? (
        <div className="rounded-lg border border-border bg-background px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-foreground-muted">
            Import your full Trading 212 CSV (including Deposit, Withdrawal, and Card debit rows) to
            unlock exact monthly paycheck savings-rate &amp; clawback telemetry.
          </span>
          <Link
            href="/taxes"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-accent text-accent-foreground font-semibold"
          >
            <Upload className="w-3.5 h-3.5" />
            Import T212 CSV
          </Link>
        </div>
      ) : null}

      {/* 4-Card Telemetry Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
        <div className="rounded-lg border border-border bg-background p-3.5 space-y-1">
          <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted">
            True Salary Savings Rate
          </div>
          <div className="text-lg font-bold text-positive">
            {data.hasCashEvents ? `${savings.steadyTrueSavingsRatePct.toFixed(1)}%` : "—"}
            <span className="text-xs font-normal text-foreground-muted ml-1.5">
              ({formatEur(savings.avgTrueSavedEur)}/mo)
            </span>
          </div>
          <div className="text-[11px] text-foreground-muted">
            {savings.steadyT212SavingsRatePct.toFixed(1)}% kept in T212 ·{" "}
            {savings.steadyBaseSalaryRatePct.toFixed(1)}% of{" "}
            {formatEur(data.settings.monthlyNetBaseEur)} base
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background p-3.5 space-y-1">
          <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted">
            Seed vs. Clawback Leak
          </div>
          <div className="text-lg font-bold text-foreground">
            {formatEur(seedCapital.prePaycheckSeedEur)}
            <span className="text-xs font-normal text-foreground-muted ml-1.5">initial seed</span>
          </div>
          <div className="text-[11px] text-foreground-muted">
            Avg in {formatEur(savings.avgGrossDepositedEur)}/mo · Clawback{" "}
            <span className={savings.avgClawbackEur < 0 ? "text-negative font-medium" : ""}>
              {formatEur(savings.avgClawbackEur)}/mo
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background p-3.5 space-y-1">
          <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted flex items-center justify-between">
            <span>Zero-Sell Window</span>
            <span
              className={`font-mono font-semibold ${
                guardrails.ruleIntact ? "text-positive" : "text-negative"
              }`}
            >
              {guardrails.ruleIntact ? "INTACT" : `${guardrails.sellsSinceStart} SELL(S)`}
            </span>
          </div>
          <div className="text-lg font-bold text-foreground">
            {guardrails.daysRemaining}d left
            <span className="text-xs font-normal text-foreground-muted ml-1.5">
              (→ {guardrails.zeroSellTargetDate})
            </span>
          </div>
          <div className="text-[11px] text-foreground-muted">
            Post-start FX fees: {formatEur(guardrails.fxFeesSinceStartEur)} · Q8A this yr:{" "}
            {formatEur(guardrails.currentYearQuadro8TotalEur)}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background p-3.5 space-y-1">
          <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted">
            Liquidity Shield &amp; House Goal
          </div>
          <div className="text-lg font-bold text-foreground">
            {formatEur(shieldsAndGoals.totalEmergencyShieldEur)}
            <span className="text-xs font-normal text-foreground-muted ml-1.5">
              / {formatEur(shieldsAndGoals.totalEmergencyCapEur)} shield
            </span>
          </div>
          <div className="text-[11px] text-foreground-muted">
            XEON {formatEur(shieldsAndGoals.xeonCurrentEur)} · Goal{" "}
            <span className="font-semibold text-foreground">
              {shieldsAndGoals.houseGoalProgressPct.toFixed(1)}%
            </span>{" "}
            ({formatEur(shieldsAndGoals.totalNetWorthEur)})
          </div>
        </div>
      </div>

      {/* Expandable Monthly Paycheck Ledger + Core vs Factor Satellite Benchmark */}
      {showDetails && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
          <div className="lg:col-span-7 rounded-lg border border-border bg-background p-4 space-y-3 overflow-x-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-[0.08em]">
                Monthly Paycheck-to-T212 Ledger (Excl. {formatEur(seedCapital.prePaycheckSeedEur)} Seed)
              </h3>
              <span className="text-[11px] text-foreground-muted font-mono">
                Steady-state: {savings.steadyStateMonths.join(", ") || "N/A"}
              </span>
            </div>

            {savings.monthlyBreakdown.length === 0 ? (
              <p className="text-xs text-foreground-muted py-3">
                No post-cutoff monthly deposit rows imported yet.
              </p>
            ) : (
              <table className="w-full text-xs tabular-nums text-left border-collapse">
                <thead>
                  <tr className="border-b border-border text-[11px] text-foreground-muted">
                    <th className="py-1.5 pr-3">Month</th>
                    <th className="py-1.5 px-2 text-right">Deposited</th>
                    <th className="py-1.5 px-2 text-right">Clawback</th>
                    <th className="py-1.5 px-2 text-right">Net T212</th>
                    <th className="py-1.5 px-2 text-right">True Rate</th>
                    <th className="py-1.5 pl-2 text-right">Sells</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {savings.monthlyBreakdown.map((row) => (
                    <tr key={row.month}>
                      <td className="py-2 pr-3 font-mono font-semibold">{row.month}</td>
                      <td className="py-2 px-2 text-right">{formatEur(row.grossDepositedEur)}</td>
                      <td
                        className={`py-2 px-2 text-right ${
                          row.clawbackOutflowsEur < 0 ? "text-negative" : "text-foreground-muted"
                        }`}
                      >
                        {formatEur(row.clawbackOutflowsEur)}
                        {row.internalTransfersEur > 0 && (
                          <span className="block text-[10px] text-foreground-muted">
                            ({formatEur(row.internalTransfersEur)} internal savings)
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right font-semibold">
                        {formatEur(row.netKeptInT212Eur)}
                      </td>
                      <td className="py-2 px-2 text-right font-bold text-positive">
                        {row.trueSavingsRatePct.toFixed(1)}%
                      </td>
                      <td className="py-2 pl-2 text-right font-mono">{row.sellsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="lg:col-span-5 rounded-lg border border-border bg-background p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-signal" />
                <h3 className="text-xs font-bold uppercase tracking-[0.08em]">
                  Core Multi-Asset vs. Factor Satellite Benchmark
                </h3>
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                  pieBenchmark.satelliteUnlocked
                    ? "bg-positive/15 text-positive"
                    : "bg-surface-muted text-foreground-muted"
                }`}
              >
                {!pieBenchmark.satelliteUnlocked && <Lock className="w-2.5 h-2.5" />}
                {pieBenchmark.satelliteUnlocked
                  ? "SATELLITE UNLOCKED"
                  : `LOCKED → ${guardrails.zeroSellTargetDate}`}
              </span>
            </div>

            <div className="space-y-2.5 text-xs tabular-nums">
              <div className="p-2.5 rounded border border-border bg-surface">
                <div className="font-semibold text-foreground">{pieBenchmark.corePieLabel}</div>
                <div className="text-[11px] text-foreground-muted mt-1">
                  Hist. CAGR <strong>{pieBenchmark.coreHistoricalCagrLabel}</strong> · Fwd Expected{" "}
                  <strong>{pieBenchmark.coreExpectedReturnLabel}</strong> · Max DD{" "}
                  <strong>{pieBenchmark.coreMaxDrawdownLabel}</strong>
                </div>
              </div>

              <div className="p-2.5 rounded border border-border bg-surface">
                <div className="font-semibold text-foreground">{pieBenchmark.satellitePieLabel}</div>
                <div className="text-[11px] text-foreground-muted mt-1">
                  Hist. CAGR <strong>{pieBenchmark.satelliteHistoricalCagrLabel}</strong> · Fwd Expected{" "}
                  <strong>{pieBenchmark.satelliteExpectedReturnLabel}</strong> · Max DD{" "}
                  <strong>{pieBenchmark.satelliteMaxDrawdownLabel}</strong>
                </div>
                <p className="text-[11px] text-foreground-muted mt-1.5">
                  Xetra EUR Acc (`0%` FX fee, `€0` Quadro 8A paperwork): `XDEM` auto-rotates winning
                  sectors tax-free inside the ETF, `AVWS` adds profitable small-cap value, and `XDWH`
                  adds defensive Healthcare without clinical biotech dilution.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
