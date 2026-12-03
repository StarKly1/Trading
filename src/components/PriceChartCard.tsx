"use client";

import React, { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCurrency, formatPct } from "@/lib/format";
import type { ChartRange, ChartSeriesResponse } from "@/lib/types";

const RANGES: ChartRange[] = ["1D", "1M", "6M", "1Y", "5Y"];

export function PriceChartCard({
  symbol,
  title,
  height = 280,
}: {
  symbol: string;
  title?: string;
  height?: number;
}) {
  const [range, setRange] = useState<ChartRange>("6M");
  const [data, setData] = useState<ChartSeriesResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const id = window.requestAnimationFrame(() => {
      if (!cancelled) setLoading(true);
    });
    fetch(`/api/market/chart?symbol=${encodeURIComponent(symbol)}&range=${range}`)
      .then((r) => r.json())
      .then((json: ChartSeriesResponse) => {
        if (!cancelled) {
          setData(json);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(id);
    };
  }, [symbol, range]);

  const isPositive = (data?.changePct ?? 0) >= 0;
  const strokeColor = isPositive ? "var(--positive)" : "var(--negative)";
  const gradientId = `grad-${symbol.replace(/[^a-zA-Z0-9]/g, "")}-${range}`;

  return (
    <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 mb-4 border-b border-border">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold tracking-[-0.02em]">{title || symbol}</h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-surface-muted text-foreground-muted">
              {symbol}
            </span>
            {data?.source === "fallback" && (
              <span className="text-[11px] px-2 py-0.5 rounded bg-surface-muted text-foreground-muted">
                Cached preview
              </span>
            )}
          </div>
          {data && (
            <div className="flex items-baseline gap-2.5 mt-1.5 tabular-nums">
              <span className="text-2xl font-bold tracking-[-0.03em]">
                {formatCurrency(data.currentPrice, data.currency)}
              </span>
              <span
                className={`text-sm font-semibold whitespace-nowrap ${
                  isPositive ? "text-positive" : "text-negative"
                }`}
              >
                {formatCurrency(data.changeAbs, data.currency, true)} ({formatPct(data.changePct)})
              </span>
              <span className="text-xs text-foreground-muted">{range}</span>
            </div>
          )}
        </div>

        <div className="inline-flex items-center gap-1 text-xs">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                range === r
                  ? "bg-accent text-accent-foreground"
                  : "text-foreground-muted hover:text-foreground hover:bg-surface-muted"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <div style={{ height }} className="w-full">
        {loading ? (
          <div className="w-full h-full rounded-xl bg-surface-muted animate-pulse" />
        ) : data && data.points.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={strokeColor} stopOpacity={0.22} />
                  <stop offset="95%" stopColor={strokeColor} stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="opacity-10" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "var(--foreground-muted)" }}
                axisLine={false}
                tickLine={false}
                minTickGap={32}
              />
              <YAxis
                domain={["auto", "auto"]}
                tick={{ fontSize: 11, fill: "var(--foreground-muted)" }}
                axisLine={false}
                tickLine={false}
                width={56}
                tickFormatter={(v: number) => `${v.toFixed(0)}`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--surface)",
                  borderColor: "var(--border)",
                  borderRadius: "12px",
                  fontSize: "12px",
                  color: "var(--foreground)",
                }}
                formatter={(val: unknown) => [
                  formatCurrency(Number(val), data.currency),
                  "Price",
                ]}
              />
              <Area
                type="monotone"
                dataKey="close"
                stroke={strokeColor}
                strokeWidth={2}
                fillOpacity={1}
                fill={`url(#${gradientId})`}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 0 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="w-full h-full flex items-center justify-center text-sm text-foreground-muted">
            No price history available for {symbol}.
          </div>
        )}
      </div>
    </div>
  );
}
