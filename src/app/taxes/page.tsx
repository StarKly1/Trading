"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Upload,
  Download,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Info,
  Clock,
} from "lucide-react";
import { PortugalFilingAssistant } from "@/components/PortugalFilingAssistant";
import { WhatIfSellSimulator } from "@/components/WhatIfSellSimulator";
import { formatEur, formatNum, formatPct } from "@/lib/format";
import { getPtIrsSchedule, simulatePortugalIrs } from "@/lib/pt-irs-simulator";
import type { FifoDisposalRow, PortugalTaxReport } from "@/lib/types";

function formatSignedExclusion(excludedEur: number): string {
  // excludedEur > 0 reduces a gain (-€X); excludedEur < 0 reduces a loss (+€X added back)
  if (Math.abs(excludedEur) < 0.005) return formatEur(0);
  return excludedEur > 0
    ? `-${formatEur(excludedEur)}`
    : `+${formatEur(Math.abs(excludedEur))}`;
}

function DisposalTable({
  rows,
  emptyMessage,
}: {
  rows: FifoDisposalRow[];
  emptyMessage: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr className="border-b border-border bg-surface-muted/50 text-[11px] uppercase tracking-[0.05em] text-foreground-muted">
            <th className="py-3 px-4 font-medium">Source / Counterparty</th>
            <th className="py-3 px-2.5 font-medium">Code</th>
            <th className="py-3 px-3 font-medium">ISIN / Asset</th>
            <th className="py-3 px-2.5 font-medium text-right">Qty</th>
            <th className="py-3 px-2.5 font-medium">Acq. Date</th>
            <th className="py-3 px-2.5 font-medium">Sale Date</th>
            <th className="py-3 px-2.5 font-medium text-right">Holding</th>
            <th className="py-3 px-2.5 font-medium text-right">Acq. EUR (Portal)</th>
            <th className="py-3 px-2.5 font-medium text-right">Sale EUR</th>
            <th className="py-3 px-2.5 font-medium text-right">Fees</th>
            <th className="py-3 px-2.5 font-medium text-right">Raw Gain/Loss</th>
            <th className="py-3 px-2.5 font-medium text-right">Excl.</th>
            <th className="py-3 px-4 font-medium text-right">Taxable EUR</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border tabular-nums">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={13} className="py-10 text-center text-foreground-muted">
                {emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const pos = row.grossGainLossEur >= 0;
              const coeff = row.inflationCoefficient ?? 1.0;
              const adjAcq = row.adjustedAcquisitionValueEur ?? row.acquisitionValueEur;
              return (
                <tr key={row.id} className="hover:bg-surface-muted/45 transition-colors">
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div>
                      <span className="font-mono font-semibold text-foreground">
                        {row.countryCodePt}
                      </span>{" "}
                      <span className="text-foreground-muted">{row.countryNamePt}</span>
                    </div>
                    {row.counterpartyCountryCodePt && !row.isDomesticPt && (
                      <div className="text-[10px] text-foreground-muted">
                        Contraparte: {row.counterpartyCountryCodePt} {row.counterpartyCountryNamePt}
                      </div>
                    )}
                    {row.isBlacklistedJurisdiction && (
                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-signal/12 text-signal text-[10px] font-semibold">
                        35% Lista Negra
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-2.5 whitespace-nowrap">
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold ${
                        row.codigoRendimento === "G20"
                          ? "bg-accent text-accent-foreground"
                          : "bg-surface-muted text-foreground"
                      }`}
                    >
                      {row.codigoRendimento}
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-mono font-semibold text-foreground">{row.isin}</div>
                    <div className="text-[11px] text-foreground-muted truncate max-w-[180px]">
                      {row.name}
                    </div>
                  </td>
                  <td className="py-3 px-2.5 text-right whitespace-nowrap">
                    {formatNum(row.quantity, row.quantity % 1 === 0 ? 0 : 3)}
                  </td>
                  <td className="py-3 px-2.5 font-mono whitespace-nowrap">{row.acquisitionDate}</td>
                  <td className="py-3 px-2.5 font-mono whitespace-nowrap">{row.saleDate}</td>
                  <td className="py-3 px-2.5 text-right whitespace-nowrap">
                    <div>
                      {row.holdingYears.toFixed(1)}y ({row.holdingDays}d)
                    </div>
                    {row.shortTermEnglobamentoFlag && (
                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-signal/12 text-signal text-[10px] font-semibold">
                        &lt;365d Englob.
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-2.5 text-right whitespace-nowrap">
                    <div className="font-medium">{formatEur(row.acquisitionValueEur)}</div>
                    {coeff > 1 ? (
                      <div className="text-[10px] text-foreground-muted">
                        Art. 50.º ×{coeff.toFixed(2)} → {formatEur(adjAcq)}
                      </div>
                    ) : row.inflationCoeffFallback ? (
                      <div className="text-[10px] text-signal">×1.00 (fallback)</div>
                    ) : null}
                  </td>
                  <td className="py-3 px-2.5 text-right whitespace-nowrap">
                    {formatEur(row.saleValueEur)}
                  </td>
                  <td className="py-3 px-2.5 text-right text-foreground-muted whitespace-nowrap">
                    {formatEur(row.expensesEur)}
                  </td>
                  <td
                    className={`py-3 px-2.5 text-right font-semibold whitespace-nowrap ${
                      pos ? "text-positive" : "text-negative"
                    }`}
                  >
                    {formatEur(row.grossGainLossEur, true)}
                  </td>
                  <td className="py-3 px-2.5 text-right whitespace-nowrap">
                    <span className="px-1.5 py-0.5 rounded bg-surface-muted font-medium">
                      {row.exclusionRatePct}%
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-bold whitespace-nowrap">
                    {formatEur(row.taxableGainLossEur, true)}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function PortugalTaxCenterPage() {
  const [report, setReport] = useState<PortugalTaxReport | null>(null);
  const [selectedYear, setSelectedYear] = useState<number | undefined>(undefined);
  const [applyInflation, setApplyInflation] = useState<boolean>(true);
  const [etfCode, setEtfCode] = useState<"G01" | "G20">("G20");
  const [loading, setLoading] = useState(true);

  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<string | null>(null);
  const [uploadWarnings, setUploadWarnings] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [expandedCountries, setExpandedCountries] = useState<Record<string, boolean>>({});
  const [otherAnnualIncomeEur, setOtherAnnualIncomeEur] = useState<string>("45000");
  const [simEnglobarCatG, setSimEnglobarCatG] = useState<boolean>(false);
  const [simEnglobarCatE, setSimEnglobarCatE] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadReport = useCallback(
    async (opts?: { year?: number; inflation?: boolean; etf?: "G01" | "G20" }) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        const yr = opts?.year !== undefined ? opts.year : selectedYear;
        const inf = opts?.inflation !== undefined ? opts.inflation : applyInflation;
        const code = opts?.etf !== undefined ? opts.etf : etfCode;

        if (yr !== undefined) params.set("year", String(yr));
        params.set("inflation", inf ? "1" : "0");
        params.set("etfCode", code);

        const res = await fetch(`/api/taxes?${params.toString()}`);
        const json = (await res.json()) as PortugalTaxReport;
        setReport(json);
        setSelectedYear(json.taxYear);
      } finally {
        setLoading(false);
      }
    },
    [selectedYear, applyInflation, etfCode]
  );

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void loadReport();
    });
    return () => window.cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    setUploadResult(null);
    setUploadWarnings([]);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/taxes/import", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        summary?: {
          buysImported: number;
          sellsImported: number;
          dividendsImported: number;
          interestImported?: number;
          splitsImported?: number;
          positionsRebuilt: number;
          warnings?: string[];
          taxYearsCovered: number[];
        };
      };
      if (!res.ok) {
        setUploadError(json.error || "Failed to parse CSV");
      } else if (json.summary) {
        const s = json.summary;
        const parts = [
          `${s.buysImported} buys`,
          `${s.sellsImported} sells`,
          `${s.dividendsImported} dividends`,
        ];
        if (s.interestImported) parts.push(`${s.interestImported} cash interest (E21)`);
        if (s.splitsImported) parts.push(`${s.splitsImported} stock splits`);
        setUploadResult(`Imported ${parts.join(", ")} · Rebuilt ${s.positionsRebuilt} open positions.`);
        setUploadWarnings(s.warnings ?? []);
        const latestYear = s.taxYearsCovered[0];
        await loadReport({ year: latestYear });
      }
    } catch (err) {
      setUploadError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const handleResetDemo = async () => {
    await fetch("/api/demo/reset", { method: "POST" });
    setUploadResult("Restored realistic EUR ETF demo portfolio & multi-year tax lots.");
    setUploadWarnings([]);
    setUploadError(null);
    await loadReport({ year: undefined });
  };

  const toggleCountryExpand = (key: string) => {
    setExpandedCountries((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Client-side Englobamento vs 28% Autonomous Simulation (Art. 68.º, 68.º-A, 72.º n.º 14, 81.º CIRS)
  const englobamentoSim = useMemo(() => {
    if (!report) return null;
    const baseIncome = Math.max(0, Number(otherAnnualIncomeEur.replace(/[^\d.]/g, "")) || 0);
    return simulatePortugalIrs(report, baseIncome, {
      englobarCatG: simEnglobarCatG,
      englobarCatE: simEnglobarCatE,
    });
  }, [report, otherAnnualIncomeEur, simEnglobarCatG, simEnglobarCatE]);

  if (loading && !report) {
    return (
      <div className="space-y-6">
        <div className="h-32 rounded-xl border border-border bg-surface animate-pulse" />
        <div className="h-64 rounded-xl border border-border bg-surface animate-pulse" />
      </div>
    );
  }

  if (!report) return null;

  const { summary, buckets, taxLossHarvesting } = report;
  const exportQs = `year=${report.taxYear}&inflation=${applyInflation ? "1" : "0"}&etfCode=${etfCode}`;
  const anexoGRows = report.anexoG ?? [];
  const interestRows = report.quadro8InterestByCountry ?? [];
  const domesticPtDivs = report.domesticDividendsPT ?? [];
  const activeIrsSchedule = getPtIrsSchedule(report.taxYear);

  return (
    <div className="space-y-7">
      {/* Editorial Masthead & Controls */}
      <section className="pb-6 border-b border-border space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.11em] text-foreground-muted font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-signal" />
              <span>
                MODELO 3 · ANEXO J &amp; G · STRICT FIFO · {report.dataSource.toUpperCase()}
              </span>
            </div>
            <h2 className="text-3xl font-bold tracking-[-0.04em] mt-1">
              Portugal IRS Ledger ({report.taxYear})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Art. 50.º Inflation Coefficient Toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !applyInflation;
                setApplyInflation(next);
                loadReport({ inflation: next });
              }}
              className={`px-3 py-1.5 rounded-lg border transition-colors cursor-pointer font-medium ${
                applyInflation
                  ? "bg-accent text-accent-foreground border-accent"
                  : "bg-surface border-border text-foreground-muted hover:text-foreground"
              }`}
              title="Estimate Portuguese monetary devaluation (Art. 50.º CIRS) for eligible corporate shares (STOCK) held strictly > 24 months (ETFs/OICs excluded)"
            >
              Art. 50.º (Stocks): {applyInflation ? "On" : "Off"}
            </button>

            {/* ETF Income Code Toggle (G20 default vs G01) */}
            <div className="inline-flex items-center rounded-lg border border-border bg-surface p-0.5">
              <span className="text-foreground-muted px-2">ETF</span>
              {(["G20", "G01"] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setEtfCode(code);
                    loadReport({ etf: code });
                  }}
                  className={`px-2 py-1 rounded-md font-mono font-semibold transition-colors cursor-pointer ${
                    etfCode === code
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground-muted hover:text-foreground"
                  }`}
                  title={
                    code === "G20"
                      ? "Unidades de Participação em OIC estrangeiros (strict AT/OCC classification for UCITS ETFs)"
                      : "Ações / Valores Mobiliários (alternative filing code — verify with Contabilista Certificado)"
                  }
                >
                  {code}
                </button>
              ))}
            </div>

            <select
              aria-label="Tax year"
              value={selectedYear ?? report.taxYear}
              onChange={(e) => {
                const yr = Number(e.target.value);
                setSelectedYear(yr);
                loadReport({ year: yr });
              }}
              className="px-3 py-1.5 rounded-lg border border-border bg-surface font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-foreground/20 cursor-pointer"
            >
              {report.availableYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            <a
              href={`/api/taxes/export?${exportQs}&section=all`}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent text-accent-foreground font-semibold hover:opacity-90 transition-opacity"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </a>

            {report.dataSource !== "demo" && (
              <button
                type="button"
                onClick={handleResetDemo}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface text-foreground-muted hover:text-foreground hover:bg-surface-muted cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Demo
              </button>
            )}
          </div>
        </div>

        {/* Clean 5-Figure Editorial Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-y-5 gap-x-6 pt-5 border-t border-border/70 tabular-nums">
          <div>
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Realized {applyInflation ? "(Art. 50.º)" : "(Nominal)"}
            </div>
            <div
              className={`text-2xl font-bold tracking-[-0.03em] mt-1 whitespace-nowrap ${
                summary.totalRawCapitalGainEur >= 0 ? "text-positive" : "text-negative"
              }`}
            >
              {formatEur(summary.totalRawCapitalGainEur, true)}
            </div>
            <div className="text-[11px] text-foreground-muted mt-0.5">
              {summary.totalDisposals} FIFO lots in {report.taxYear}
            </div>
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Holding Exclusions
            </div>
            <div className="text-2xl font-bold tracking-[-0.03em] mt-1 whitespace-nowrap">
              {formatSignedExclusion(summary.totalExcludedGainEur)}
            </div>
            <div className="text-[11px] text-foreground-muted mt-0.5">
              Art. 43.º n.º 5 (gains &amp; losses)
            </div>
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Taxable Cap. Gain
            </div>
            <div className="text-2xl font-bold tracking-[-0.03em] mt-1 whitespace-nowrap">
              {formatEur(summary.totalTaxableCapitalGainEur, true)}
            </div>
            <div className="text-[11px] text-foreground-muted mt-0.5">
              Fees {formatEur(summary.totalExpensesEur)} deducted
            </div>
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Est. Autonomous Tax
            </div>
            <div className="text-2xl font-bold tracking-[-0.03em] mt-1 whitespace-nowrap">
              {formatEur(summary.estimatedCapitalGainsTax28Eur)}
            </div>
            <div className="text-[11px] text-foreground-muted mt-0.5">
              {summary.hasBlacklistedJurisdiction
                ? "Includes 35% blacklisted rate"
                : summary.hasShortTermEnglobamentoRisk
                  ? "Check <365d rule"
                  : "Standard 28% flat rate"}
            </div>
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-[0.07em] text-foreground-muted">
              Quadro 8 (E11 + E21)
            </div>
            <div className="text-2xl font-bold tracking-[-0.03em] mt-1 whitespace-nowrap">
              {formatEur(summary.totalDividendsGrossEur + (summary.totalInterestGrossEur ?? 0))}
            </div>
            <div className="text-[11px] text-foreground-muted mt-0.5">
              Divs {formatEur(summary.totalDividendsGrossEur)} · Int{" "}
              {formatEur(summary.totalInterestGrossEur ?? 0)}
            </div>
          </div>
        </div>
      </section>

      {/* Report-level warnings */}
      {report.warnings && report.warnings.length > 0 && (
        <div className="rounded-xl border border-signal/35 bg-surface px-4 py-3.5 space-y-1.5">
          {report.warnings.map((w, idx) => (
            <div key={idx} className="flex items-start gap-2.5 text-xs text-foreground">
              <AlertTriangle className="w-4 h-4 text-signal shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Trading 212 CSV Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const f = e.dataTransfer.files?.[0];
          if (f) handleFileUpload(f);
        }}
        className={`rounded-xl border border-dashed p-5 transition-colors ${
          dragActive
            ? "border-signal bg-accent-soft/50"
            : "border-border bg-surface hover:border-foreground/40"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-9 h-9 rounded-lg border border-border bg-background flex items-center justify-center shrink-0">
              <Upload className="w-4 h-4 text-foreground" />
            </div>
            <div>
              <h3 className="text-sm font-bold tracking-tight">
                Import Trading 212 CSV Export (History → Export)
              </h3>
              <p className="text-xs text-foreground-muted mt-0.5">
                Supports US &amp; European CSV formats (`;` or `,`), stock splits, interest on cash
                (E21), dividends with foreign WHT, fees, and FX rates. Idempotent &amp; atomic.
              </p>
            </div>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileUpload(f);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg border border-border bg-background hover:bg-surface-muted text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {uploading ? "Importing..." : "Select CSV File"}
            </button>
          </div>
        </div>

        {uploadResult && (
          <div className="mt-3 flex items-center gap-2 text-xs text-positive bg-surface-muted px-3 py-2 rounded-lg">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{uploadResult}</span>
          </div>
        )}
        {uploadWarnings.length > 0 && (
          <div className="mt-2 space-y-1 text-xs text-foreground-muted bg-surface-muted px-3 py-2 rounded-lg">
            {uploadWarnings.map((w, i) => (
              <div key={i} className="flex items-start gap-2">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-signal" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}
        {uploadError && (
          <div className="mt-3 flex items-center gap-2 text-xs text-negative bg-surface-muted px-3 py-2 rounded-lg">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}
      </div>

      {/* Mandatory Englobamento Warning Banner if < 365 days sales exist */}
      {summary.hasShortTermEnglobamentoRisk && (
        <div className="rounded-xl border border-signal/40 bg-surface p-4 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-signal shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <div className="font-bold text-foreground">
              Short-Term Holding Alert (&lt; 365 days): Mandatory Englobamento Check
            </div>
            <p className="text-foreground-muted mt-0.5 tabular-nums">
              You have{" "}
              <strong className="text-foreground">
                {buckets.lte_2y.under365DaysCount} realized disposal(s)
              </strong>{" "}
              held for fewer than 365 days totaling{" "}
              <strong className="text-foreground">
                {formatEur(buckets.lte_2y.under365DaysGainEur, true)}
              </strong>
              . Under Portuguese IRS rules (Art. 72.º n.º 14 CIRS), short-term capital gains
              (&lt;365 days) must be aggregated (<em>englobamento obrigatório</em>) if your total
              taxable income is equal to or exceeds{" "}
              <strong className="text-foreground">
                {formatEur(activeIrsSchedule.topBracketThresholdEur)}
              </strong>{" "}
              ({activeIrsSchedule.citation}).
            </p>
          </div>
        </div>
      )}

      {/* Englobamento vs. 28% Autonomous Simulator */}
      {englobamentoSim && (
        <section className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-border">
            <div>
              <h3 className="text-sm font-bold tracking-[-0.015em]">
                Englobamento vs. Autonomous Tax Simulator ({englobamentoSim.schedule.yearLabel})
              </h3>
              <p className="text-xs text-foreground-muted mt-0.5">
                {englobamentoSim.schedule.citation} + Art. 68.º-A Solidariedade + Art. 81.º
                per-country CDT credit caps · Toggle Cat. G &amp; Cat. E independently
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="inline-flex items-center rounded-lg border border-border bg-background p-0.5">
                <button
                  type="button"
                  onClick={() => setSimEnglobarCatG((v) => !v)}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                    simEnglobarCatG
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground-muted hover:text-foreground"
                  }`}
                >
                  Cat. G: {simEnglobarCatG ? "Englobar" : "28%"}
                </button>
                <button
                  type="button"
                  onClick={() => setSimEnglobarCatE((v) => !v)}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                    simEnglobarCatE
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground-muted hover:text-foreground"
                  }`}
                >
                  Cat. E: {simEnglobarCatE ? "Englobar" : "28%"}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="other-income-input" className="text-foreground-muted font-medium">
                  Other Taxable Income (€):
                </label>
                <input
                  id="other-income-input"
                  type="number"
                  min={0}
                  step={1000}
                  value={otherAnnualIncomeEur}
                  onChange={(e) => setOtherAnnualIncomeEur(e.target.value)}
                  className="w-28 px-3 py-1.5 rounded-lg border border-border bg-background font-mono font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-foreground/20"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs tabular-nums">
            <div className="rounded-lg border border-border bg-background/60 p-4">
              <div className="text-[11px] uppercase tracking-[0.06em] text-foreground-muted">
                All-Autonomous Baseline
              </div>
              <div className="text-xl font-bold mt-1 whitespace-nowrap">
                {formatEur(englobamentoSim.allAutonomousBaseline.totalNetTaxEur)}
              </div>
              <div className="text-[11px] text-foreground-muted mt-1">
                Cat. G {formatEur(englobamentoSim.allAutonomousBaseline.catGTaxEur)} · Cat. E{" "}
                {formatEur(englobamentoSim.allAutonomousBaseline.catENetTaxEur)} (CDT credit{" "}
                {formatEur(englobamentoSim.allAutonomousBaseline.whtCreditEur)})
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background/60 p-4">
              <div className="text-[11px] uppercase tracking-[0.06em] text-foreground-muted">
                Selected: {englobamentoSim.selected.label}
              </div>
              <div className="text-xl font-bold mt-1 whitespace-nowrap">
                {formatEur(englobamentoSim.selected.totalNetTaxEur)}
              </div>
              <div className="text-[11px] text-foreground-muted mt-1">
                Combined {formatEur(englobamentoSim.selected.combinedProgressiveIncomeEur)} ·{" "}
                <strong className="text-foreground">
                  {englobamentoSim.selected.marginalBracket.label}
                </strong>
                {englobamentoSim.selected.solidarityDeltaEur > 0 && (
                  <span>
                    {" "}
                    (+{formatEur(englobamentoSim.selected.solidarityDeltaEur)} Solidariedade)
                  </span>
                )}
              </div>
            </div>

            <div
              className={`rounded-lg border p-4 flex flex-col justify-between ${
                englobamentoSim.mandatoryShortTermTriggered
                  ? "border-signal/50 bg-signal/5"
                  : "border-border bg-surface-muted/60"
              }`}
            >
              <div
                className={`font-bold ${
                  englobamentoSim.mandatoryShortTermTriggered ? "text-signal" : "text-positive"
                }`}
              >
                {englobamentoSim.mandatoryShortTermTriggered
                  ? "Mandatory <365d Englobamento Triggered"
                  : englobamentoSim.bestStrategy.id === "both_autonomous"
                    ? `Optimal: Autonomous (${formatEur(englobamentoSim.bestStrategy.totalNetTaxEur)})`
                    : `Optimal: ${englobamentoSim.bestStrategy.label} (saves ~${formatEur(
                        englobamentoSim.allAutonomousBaseline.totalNetTaxEur -
                          englobamentoSim.bestStrategy.totalNetTaxEur
                      )})`}
              </div>
              <div className="text-[11px] text-foreground-muted mt-1 leading-relaxed">
                {englobamentoSim.mandatoryShortTermTriggered
                  ? `Base income + short-term (<365d) gains ≥ ${formatEur(
                      englobamentoSim.schedule.topBracketThresholdEur
                    )} — Art. 72.º n.º 14 mandates aggregating the <365d slice.`
                  : englobamentoSim.bestStrategy.id !== "both_autonomous"
                    ? "Your marginal IRS bracket is below 28% for at least one category, making partial or full englobamento favorable."
                    : "Your marginal bracket exceeds 28%; keep autonomous taxation unless carrying forward a net Category G loss."}
              </div>
            </div>
          </div>

          {(englobamentoSim.hasLossCarryForwardOption ||
            englobamentoSim.selected.excessNonCreditableWhtEur > 0.01) && (
            <div className="space-y-1.5 pt-2 border-t border-border/70 text-xs text-foreground-muted">
              {englobamentoSim.hasLossCarryForwardOption && (
                <div className="flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-foreground shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-foreground">Art. 55.º n.º 1 al. d) CIRS:</strong> You
                    have a net taxable capital loss of{" "}
                    <strong className="text-foreground">
                      -{formatEur(englobamentoSim.netCapitalLossEur)}
                    </strong>
                    . You can only carry this loss forward to offset future capital gains for{" "}
                    <strong className="text-foreground">5 years</strong> if you elect{" "}
                    <em>englobamento</em> for Category G on Modelo 3.
                  </span>
                </div>
              )}
              {englobamentoSim.selected.excessNonCreditableWhtEur > 0.01 && (
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-signal shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-foreground">Art. 81.º CIRS (CDT Credit Cap):</strong>{" "}
                    <strong className="text-foreground">
                      {formatEur(englobamentoSim.selected.excessNonCreditableWhtEur)}
                    </strong>{" "}
                    of foreign dividend withholding tax exceeds the bilateral Double Taxation Treaty
                    credit cap (typically 15% or 10%) and cannot be credited on Modelo 3; excess WHT
                    must be reclaimed directly from the source country tax authority.
                  </span>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Holding-Period Exclusion Calculator (4 Monochrome Architectural Buckets) */}
      <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
        <div className="pb-4 border-b border-border">
          <h3 className="text-sm font-bold tracking-[-0.015em]">
            Holding-Period Exclusion Calculator (Art. 43.º n.º 5 CIRS · Lei n.º 31/2024)
          </h3>
          <p className="text-xs text-foreground-muted mt-0.5">
            Automatic FIFO bucketing for regulated-market securities (applies symmetrically to both
            positive gains and negative losses; blacklisted jurisdictions excluded)
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4 tabular-nums">
          {[
            {
              title: "≤ 2 Years",
              rate: "0% Excl.",
              data: buckets.lte_2y,
              note:
                buckets.lte_2y.under365DaysCount > 0
                  ? `${buckets.lte_2y.under365DaysCount} lot(s) < 365d flagged`
                  : "No <365d lots",
            },
            {
              title: "> 2 & < 5 Years",
              rate: "10% Excl.",
              data: buckets.gt_2y_lt_5y,
              note: "90% of gain or loss considered",
            },
            {
              title: "≥ 5 & < 8 Years",
              rate: "20% Excl.",
              data: buckets.gte_5y_lt_8y,
              note: "80% of gain or loss considered",
            },
            {
              title: "≥ 8 Years",
              rate: "30% Excl.",
              data: buckets.gte_8y,
              note: "70% of gain or loss considered",
            },
          ].map((b) => (
            <div
              key={b.title}
              className="rounded-lg border border-border bg-background/60 p-4 flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold">{b.title}</span>
                <span className="px-2 py-0.5 rounded bg-surface-muted font-mono text-[11px] font-semibold text-foreground">
                  {b.rate}
                </span>
              </div>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-foreground-muted">Lots / Raw</span>
                  <span className="font-medium whitespace-nowrap">
                    {b.data.count} · {formatEur(b.data.rawGainLossEur, true)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-foreground-muted">Excluded</span>
                  <span className="font-medium whitespace-nowrap">
                    {formatSignedExclusion(b.data.excludedEur)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-1.5 border-t border-border">
                  <span className="font-semibold">Taxable</span>
                  <span className="font-bold whitespace-nowrap">
                    {formatEur(b.data.taxableEur, true)}
                  </span>
                </div>
              </div>
              <div className="text-[11px] text-foreground-muted">{b.note}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Quadro 9.2A — Foreign Capital Gains FIFO Table */}
      <section className="rounded-xl border border-border bg-surface overflow-hidden">
        <div className="p-5 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold tracking-[-0.015em]">
              Anexo J — Quadro 9.2A: Alienação Onerosa de Valores Mobiliários Estrangeiros (
              {report.taxYear})
            </h3>
            <p className="text-xs text-foreground-muted mt-0.5">
              Strict FIFO per ISIN in EUR (splits adjusted) · Stocks: G01 · UCITS ETFs:{" "}
              <strong className="text-foreground">{etfCode}</strong> · Art. 50.º:{" "}
              <strong className="text-foreground">
                {applyInflation ? "Stocks >24m only" : "Off"}
              </strong>{" "}
              · Enter <strong className="text-foreground">original unadjusted Acq. EUR</strong> in
              Portal das Finanças
            </p>
          </div>
          <a
            href={`/api/taxes/export?${exportQs}&section=quadro92a`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-medium hover:bg-surface-muted"
          >
            <Download className="w-3.5 h-3.5" />
            Quadro 9.2A CSV
          </a>
        </div>

        <DisposalTable
          rows={report.quadro92A}
          emptyMessage={`No foreign realized disposals recorded for ${report.taxYear}.`}
        />
      </section>

      {/* Anexo G — Domestic Portuguese Securities */}
      {anexoGRows.length > 0 && (
        <section className="rounded-xl border border-foreground/30 bg-surface overflow-hidden">
          <div className="p-5 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold tracking-[-0.015em]">
                Anexo G — Valores Mobiliários Portugueses (ISIN PT · {report.taxYear})
              </h3>
              <p className="text-xs text-foreground-muted mt-0.5">
                Domestic Portuguese securities separated from foreign Anexo J and reported on Anexo
                G (Quadro 9)
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-md bg-surface-muted font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
              Taxable: {formatEur(summary.totalAnexoGTaxableGainEur ?? 0, true)}
            </span>
          </div>
          <DisposalTable
            rows={anexoGRows}
            emptyMessage={`No domestic PT disposals recorded for ${report.taxYear}.`}
          />
        </section>
      )}

      {/* Quadro 8 — Foreign Dividends (E11) & Cash Interest (E21) */}
      <section className="rounded-xl border border-border bg-surface overflow-hidden">
        <div className="p-5 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold tracking-[-0.015em]">
              Anexo J — Quadro 8: Rendimentos de Capitais — Dividends (E11) &amp; Cash Interest
              (E21) ({report.taxYear})
            </h3>
            <p className="text-xs text-foreground-muted mt-0.5">
              Grouped by source country code · Click any row to inspect individual payouts
            </p>
          </div>
          <a
            href={`/api/taxes/export?${exportQs}&section=quadro8`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-medium hover:bg-surface-muted"
          >
            <Download className="w-3.5 h-3.5" />
            Quadro 8 CSV
          </a>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-surface-muted/50 text-[11px] uppercase tracking-[0.05em] text-foreground-muted">
                <th className="py-3 px-4 font-medium">Country Code (PT)</th>
                <th className="py-3 px-3 font-medium">Code</th>
                <th className="py-3 px-3 font-medium text-right">Payouts</th>
                <th className="py-3 px-3 font-medium text-right">Gross (EUR)</th>
                <th className="py-3 px-3 font-medium text-right">Foreign WHT</th>
                <th className="py-3 px-3 font-medium text-right">Net Received</th>
                <th className="py-3 px-4 font-medium text-right">Eff. WHT %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {report.quadro8ByCountry.length === 0 && interestRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-foreground-muted">
                    No foreign dividends or cash interest recorded for {report.taxYear}.
                  </td>
                </tr>
              ) : (
                <>
                  {report.quadro8ByCountry.map((q8) => {
                    const rowKey = `E11-${q8.countryCodePt}`;
                    const open = Boolean(expandedCountries[rowKey]);
                    return (
                      <React.Fragment key={rowKey}>
                        <tr
                          onClick={() => toggleCountryExpand(rowKey)}
                          className="hover:bg-surface-muted/50 cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-4 font-medium">
                            <span className="inline-flex items-center gap-2">
                              {open ? (
                                <ChevronDown className="w-3.5 h-3.5 text-foreground-muted" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-foreground-muted" />
                              )}
                              <span className="font-mono font-semibold">{q8.countryCodePt}</span>
                              <span>{q8.countryNamePt}</span>
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <span className="px-1.5 py-0.5 rounded bg-surface-muted font-mono font-semibold text-foreground">
                              {q8.codigoRendimento}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right">{q8.paymentCount}</td>
                          <td className="py-3 px-3 text-right font-semibold whitespace-nowrap">
                            {formatEur(q8.grossEur)}
                          </td>
                          <td className="py-3 px-3 text-right text-foreground-muted font-medium whitespace-nowrap">
                            {formatEur(q8.withholdingTaxEur)}
                          </td>
                          <td className="py-3 px-3 text-right text-positive font-semibold whitespace-nowrap">
                            {formatEur(q8.netEur)}
                          </td>
                          <td className="py-3 px-4 text-right text-foreground-muted whitespace-nowrap">
                            <div>{q8.effectiveWhtPct.toFixed(1)}%</div>
                            {q8.treatyDividendMaxPct !== null &&
                              q8.treatyDividendMaxPct !== undefined &&
                              q8.effectiveWhtPct > q8.treatyDividendMaxPct + 0.05 && (
                                <div className="text-[10px] text-signal font-semibold">
                                  CDT cap {q8.treatyDividendMaxPct}%
                                </div>
                              )}
                          </td>
                        </tr>
                        {open &&
                          q8.items.map((item) => (
                            <tr key={item.id} className="bg-surface-muted/35 text-[11px]">
                              <td className="py-2 pl-10 pr-4 text-foreground-muted" colSpan={2}>
                                <span className="font-mono mr-2">{item.paidAt.slice(0, 10)}</span>
                                <span className="font-mono text-foreground mr-2">{item.isin}</span>
                                {item.name}
                              </td>
                              <td className="py-2 px-3 text-right text-foreground-muted">
                                {formatNum(item.quantity, 2)} sh
                              </td>
                              <td className="py-2 px-3 text-right whitespace-nowrap">
                                {formatEur(item.grossEur)}
                              </td>
                              <td className="py-2 px-3 text-right whitespace-nowrap">
                                {formatEur(item.withholdingTaxEur)}
                              </td>
                              <td className="py-2 px-3 text-right whitespace-nowrap">
                                {formatEur(item.netEur)}
                              </td>
                              <td className="py-2 px-4 text-right text-foreground-muted">
                                {item.currency}
                              </td>
                            </tr>
                          ))}
                      </React.Fragment>
                    );
                  })}

                  {/* Quadro 8 — Cash Interest (E21) rows */}
                  {interestRows.map((q8i) => {
                    const rowKey = `E21-${q8i.countryCodePt}`;
                    const open = Boolean(expandedCountries[rowKey]);
                    return (
                      <React.Fragment key={rowKey}>
                        <tr
                          onClick={() => toggleCountryExpand(rowKey)}
                          className="hover:bg-surface-muted/50 cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-4 font-medium">
                            <span className="inline-flex items-center gap-2">
                              {open ? (
                                <ChevronDown className="w-3.5 h-3.5 text-foreground-muted" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-foreground-muted" />
                              )}
                              <span className="font-mono font-semibold">{q8i.countryCodePt}</span>
                              <span>{q8i.countryNamePt}</span>
                              <span className="text-[11px] text-foreground-muted">
                                (Uninvested Cash Interest)
                              </span>
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <span className="px-1.5 py-0.5 rounded bg-accent text-accent-foreground font-mono font-semibold">
                              {q8i.codigoRendimento}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right">{q8i.paymentCount}</td>
                          <td className="py-3 px-3 text-right font-semibold whitespace-nowrap">
                            {formatEur(q8i.grossEur)}
                          </td>
                          <td className="py-3 px-3 text-right text-foreground-muted font-medium whitespace-nowrap">
                            {formatEur(q8i.withholdingTaxEur)}
                          </td>
                          <td className="py-3 px-3 text-right text-positive font-semibold whitespace-nowrap">
                            {formatEur(q8i.netEur)}
                          </td>
                          <td className="py-3 px-4 text-right text-foreground-muted">
                            {q8i.effectiveWhtPct.toFixed(1)}%
                          </td>
                        </tr>
                        {open &&
                          q8i.items.map((item) => (
                            <tr key={item.id} className="bg-surface-muted/35 text-[11px]">
                              <td className="py-2 pl-10 pr-4 text-foreground-muted" colSpan={3}>
                                <span className="font-mono mr-2">{item.paidAt.slice(0, 10)}</span>
                                {item.description || "Interest on uninvested cash"}
                              </td>
                              <td className="py-2 px-3 text-right whitespace-nowrap">
                                {formatEur(item.grossEur)}
                              </td>
                              <td className="py-2 px-3 text-right whitespace-nowrap">
                                {formatEur(item.withholdingTaxEur)}
                              </td>
                              <td className="py-2 px-3 text-right whitespace-nowrap">
                                {formatEur(item.netEur)}
                              </td>
                              <td className="py-2 px-4 text-right text-foreground-muted">
                                {item.currency}
                              </td>
                            </tr>
                          ))}
                      </React.Fragment>
                    );
                  })}
                </>
              )}
            </tbody>
          </table>
        </div>

        {domesticPtDivs.length > 0 && (
          <div className="px-5 py-3 border-t border-border bg-surface-muted/30 text-xs text-foreground-muted">
            <strong className="text-foreground">Domestic Portuguese Dividends (ISIN PT):</strong>{" "}
            {domesticPtDivs.length} payout(s) totaling{" "}
            <strong className="text-foreground">
              {formatEur(summary.totalDomesticDividendsPtGrossEur ?? 0)}
            </strong>{" "}
            excluded from foreign Anexo J (subject to Portuguese 28% withholding / Anexo E if
            electing englobamento).
          </div>
        )}
      </section>

      {/* Per-Lot FIFO Tax-Loss Harvesting Helper */}
      <section className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-border">
          <div>
            <h3 className="text-sm font-bold tracking-[-0.015em]">
              Per-Lot FIFO Tax-Loss Harvesting (Before Dec 31)
            </h3>
            <p className="text-xs text-foreground-muted mt-0.5">
              Open FIFO lots trading below EUR cost basis — offsets account for Art. 43.º n.º 5
              loss reduction on lots held &gt;2y and flag clock resets (&gt;1.5y)
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-xs tabular-nums">
            <div className="px-3 py-1.5 rounded-lg border border-border bg-background whitespace-nowrap">
              Harvestable:{" "}
              <strong className="text-negative">
                -{formatEur(taxLossHarvesting.totalHarvestableLossEur)}
              </strong>
            </div>
            <div className="px-3 py-1.5 rounded-lg border border-border bg-background whitespace-nowrap">
              Est. 28% Offset:{" "}
              <strong className="text-positive">
                {formatEur(taxLossHarvesting.estimatedMaxTaxSavings28Eur)}
              </strong>
            </div>
          </div>
        </div>

        {taxLossHarvesting.candidates.length === 0 ? (
          <div className="text-xs text-foreground-muted py-4">
            None of your open FIFO lots currently have unrealized EUR losses.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-[0.05em] text-foreground-muted">
                  <th className="py-2.5 px-3 font-medium">Asset</th>
                  <th className="py-2.5 px-3 font-medium">ISIN</th>
                  <th className="py-2.5 px-3 font-medium">Lot Acq.</th>
                  <th className="py-2.5 px-3 font-medium">Age / Tier</th>
                  <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                  <th className="py-2.5 px-3 font-medium text-right">Lot Cost</th>
                  <th className="py-2.5 px-3 font-medium text-right">Live Mark</th>
                  <th className="py-2.5 px-3 font-medium text-right">Unrealized Loss</th>
                  <th className="py-2.5 px-3 font-medium text-right">Est. 28% Offset</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {taxLossHarvesting.candidates.map((c, idx) => (
                  <tr
                    key={c.lotId ? `${c.isin}-${c.lotId}` : `${c.isin}-${idx}`}
                    className="hover:bg-surface-muted/40 transition-colors"
                  >
                    <td className="py-3 px-3">
                      <span className="font-mono font-semibold mr-2">{c.yahooSymbol}</span>
                      <span className="text-foreground-muted">{c.name}</span>
                    </td>
                    <td className="py-3 px-3 font-mono text-foreground-muted">{c.isin}</td>
                    <td className="py-3 px-3 font-mono whitespace-nowrap">
                      {c.lotAcquisitionDate ?? "—"}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>
                          {c.holdingYears !== undefined ? `${c.holdingYears.toFixed(1)}y` : "—"}
                        </span>
                        {c.currentExclusionTierPct !== undefined && c.currentExclusionTierPct > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-surface-muted font-mono text-[10px] font-semibold">
                            {c.currentExclusionTierPct}% tier
                          </span>
                        )}
                        {c.resetsLongTermClock && (
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-signal/12 text-signal text-[10px] font-semibold"
                            title="Selling this lot resets its holding period clock toward 10%/20%/30% long-term IRS exclusions"
                          >
                            <Clock className="w-2.5 h-2.5" />
                            Clock Reset
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      {formatNum(c.quantity, 2)}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      {formatEur(c.avgCostEur)}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      {formatEur(c.currentPriceEur)}
                    </td>
                    <td className="py-3 px-3 text-right text-negative font-semibold whitespace-nowrap">
                      {formatEur(c.unrealizedLossEur)} ({formatPct(c.unrealizedLossPct)})
                    </td>
                    <td className="py-3 px-3 text-right text-positive font-semibold whitespace-nowrap">
                      {formatEur(c.estimatedTaxOffset28Eur)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Tax-Aware What-If Sell Simulator */}
      <WhatIfSellSimulator applyInflationCoeff={applyInflation} />

      {/* Modelo 3 / Anexo J Filing Walkthrough Assistant */}
      {englobamentoSim && (
        <PortugalFilingAssistant
          report={report}
          simulation={englobamentoSim}
          applyInflation={applyInflation}
          etfCode={etfCode}
          otherAnnualIncomeEur={Math.max(
            0,
            Number(otherAnnualIncomeEur.replace(/[^\d.]/g, "")) || 0
          )}
          englobarCatG={simEnglobarCatG}
          englobarCatE={simEnglobarCatE}
        />
      )}

      {/* Tax Disclaimer */}
      <div className="rounded-xl border border-border bg-surface-muted/40 px-4 py-3 flex items-start gap-2.5 text-xs text-foreground-muted">
        <Info className="w-4 h-4 text-foreground shrink-0 mt-0.5" />
        <p>
          <strong className="text-foreground">Portugal IRS Tax Disclaimer:</strong> Calculations
          follow strict FIFO matching in EUR, Art. 43.º n.º 5 CIRS symmetrical holding-period
          exclusions (10% / 20% / 30% on gains &amp; losses), Art. 50.º monetary devaluation
          estimates for eligible corporate shares (&gt;24m, excluding ETFs/OICs), Art. 68.º /
          68.º-A progressive + solidarity rates, Art. 72.º n.º 14 &amp; n.º 17 rules, and Art.
          81.º CDT credit caps for informational and preparation purposes only. Always enter{" "}
          <strong className="text-foreground">original unadjusted acquisition values</strong> on{" "}
          <strong className="text-foreground">Portal das Finanças</strong> and verify your final
          return with a <em>Contabilista Certificado</em> before filing Modelo 3 / Anexo J / Anexo G.
        </p>
      </div>
    </div>
  );
}
