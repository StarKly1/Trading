"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  Search,
  Plus,
  Trash2,
  ExternalLink,
  LineChart,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { PriceChartCard } from "@/components/PriceChartCard";
import { formatCurrency, formatEur, formatNum, formatPct } from "@/lib/format";
import type { EnrichedPosition, PortfolioSnapshot, WatchlistItem } from "@/lib/types";

type SortKey =
  | "yahooSymbol"
  | "ter"
  | "quantity"
  | "avgCostEur"
  | "currentPriceEur"
  | "dayChangePct"
  | "unrealizedPnlEur"
  | "weightPct";

type FilterMode = "ALL" | "ETF" | "STOCK" | "ACC" | "DIST";

export default function PortfolioMarketPage() {
  const [snapshot, setSnapshot] = useState<PortfolioSnapshot | null>(null);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterMode>("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("weightPct");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const [selectedSymbol, setSelectedSymbol] = useState<string>("VWCE.DE");
  const [selectedTitle, setSelectedTitle] = useState<string>(
    "Vanguard FTSE All-World UCITS ETF (Acc)"
  );

  const [newTicker, setNewTicker] = useState("");
  const [addingWatch, setAddingWatch] = useState(false);
  const [watchError, setWatchError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/portfolio");
      const json = (await res.json()) as PortfolioSnapshot & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Failed to load holdings (HTTP ${res.status})`);
      }
      setSnapshot(json);
      setWatchlist(json.watchlist || []);
      if (json.positions.length > 0) {
        setSelectedSymbol((prev) => prev || json.positions[0].yahooSymbol);
        setSelectedTitle((prev) => prev || json.positions[0].name);
      }
    } catch (err) {
      setLoadError((err as Error).message || "Unable to load portfolio holdings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void loadData();
    });
    return () => window.cancelAnimationFrame(id);
  }, [loadData]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const filteredPositions = useMemo(() => {
    if (!snapshot) return [];
    const q = search.trim().toLowerCase();
    return snapshot.positions
      .filter((p) => {
        if (filter === "ETF" && p.assetType === "STOCK") return false;
        if (filter === "STOCK" && p.assetType !== "STOCK") return false;
        if (filter === "ACC" && p.distribution !== "Acc") return false;
        if (filter === "DIST" && p.distribution !== "Dist") return false;
        if (!q) return true;
        return (
          p.yahooSymbol.toLowerCase().includes(q) ||
          p.t212Ticker.toLowerCase().includes(q) ||
          p.isin.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.sector.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const dir = sortDir === "asc" ? 1 : -1;
        if (sortKey === "yahooSymbol") {
          return a.yahooSymbol.localeCompare(b.yahooSymbol) * dir;
        }
        const av = a[sortKey] ?? -999;
        const bv = b[sortKey] ?? -999;
        return (Number(av) - Number(bv)) * dir;
      });
  }, [snapshot, search, filter, sortKey, sortDir]);

  const handleAddWatchlist = async (e: React.FormEvent) => {
    e.preventDefault();
    const sym = newTicker.trim();
    if (!sym) return;
    setAddingWatch(true);
    setWatchError(null);
    try {
      const res = await fetch("/api/watchlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol: sym }),
      });
      const json = (await res.json()) as { ok?: boolean; item?: WatchlistItem; error?: string };
      if (!res.ok) {
        setWatchError(json.error || "Could not add symbol");
      } else if (json.item) {
        setWatchlist((prev) => {
          const exists = prev.some((w) => w.yahooSymbol === json.item!.yahooSymbol);
          return exists
            ? prev.map((w) => (w.yahooSymbol === json.item!.yahooSymbol ? json.item! : w))
            : [...prev, json.item!];
        });
        setSelectedSymbol(json.item.yahooSymbol);
        setSelectedTitle(json.item.name);
        setNewTicker("");
      }
    } finally {
      setAddingWatch(false);
    }
  };

  const handleRemoveWatchlist = async (symbol: string) => {
    await fetch(`/api/watchlist?symbol=${encodeURIComponent(symbol)}`, { method: "DELETE" });
    setWatchlist((prev) => prev.filter((w) => w.yahooSymbol !== symbol));
  };

  const selectForChart = (symbol: string, title: string) => {
    setSelectedSymbol(symbol);
    setSelectedTitle(title);
  };

  return (
    <div className="space-y-6">
      {loadError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-center gap-2 text-red-800 dark:text-red-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-red-500/40 font-medium text-red-800 dark:text-red-200 hover:bg-red-500/15 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Retry
          </button>
        </div>
      )}

      {/* Interactive Market Chart + Watchlist Manager */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6" id="watchlist">
        <div className="xl:col-span-8">
          <PriceChartCard symbol={selectedSymbol} title={selectedTitle} height={300} />
        </div>

        <div className="xl:col-span-4 rounded-xl border border-border bg-surface p-5 flex flex-col">
          <div className="pb-3 mb-3 border-b border-border">
            <h2 className="text-sm font-bold tracking-[-0.015em]">Watchlist Manager</h2>
            <p className="text-xs text-foreground-muted mt-0.5">
              Saved in SQLite · Click any ticker to inspect chart
            </p>
          </div>

          <form onSubmit={handleAddWatchlist} className="flex gap-2 mb-3">
            <input
              type="text"
              value={newTicker}
              onChange={(e) => setNewTicker(e.target.value)}
              placeholder="Ticker or ISIN (e.g. EQQQ.DE)"
              className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-foreground/20"
            />
            <button
              type="submit"
              disabled={addingWatch}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </form>
          {watchError && <p className="text-xs text-negative mb-2">{watchError}</p>}

          <div className="flex-1 overflow-y-auto divide-y divide-border max-h-[260px] pr-1">
            {watchlist.map((w) => {
              const up = (w.dayChangePct ?? 0) >= 0;
              const isSelected = selectedSymbol === w.yahooSymbol;
              return (
                <div
                  key={w.yahooSymbol}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  onClick={() => selectForChart(w.yahooSymbol, w.name)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter" || ev.key === " ") {
                      ev.preventDefault();
                      selectForChart(w.yahooSymbol, w.name);
                    }
                  }}
                  className={`py-2.5 px-2 -mx-2 rounded-xl flex items-center justify-between gap-2 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                    isSelected ? "bg-accent-soft" : "hover:bg-surface-muted/60"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold">{w.yahooSymbol}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-muted text-foreground-muted">
                        {w.assetType}
                      </span>
                    </div>
                    <div className="text-[11px] text-foreground-muted truncate">{w.name}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right tabular-nums">
                      <div className="text-xs font-semibold">
                        {formatCurrency(w.price, w.currency || "EUR")}
                      </div>
                      <div
                        className={`text-[11px] font-medium ${
                          up ? "text-positive" : "text-negative"
                        }`}
                      >
                        {formatPct(w.dayChangePct)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        handleRemoveWatchlist(w.yahooSymbol);
                      }}
                      className="p-1.5 rounded-lg text-foreground-muted hover:text-negative hover:bg-surface-muted cursor-pointer"
                      aria-label={`Remove ${w.yahooSymbol}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Positions Table */}
      <div className="rounded-xl border border-border bg-surface overflow-hidden">
        <div className="p-5 border-b border-border flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold tracking-[-0.02em]">Open Positions</h2>
            <p className="text-xs text-foreground-muted mt-0.5">
              Click any holding to load its interactive multi-timeframe chart above
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-foreground-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ticker, ISIN, name..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-border bg-background text-xs w-56 focus:outline-none focus:ring-2 focus:ring-foreground/20"
              />
            </div>

            <div className="inline-flex items-center gap-1 text-xs">
              {(["ALL", "ETF", "STOCK", "ACC", "DIST"] as FilterMode[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                    filter === f
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground-muted hover:text-foreground hover:bg-surface-muted"
                  }`}
                >
                  {f === "ALL" ? "All" : f === "ETF" ? "ETFs" : f === "STOCK" ? "Stocks" : f}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-surface-muted/50 text-foreground-muted">
                <th className="py-3 px-4 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("yahooSymbol")}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    Ticker / Asset <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium">ISIN</th>
                <th className="py-3 px-3 font-medium">Type / Dist.</th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("ter")}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    TER <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("quantity")}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    Qty <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("avgCostEur")}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    Avg Cost <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("currentPriceEur")}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    Live Price <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("dayChangePct")}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    Day % <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("unrealizedPnlEur")}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    Total P&amp;L <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("weightPct")}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    Weight % <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-foreground-muted">
                    Loading positions...
                  </td>
                </tr>
              ) : filteredPositions.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-foreground-muted">
                    No holdings match your current filter.
                  </td>
                </tr>
              ) : (
                filteredPositions.map((pos: EnrichedPosition) => {
                  const pnlUp = pos.unrealizedPnlEur >= 0;
                  const dayUp = pos.dayChangePct >= 0;
                  const active = selectedSymbol === pos.yahooSymbol;
                  return (
                    <tr
                      key={pos.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={active}
                      onClick={() => selectForChart(pos.yahooSymbol, pos.name)}
                      onKeyDown={(ev) => {
                        if (ev.key === "Enter" || ev.key === " ") {
                          ev.preventDefault();
                          selectForChart(pos.yahooSymbol, pos.name);
                        }
                      }}
                      className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50 ${
                        active ? "bg-accent-soft/60" : "hover:bg-surface-muted/50"
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <LineChart className="w-3.5 h-3.5 text-accent shrink-0" />
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-foreground flex items-center gap-1.5">
                              {pos.yahooSymbol}
                              <Link
                                href={`/research?q=${encodeURIComponent(pos.yahooSymbol)}`}
                                onClick={(e) => e.stopPropagation()}
                                className="text-foreground-muted hover:text-accent"
                                title="Open in Research Lab"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </Link>
                            </div>
                            <div className="text-[11px] text-foreground-muted truncate max-w-[230px]">
                              {pos.name}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[11px] text-foreground-muted">
                        {pos.isin}
                      </td>
                      <td className="py-3.5 px-3">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-muted text-[11px] font-medium">
                          {pos.assetType === "STOCK"
                            ? "Stock"
                            : pos.assetType === "BOND_ETF"
                              ? "Bond ETF"
                              : "ETF"}
                          <span className="text-foreground-muted">· {pos.distribution}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-right text-foreground-muted">
                        {pos.ter !== null ? `${pos.ter.toFixed(2)}%` : "—"}
                      </td>
                      <td className="py-3.5 px-3 text-right font-medium">
                        {formatNum(pos.quantity, pos.quantity % 1 === 0 ? 0 : 3)}
                      </td>
                      <td className="py-3.5 px-3 text-right">{formatEur(pos.avgCostEur)}</td>
                      <td className="py-3.5 px-3 text-right font-semibold">
                        {formatEur(pos.currentPriceEur)}
                      </td>
                      <td
                        className={`py-3.5 px-3 text-right font-medium ${
                          dayUp ? "text-positive" : "text-negative"
                        }`}
                      >
                        {formatPct(pos.dayChangePct)}
                      </td>
                      <td className="py-3.5 px-3 text-right">
                        <div
                          className={`font-semibold ${pnlUp ? "text-positive" : "text-negative"}`}
                        >
                          {formatEur(pos.unrealizedPnlEur, true)}
                        </div>
                        <div
                          className={`text-[11px] ${pnlUp ? "text-positive" : "text-negative"}`}
                        >
                          {formatPct(pos.unrealizedPnlPct)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="font-semibold">{pos.weightPct.toFixed(1)}%</div>
                        <div className="text-[11px] text-foreground-muted">
                          {formatEur(pos.marketValueEur)}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
