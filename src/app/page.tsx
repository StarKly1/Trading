"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  RefreshCw,
  Upload,
  ChevronRight,
  AlertTriangle,
} from "lucide-react";
import { PortfolioBriefPanel } from "@/components/PortfolioBriefPanel";
import { SavingsGuardrailPanel } from "@/components/SavingsGuardrailPanel";
import { formatCurrency, formatEur, formatPct } from "@/lib/format";
import type { AllocationSlice, EnrichedPosition, PortfolioSnapshot } from "@/lib/types";

type LeftChartTab = "holding" | "assetType";
type RightChartTab = "sector" | "region" | "currency";

const INK_RAMP = [
  "var(--ink-1)",
  "var(--ink-2)",
  "var(--ink-3)",
  "var(--ink-4)",
  "var(--ink-5)",
  "var(--ink-6)",
];

function CompositionCard({
  slices,
  positions,
  tab,
  onTabChange,
}: {
  slices: AllocationSlice[];
  positions: EnrichedPosition[];
  tab: LeftChartTab;
  onTabChange: (t: LeftChartTab) => void;
}) {
  const maxWeight = Math.max(1, ...slices.map((s) => s.weightPct));
  const posBySymbol = new Map(positions.map((p) => [p.yahooSymbol, p]));

  return (
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-6 flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border">
        <div>
          <h2 className="text-sm font-bold tracking-[-0.015em]">Holdings Weighting</h2>
          <p className="text-xs text-foreground-muted mt-0.5">
            Proportional allocation by EUR market value
          </p>
        </div>
        <div className="inline-flex items-center gap-1 text-xs">
          <button
            type="button"
            onClick={() => onTabChange("holding")}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              tab === "holding"
                ? "bg-accent text-accent-foreground"
                : "text-foreground-muted hover:text-foreground hover:bg-surface-muted"
            }`}
          >
            By Holding
          </button>
          <button
            type="button"
            onClick={() => onTabChange("assetType")}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              tab === "assetType"
                ? "bg-accent text-accent-foreground"
                : "text-foreground-muted hover:text-foreground hover:bg-surface-muted"
            }`}
          >
            Asset &amp; Dist.
          </button>
        </div>
      </div>

      {/* Continuous Architectural Hairline Distribution Bar */}
      {slices.length > 0 && (
        <div className="mt-4 h-2 w-full rounded-xs overflow-hidden flex gap-[2px] bg-surface-muted">
          {slices.map((s, idx) => (
            <div
              key={s.name}
              style={{
                width: `${Math.max(1.5, s.weightPct)}%`,
                backgroundColor: idx === 1 ? "var(--signal)" : INK_RAMP[Math.min(idx, 5)],
              }}
              title={`${s.name}: ${s.weightPct.toFixed(1)}% (${formatEur(s.valueEur)})`}
            />
          ))}
        </div>
      )}

      {/* Ranked Architectural Bar Ledger */}
      <div className="mt-3 divide-y divide-border text-xs tabular-nums flex-1">
        {slices.map((s, idx) => {
          const matchedPos = tab === "holding" ? posBySymbol.get(s.name) : undefined;
          const pnlPositive = (matchedPos?.unrealizedPnlPct ?? 0) >= 0;
          const barWidth = Math.max(3, (s.weightPct / maxWeight) * 100);
          const barColor = INK_RAMP[Math.min(idx, 5)];

          const rowContent = (
            <div className="py-2.5 flex items-center gap-3 sm:gap-4">
              <div className="w-28 sm:w-32 shrink-0 min-w-0">
                <div className="font-mono font-semibold text-foreground truncate" title={s.name}>
                  {s.name}
                </div>
                <div className="text-[11px] text-foreground-muted truncate" title={s.sublabel}>
                  {matchedPos
                    ? matchedPos.assetType === "STOCK"
                      ? "Equity"
                      : `${matchedPos.distribution} ${matchedPos.assetType === "BOND_ETF" ? "Bond" : "ETF"}`
                    : s.sublabel || "Group"}
                </div>
              </div>

              <div className="flex-1 min-w-0">
                <div className="h-2 w-full rounded-xs bg-surface-muted overflow-hidden">
                  <div
                    className="h-full transition-all"
                    style={{ width: `${barWidth}%`, backgroundColor: barColor }}
                  />
                </div>
              </div>

              <div className="text-right w-22 sm:w-24 shrink-0 font-medium text-foreground whitespace-nowrap">
                {formatEur(s.valueEur)}
              </div>

              <div className="text-right w-12 shrink-0 font-bold text-foreground whitespace-nowrap">
                {s.weightPct.toFixed(1)}%
              </div>

              {tab === "holding" && (
                <div
                  className={`hidden sm:block text-right w-14 shrink-0 font-mono text-[11px] font-medium whitespace-nowrap ${
                    matchedPos
                      ? pnlPositive
                        ? "text-positive"
                        : "text-negative"
                      : "text-foreground-muted"
                  }`}
                >
                  {matchedPos ? formatPct(matchedPos.unrealizedPnlPct) : "—"}
                </div>
              )}
            </div>
          );

          return matchedPos ? (
            <Link
              key={s.name}
              href={`/research?q=${encodeURIComponent(matchedPos.yahooSymbol)}`}
              className="block -mx-2 px-2 rounded-lg hover:bg-surface-muted/60 transition-colors"
            >
              {rowContent}
            </Link>
          ) : (
            <div key={s.name}>{rowContent}</div>
          );
        })}
      </div>
    </section>
  );
}

function ExposureCard({
  slices,
  tab,
  onTabChange,
}: {
  slices: AllocationSlice[];
  tab: RightChartTab;
  onTabChange: (t: RightChartTab) => void;
}) {
  const maxWeight = Math.max(1, ...slices.map((s) => s.weightPct));

  return (
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-6 flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border">
        <div>
          <h2 className="text-sm font-bold tracking-[-0.015em]">Exposure</h2>
          <p className="text-xs text-foreground-muted mt-0.5">
            {tab === "currency"
              ? "Listing currency (UCITS ETFs carry global FX)"
              : tab === "sector"
                ? "Sector & strategy mix"
                : "Geographic focus"}
          </p>
        </div>
        <div className="inline-flex items-center gap-1 text-xs">
          {(
            [
              { id: "sector", label: "Sector" },
              { id: "region", label: "Region" },
              { id: "currency", label: "Currency" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`px-2 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                tab === item.id
                  ? "bg-accent text-accent-foreground"
                  : "text-foreground-muted hover:text-foreground hover:bg-surface-muted"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 space-y-3.5 flex-1">
        {slices.map((s, idx) => (
          <div key={s.name} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-xs tabular-nums">
              <span className="font-medium text-foreground truncate">{s.name}</span>
              <span className="shrink-0 whitespace-nowrap">
                <span className="text-foreground-muted mr-2.5">{formatEur(s.valueEur)}</span>
                <strong className="font-bold text-foreground">{s.weightPct.toFixed(1)}%</strong>
              </span>
            </div>
            <div className="h-1.5 w-full bg-surface-muted overflow-hidden rounded-xs">
              <div
                className="h-full transition-all"
                style={{
                  width: `${Math.max(2, (s.weightPct / maxWeight) * 100)}%`,
                  backgroundColor:
                    idx === 0
                      ? "var(--ink-1)"
                      : idx === 1
                        ? "var(--signal)"
                        : INK_RAMP[Math.min(idx + 1, 5)],
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function OverviewPage() {
  const [snapshot, setSnapshot] = useState<PortfolioSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [leftTab, setLeftTab] = useState<LeftChartTab>("holding");
  const [rightTab, setRightTab] = useState<RightChartTab>("sector");

  const loadPortfolio = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/portfolio");
      const json = (await res.json()) as PortfolioSnapshot & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Failed to load portfolio (HTTP ${res.status})`);
      }
      setSnapshot(json);
    } catch (err) {
      setLoadError((err as Error).message || "Unable to load portfolio snapshot.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void loadPortfolio();
    });
    return () => window.cancelAnimationFrame(id);
  }, [loadPortfolio]);

  const handleSync = async () => {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        result?: {
          positionsCount: number;
          ordersCount: number;
          dividendsCount: number;
          hasMoreHistory?: boolean;
          retryAfterSec?: number;
        };
      };
      if (!res.ok) {
        setSyncMessage(json.error || "Sync failed");
      } else {
        const r = json.result;
        const more = Boolean(r?.hasMoreHistory);
        setHasMoreHistory(more);
        const waitSuffix = more
          ? r?.retryAfterSec
            ? ` · More history pending (retry in ~${r.retryAfterSec}s)`
            : " · More history pending"
          : "";
        setSyncMessage(
          `Synced ${r?.positionsCount ?? 0} positions, ${r?.ordersCount ?? 0} orders, ${r?.dividendsCount ?? 0} dividends${waitSuffix}.`
        );
        await loadPortfolio();
      }
    } finally {
      setSyncing(false);
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="space-y-7">
        <div className="h-32 rounded-xl border border-border bg-surface animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-96 rounded-xl border border-border bg-surface animate-pulse" />
          <div className="lg:col-span-5 h-96 rounded-xl border border-border bg-surface animate-pulse" />
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-negative/40 bg-surface p-6 flex flex-wrap items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-negative shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Unable to load portfolio data
            </h2>
            <p className="text-xs text-foreground-muted mt-0.5">
              {loadError || "The portfolio API returned an unexpected error."}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadPortfolio}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      </div>
    );
  }

  const { kpis } = snapshot;
  const pnlPositive = kpis.unrealizedPnlEur >= 0;
  const dayPositive = kpis.dayChangeEur >= 0;
  const freeCashPct = (kpis.freeCashEur / Math.max(1, kpis.totalValueEur)) * 100;

  const leftSlices =
    leftTab === "holding" ? snapshot.allocations.byHolding : snapshot.allocations.byAssetType;
  const rightSlices =
    rightTab === "sector"
      ? snapshot.allocations.bySector
      : rightTab === "region"
        ? snapshot.allocations.byRegion
        : snapshot.allocations.byCurrency;

  const modeLabel =
    snapshot.dataSource === "demo"
      ? "DEMO EUR ETF PORTFOLIO"
      : snapshot.dataSource === "csv"
        ? "TRADING 212 CSV VAULT"
        : `TRADING 212 ${snapshot.t212Env.toUpperCase()} API`;

  return (
    <div className="space-y-8">
      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-negative/40 bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-center gap-2 text-negative">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={loadPortfolio}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border font-medium hover:bg-surface-muted cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Retry
          </button>
        </div>
      )}

      {/* Swiss Editorial Masthead — Replaces 5-Card Orphan KPI Grid */}
      <section className="pb-7 border-b border-border space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-medium uppercase tracking-[0.11em] text-foreground-muted">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  snapshot.dataSource === "demo" ? "bg-signal" : "bg-positive"
                }`}
              />
              <span>{modeLabel}</span>
              <span className="opacity-40">·</span>
              <span>{snapshot.positions.length} active holdings</span>
              <span className="opacity-40">·</span>
              <span className="font-mono">TER {kpis.weightedTerPct.toFixed(2)}%</span>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <div className="text-4xl sm:text-[46px] font-bold tracking-[-0.045em] leading-none tabular-nums text-foreground">
                {formatEur(kpis.totalValueEur)}
              </div>
              <div
                className={`text-sm sm:text-base font-semibold tabular-nums whitespace-nowrap ${
                  pnlPositive ? "text-positive" : "text-negative"
                }`}
              >
                {formatEur(kpis.unrealizedPnlEur, true)} ({formatPct(kpis.unrealizedPnlPct)})
              </div>
            </div>

            {syncMessage && (
              <p className="text-xs text-foreground-muted font-medium pt-0.5">{syncMessage}</p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/taxes"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-surface text-xs font-medium text-foreground hover:bg-surface-muted transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </Link>
            <button
              type="button"
              onClick={snapshot.t212Configured ? handleSync : loadPortfolio}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
              {snapshot.t212Configured
                ? hasMoreHistory
                  ? "Continue History Sync"
                  : "Sync T212"
                : "Refresh Quotes"}
            </button>
          </div>
        </div>

        {/* Clean Typographic Secondary Metric Strip (Zero Floating Icons) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-4 gap-x-6 pt-5 border-t border-border/70 tabular-nums">
          <div>
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Positions Value
            </div>
            <div className="text-base font-bold tracking-tight mt-0.5">
              {formatEur(kpis.positionsValueEur)}
            </div>
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              FIFO Cost Basis
            </div>
            <div className="text-base font-bold tracking-tight mt-0.5">
              {formatEur(kpis.investedEur)}
            </div>
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Free Cash
            </div>
            <div className="text-base font-bold tracking-tight mt-0.5">
              {formatEur(kpis.freeCashEur)}{" "}
              <span className="text-xs font-normal text-foreground-muted">
                ({freeCashPct.toFixed(1)}%)
              </span>
            </div>
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Today&apos;s Move
            </div>
            <div
              className={`text-base font-bold tracking-tight mt-0.5 whitespace-nowrap ${
                dayPositive ? "text-positive" : "text-negative"
              }`}
            >
              {formatEur(kpis.dayChangeEur, true)}{" "}
              <span className="text-xs font-medium">({formatPct(kpis.dayChangePct)})</span>
            </div>
          </div>
        </div>
      </section>

      {/* Salary Savings Rate, Zero-Sell Guardrail & Goal Telemetry */}
      <SavingsGuardrailPanel />

      {/* Asymmetric 7/5 Editorial Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7">
          <CompositionCard
            slices={leftSlices}
            positions={snapshot.positions}
            tab={leftTab}
            onTabChange={setLeftTab}
          />
        </div>

        <div className="lg:col-span-5 space-y-5">
          <ExposureCard slices={rightSlices} tab={rightTab} onTabChange={setRightTab} />

          {/* Editorial Portugal IRS Quick-Access Card */}
          <div className="rounded-xl border border-border bg-surface p-5 flex items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.09em] text-foreground-muted font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-signal" />
                Portugal IRS · Modelo 3
              </div>
              <div className="text-sm font-bold tracking-tight">
                Anexo J &amp; G FIFO Engine Ready
              </div>
              <p className="text-xs text-foreground-muted">
                Art. 50.º devaluation, Quadro 8 (E11 + E21) &amp; Englobamento simulator
              </p>
            </div>
            <Link
              href="/taxes"
              className="px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-surface-muted text-xs font-semibold text-foreground shrink-0 transition-colors"
            >
              Review →
            </Link>
          </div>
        </div>
      </div>

      {/* Daily Movers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
          <div className="flex items-center justify-between pb-3.5 border-b border-border">
            <div>
              <h2 className="text-sm font-bold tracking-[-0.015em]">Daily Gainers</h2>
              <p className="text-xs text-foreground-muted mt-0.5">
                Strongest intraday holdings
              </p>
            </div>
            <Link
              href="/portfolio"
              className="text-xs font-medium text-foreground-muted hover:text-foreground inline-flex items-center gap-0.5"
            >
              All holdings <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-border mt-1">
            {snapshot.topMovers.gainers.length === 0 ? (
              <p className="text-xs text-foreground-muted py-5">No positive movers right now.</p>
            ) : (
              snapshot.topMovers.gainers.map((pos) => (
                <Link
                  key={pos.id}
                  href={`/research?q=${encodeURIComponent(pos.yahooSymbol)}`}
                  className="py-3 flex items-center justify-between gap-4 hover:bg-surface-muted/60 -mx-2 px-2 rounded-lg transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-xs text-foreground">
                        {pos.yahooSymbol}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-muted text-foreground-muted">
                        {pos.assetType === "STOCK" ? "Stock" : `${pos.distribution} ETF`}
                      </span>
                    </div>
                    <div className="text-xs text-foreground-muted truncate mt-0.5">{pos.name}</div>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <div className="text-xs font-semibold text-foreground">
                      {formatEur(pos.currentPriceEur)}
                    </div>
                    <div className="text-xs font-medium text-positive inline-flex items-center gap-0.5 whitespace-nowrap">
                      <ArrowUpRight className="w-3 h-3" />
                      {formatPct(pos.dayChangePct)} ({formatEur(pos.dayChangeEur, true)})
                    </div>
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
          <div className="flex items-center justify-between pb-3.5 border-b border-border">
            <div>
              <h2 className="text-sm font-bold tracking-[-0.015em]">Daily Pullbacks</h2>
              <p className="text-xs text-foreground-muted mt-0.5">
                Holdings trading lower today
              </p>
            </div>
            <Link
              href="/taxes"
              className="text-xs font-medium text-foreground-muted hover:text-foreground inline-flex items-center gap-0.5"
            >
              Tax-loss check <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-border mt-1">
            {snapshot.topMovers.losers.length === 0 ? (
              <p className="text-xs text-foreground-muted py-5">All positions are up today.</p>
            ) : (
              snapshot.topMovers.losers.map((pos) => (
                <Link
                  key={pos.id}
                  href={`/research?q=${encodeURIComponent(pos.yahooSymbol)}`}
                  className="py-3 flex items-center justify-between gap-4 hover:bg-surface-muted/60 -mx-2 px-2 rounded-lg transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-xs text-foreground">
                        {pos.yahooSymbol}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-muted text-foreground-muted">
                        {pos.assetType === "STOCK" ? "Stock" : `${pos.distribution} ETF`}
                      </span>
                    </div>
                    <div className="text-xs text-foreground-muted truncate mt-0.5">{pos.name}</div>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <div className="text-xs font-semibold text-foreground">
                      {formatEur(pos.currentPriceEur)}
                    </div>
                    <div className="text-xs font-medium text-negative inline-flex items-center gap-0.5 whitespace-nowrap">
                      <ArrowDownRight className="w-3 h-3" />
                      {formatPct(pos.dayChangePct)} ({formatEur(pos.dayChangeEur, true)})
                    </div>
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Automated Weekly / Monthly Executive Portfolio Brief */}
      <PortfolioBriefPanel />

      {/* Watchlist Index Strip */}
      <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
        <div className="flex items-center justify-between pb-4 border-b border-border">
          <div>
            <h2 className="text-sm font-bold tracking-[-0.015em]">Watchlist Index</h2>
            <p className="text-xs text-foreground-muted mt-0.5">
              Tracked UCITS ETFs &amp; equities via Yahoo Finance
            </p>
          </div>
          <Link
            href="/portfolio#watchlist"
            className="text-xs font-medium text-foreground-muted hover:text-foreground inline-flex items-center gap-0.5"
          >
            Manage watchlist <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mt-4">
          {snapshot.watchlist.map((w) => {
            const up = (w.dayChangePct ?? 0) >= 0;
            return (
              <Link
                key={w.yahooSymbol}
                href={`/research?q=${encodeURIComponent(w.yahooSymbol)}`}
                className="rounded-lg border border-border bg-background/60 hover:bg-surface-muted p-3 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold">{w.yahooSymbol}</span>
                  <span
                    className={`text-[11px] font-medium tabular-nums whitespace-nowrap ${
                      up ? "text-positive" : "text-negative"
                    }`}
                  >
                    {formatPct(w.dayChangePct)}
                  </span>
                </div>
                <div className="text-[11px] text-foreground-muted truncate mt-0.5">{w.name}</div>
                <div className="text-sm font-bold tabular-nums mt-2">
                  {formatCurrency(w.price, w.currency || "EUR")}
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
