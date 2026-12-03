"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Brain,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  RefreshCw,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { formatEur } from "@/lib/format";
import type { BriefCadence, PortfolioBriefMetrics, PortfolioBriefRecord } from "@/lib/types";

interface BriefsBootstrapResponse {
  previewMetrics: PortfolioBriefMetrics;
  briefs: PortfolioBriefRecord[];
  geminiConfigured: boolean;
}

export function PortfolioBriefPanel() {
  const [cadence, setCadence] = useState<BriefCadence>("weekly");
  const [modelTier, setModelTier] = useState<"fast" | "deep">("fast");
  const [preview, setPreview] = useState<PortfolioBriefMetrics | null>(null);
  const [briefs, setBriefs] = useState<PortfolioBriefRecord[]>([]);
  const [selectedBriefId, setSelectedBriefId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const loadBriefs = useCallback(async (cad: BriefCadence) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/briefs?cadence=${cad}`);
      const json = (await res.json()) as BriefsBootstrapResponse;
      if (json.previewMetrics) setPreview(json.previewMetrics);
      const list = json.briefs ?? [];
      setBriefs(list);
      setSelectedBriefId((prev) => prev ?? list[0]?.id ?? null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void loadBriefs(cadence);
    });
    return () => window.cancelAnimationFrame(id);
  }, [cadence, loadBriefs]);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await fetch("/api/briefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cadence, modelTier }),
      });
      const json = (await res.json()) as { brief?: PortfolioBriefRecord };
      if (json.brief) {
        setBriefs((prev) => [json.brief!, ...prev]);
        setSelectedBriefId(json.brief.id);
        setExpanded(true);
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/briefs/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      setBriefs((prev) => {
        const next = prev.filter((b) => b.id !== id);
        if (selectedBriefId === id) {
          setSelectedBriefId(next[0]?.id ?? null);
        }
        return next;
      });
    }
  };

  const activeBrief = briefs.find((b) => b.id === selectedBriefId) ?? briefs[0] ?? null;

  return (
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-border">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.11em] text-foreground-muted font-medium">
            <FileText className="w-3.5 h-3.5 text-signal" />
            <span>EXECUTIVE WEALTH DIGEST · LOCAL ARCHIVE</span>
          </div>
          <h2 className="text-sm sm:text-base font-bold tracking-[-0.015em] mt-1">
            Weekly / Monthly Portfolio Brief
          </h2>
          <p className="text-xs text-foreground-muted mt-0.5">
            One-click Gemini wealth memo covering net worth delta, cash drag, DCA drift, and
            upcoming 90-day Portugal IRS holding-period cliffs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-background border border-border text-xs">
            <button
              type="button"
              onClick={() => setCadence("weekly")}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                cadence === "weekly"
                  ? "bg-accent text-accent-foreground"
                  : "text-foreground-muted hover:text-foreground"
              }`}
            >
              Weekly
            </button>
            <button
              type="button"
              onClick={() => setCadence("monthly")}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                cadence === "monthly"
                  ? "bg-accent text-accent-foreground"
                  : "text-foreground-muted hover:text-foreground"
              }`}
            >
              Monthly
            </button>
          </div>

          <div className="inline-flex p-0.5 rounded-lg bg-background border border-border text-xs">
            <button
              type="button"
              onClick={() => setModelTier("fast")}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium cursor-pointer ${
                modelTier === "fast"
                  ? "bg-accent text-accent-foreground"
                  : "text-foreground-muted hover:text-foreground"
              }`}
              title="Gemini 4 Neon (Fast)"
            >
              <Zap className="w-3 h-3" />
              Neon
            </button>
            <button
              type="button"
              onClick={() => setModelTier("deep")}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium cursor-pointer ${
                modelTier === "deep"
                  ? "bg-accent text-accent-foreground"
                  : "text-foreground-muted hover:text-foreground"
              }`}
              title="Gemini 4 Carbon (Deep)"
            >
              <Brain className="w-3 h-3" />
              Carbon
            </button>
          </div>

          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {generating ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {generating ? "Drafting..." : `Generate ${cadence === "weekly" ? "Weekly" : "Monthly"} Brief`}
          </button>
        </div>
      </div>

      {/* Zero-token live deterministic telemetry strip */}
      {!loading && preview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
          <div className="rounded-lg border border-border bg-background p-3">
            <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted">
              Cash Drag
            </div>
            <div className="text-sm font-bold mt-0.5 whitespace-nowrap">
              {preview.cashDragPct.toFixed(1)}%{" "}
              <span className="text-[11px] font-normal text-foreground-muted">
                ({formatEur(preview.freeCashEur)})
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-background p-3">
            <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted">
              DCA Target Drift
            </div>
            <div className="text-sm font-bold mt-0.5 whitespace-nowrap">
              {preview.dcaDriftPct !== null ? `${preview.dcaDriftPct.toFixed(1)}%` : "No targets"}
              {preview.topUnderweightSymbol && (
                <span className="ml-1.5 text-[11px] font-mono font-normal text-signal">
                  Buy {preview.topUnderweightSymbol}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-background p-3">
            <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted">
              {cadence === "weekly" ? "7d Activity" : "30d Activity"}
            </div>
            <div className="text-sm font-bold mt-0.5 whitespace-nowrap">
              {preview.recentOrdersCount} order{preview.recentOrdersCount === 1 ? "" : "s"}
              {preview.recentDividendsEur > 0 && (
                <span className="ml-1.5 text-[11px] font-normal text-positive">
                  +{formatEur(preview.recentDividendsEur)} div
                </span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-background p-3">
            <div className="text-[10px] uppercase tracking-[0.07em] text-foreground-muted flex items-center gap-1">
              <Clock className="w-3 h-3 text-signal" />
              90d IRS Cliffs
            </div>
            <div className="text-sm font-bold mt-0.5 whitespace-nowrap">
              {preview.upcomingMilestones.length} lot{preview.upcomingMilestones.length === 1 ? "" : "s"}
              {preview.upcomingMilestones[0] && (
                <span className="ml-1.5 text-[11px] font-mono font-normal text-foreground-muted">
                  Next: {preview.upcomingMilestones[0].daysUntil}d
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Archived Brief Reader */}
      {activeBrief ? (
        <div className="rounded-lg border border-border bg-background">
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/70">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2 py-0.5 rounded bg-surface-muted font-mono text-[10px] uppercase font-semibold">
                {activeBrief.cadence}
              </span>
              <span className="font-semibold text-foreground">{activeBrief.periodLabel}</span>
              <span className="text-[11px] text-foreground-muted font-mono">
                · {new Date(activeBrief.createdAt).toLocaleDateString("en-IE")} ·{" "}
                {formatEur(activeBrief.totalValueEur)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {briefs.length > 1 && (
                <select
                  value={activeBrief.id}
                  onChange={(e) => {
                    setSelectedBriefId(e.target.value);
                    setExpanded(true);
                  }}
                  className="px-2 py-1 rounded border border-border bg-surface text-[11px] font-mono"
                >
                  {briefs.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.createdAt.slice(0, 10)} · {b.cadence} ({formatEur(b.totalValueEur)})
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => void handleDelete(activeBrief.id)}
                className="p-1 rounded hover:bg-surface-muted text-foreground-muted hover:text-negative cursor-pointer"
                title="Delete archived brief"
                aria-label="Delete archived brief"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setExpanded((e) => !e)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border bg-surface hover:bg-surface-muted text-[11px] font-medium cursor-pointer"
              >
                {expanded ? (
                  <>
                    Collapse <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Read Brief <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>

          {expanded && (
            <div className="p-4 sm:p-5">
              <MarkdownRenderer content={activeBrief.briefMd} />
            </div>
          )}
        </div>
      ) : (
        <div className="text-xs text-foreground-muted">
          No briefs archived yet. Generate your first {cadence} executive digest above — every brief
          is stored permanently in local SQLite so future briefs can track your exact net-worth delta.
        </div>
      )}
    </section>
  );
}
