"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  FileText,
  Upload,
  Sparkles,
  Zap,
  Brain,
  Check,
  Trash2,
  AlertTriangle,
  ShieldAlert,
  ArrowUpRight,
} from "lucide-react";
import { MarkdownRenderer } from "./MarkdownRenderer";
import type { FundDocumentRecord } from "@/lib/types";

interface FundDocumentVaultProps {
  activeSymbol?: string;
  activeIsin?: string | null;
}

function SriScale({ score }: { score: number | null }) {
  if (!score) return <span className="text-foreground-muted">—</span>;
  return (
    <div className="inline-flex items-center gap-1" title={`PRIIPs Summary Risk Indicator: ${score} / 7`}>
      {[1, 2, 3, 4, 5, 6, 7].map((n) => (
        <span
          key={n}
          className={`w-4 h-4 rounded text-[10px] font-mono flex items-center justify-center ${
            n === score
              ? score >= 6
                ? "bg-signal text-white font-bold"
                : "bg-accent text-accent-foreground font-bold"
              : "bg-surface-muted text-foreground-muted"
          }`}
        >
          {n}
        </span>
      ))}
    </div>
  );
}

function WeightBars({
  title,
  items,
}: {
  title: string;
  items: Array<{ name: string; weightPct: number }>;
}) {
  if (items.length === 0) return null;
  const maxW = Math.max(...items.map((i) => i.weightPct), 1);
  return (
    <div className="space-y-2">
      <div className="text-[11px] uppercase tracking-[0.05em] text-foreground-muted font-medium">
        {title}
      </div>
      <div className="space-y-1.5">
        {items.slice(0, 6).map((item, idx) => (
          <div key={`${item.name}-${idx}`} className="space-y-0.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-foreground">{item.name}</span>
              <span className="font-mono font-semibold tabular-nums shrink-0">
                {item.weightPct.toFixed(1)}%
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-surface-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-foreground/80"
                style={{ width: `${Math.min(100, (item.weightPct / maxW) * 100)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function FundDocumentVault({ activeSymbol, activeIsin }: FundDocumentVaultProps) {
  const [documents, setDocuments] = useState<FundDocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [modelTier, setModelTier] = useState<"fast" | "deep">("fast");
  const [customSymbolOverride, setCustomSymbolOverride] = useState<string | null>(null);
  const symbolOverride = customSymbolOverride ?? activeSymbol ?? "";
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [showAllDocs, setShowAllDocs] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/documents");
      const json = (await res.json()) as { documents?: FundDocumentRecord[] };
      const docs = json.documents ?? [];
      setDocuments(docs);
      setSelectedDocId((prev) => {
        if (prev && docs.some((d) => d.id === prev)) return prev;
        const matched = docs.find(
          (d) =>
            (activeSymbol && d.matchedSymbol?.toUpperCase() === activeSymbol.toUpperCase()) ||
            (activeIsin && d.isin?.toUpperCase() === activeIsin.toUpperCase())
        );
        return matched?.id ?? docs[0]?.id ?? null;
      });
    } finally {
      setLoading(false);
    }
  }, [activeSymbol, activeIsin]);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void loadDocuments();
    });
    return () => window.cancelAnimationFrame(id);
  }, [loadDocuments]);

  const handleUploadFile = async (file: File) => {
    setExtracting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (symbolOverride.trim()) fd.append("symbol", symbolOverride.trim().toUpperCase());
      fd.append("modelTier", modelTier);

      const res = await fetch("/api/documents/extract", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        document?: FundDocumentRecord;
        cached?: boolean;
        error?: string;
      };
      if (!res.ok || !json.document) {
        setErrorMessage(json.error || "PDF extraction failed.");
        return;
      }

      setStatusMessage(
        json.cached
          ? `Loaded "${json.document.fundName}" from local SQLite vault (0 Gemini tokens spent).`
          : `Extracted structured metadata for "${json.document.fundName}" and saved to local SQLite vault.`
      );
      await loadDocuments();
      setSelectedDocId(json.document.id);
    } catch (err) {
      setErrorMessage((err as Error).message || "Network error during PDF upload.");
    } finally {
      setExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleApplyToHolding = async (doc: FundDocumentRecord) => {
    setApplyingId(doc.id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(doc.id)}/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetSymbol: doc.matchedSymbol || symbolOverride.trim().toUpperCase() || undefined,
        }),
      });
      const json = (await res.json()) as {
        updatedPositions?: number;
        updatedInstruments?: number;
        error?: string;
      };
      if (!res.ok) {
        setErrorMessage(json.error || "Could not apply metadata.");
        return;
      }
      setStatusMessage(
        `Applied KID/Factsheet metadata (TER, distribution, sector, region) to ${json.updatedPositions ?? 0} position(s) and ${json.updatedInstruments ?? 0} instrument(s). Quantities & cost basis untouched.`
      );
      await loadDocuments();
    } finally {
      setApplyingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setDocuments((prev) => prev.filter((d) => d.id !== id));
      if (selectedDocId === id) {
        setSelectedDocId(null);
      }
    }
  };

  const filteredDocs = showAllDocs
    ? documents
    : documents.filter(
        (d) =>
          (activeSymbol && d.matchedSymbol?.toUpperCase() === activeSymbol.toUpperCase()) ||
          (activeIsin && d.isin?.toUpperCase() === activeIsin.toUpperCase())
      );

  const selectedDoc =
    filteredDocs.find((d) => d.id === selectedDocId) ?? filteredDocs[0] ?? null;

  return (
    <section className="rounded-xl border border-border bg-surface p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-foreground" />
            <h3 className="text-base font-bold tracking-tight">
              UCITS PRIIPs KID &amp; Factsheet PDF Extractor
            </h3>
          </div>
          <p className="text-xs text-foreground-muted mt-1 max-w-2xl">
            Drop any ETF PRIIPs KID or monthly factsheet PDF (especially useful for niche UCITS funds
            like <span className="font-mono text-foreground">DBMFE.PA</span> or{" "}
            <span className="font-mono text-foreground">CATB.MI</span> where Yahoo metadata is
            sparse). Gemini extracts TER, ISIN, domicile, SRI risk, top holdings, and saves it
            locally in SQLite.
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
        </div>
      </div>

      {/* Upload Dropzone */}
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
          if (f) void handleUploadFile(f);
        }}
        className={`rounded-xl border-2 border-dashed p-5 transition-colors ${
          dragActive
            ? "border-foreground bg-surface-muted/70"
            : "border-border bg-background/60 hover:bg-surface-muted/30"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg border border-border bg-surface flex items-center justify-center shrink-0">
              <Upload className="w-4 h-4 text-foreground" />
            </div>
            <div>
              <div className="text-xs font-semibold text-foreground">
                {extracting
                  ? "Reading PDF natively with Gemini..."
                  : "Drop a PRIIPs KID or Factsheet PDF here (max 12 MB)"}
              </div>
              <div className="text-[11px] text-foreground-muted mt-0.5">
                Deduplicated by SHA-256 hash — re-uploading the same PDF spends 0 tokens.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={symbolOverride}
              onChange={(e) => setCustomSymbolOverride(e.target.value)}
              placeholder="Link ticker (auto via ISIN)"
              className="w-40 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-mono focus:outline-none focus:ring-2 focus:ring-foreground/20"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadFile(f);
              }}
            />
            <button
              type="button"
              disabled={extracting}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {extracting ? "Extracting..." : "Select PDF"}
            </button>
          </div>
        </div>
      </div>

      {statusMessage && (
        <div className="rounded-lg border border-positive/30 bg-positive/5 px-3.5 py-2.5 text-xs text-positive flex items-center gap-2">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-lg border border-signal/35 bg-signal/5 px-3.5 py-2.5 text-xs text-signal flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Vault List + Selected Dossier */}
      {loading ? (
        <div className="h-28 rounded-xl border border-border bg-surface-muted/30 animate-pulse" />
      ) : documents.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface-muted/20 p-5 text-center text-xs text-foreground-muted">
          No KID or factsheet PDFs extracted yet. Upload your first ETF PDF above to build a local
          fund intelligence vault.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {filteredDocs.map((doc) => {
                const active = selectedDoc?.id === doc.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => setSelectedDocId(doc.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer flex items-center gap-1.5 ${
                      active
                        ? "bg-accent text-accent-foreground font-semibold"
                        : "bg-surface-muted text-foreground-muted hover:text-foreground"
                    }`}
                  >
                    <span className="font-mono text-[10px] opacity-75">{doc.docType}</span>
                    <span>{doc.matchedSymbol || doc.isin || doc.fundName.slice(0, 22)}</span>
                    {doc.terPct !== null && (
                      <span className="font-mono text-[10px] opacity-80">
                        {doc.terPct.toFixed(2)}%
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {activeSymbol && (
              <button
                type="button"
                onClick={() => setShowAllDocs((v) => !v)}
                className="text-[11px] text-foreground-muted hover:text-foreground underline cursor-pointer"
              >
                {showAllDocs
                  ? `Filter to ${activeSymbol} only`
                  : `Show all saved PDFs (${documents.length})`}
              </button>
            )}
          </div>

          {selectedDoc && (
            <div className="rounded-xl border border-border bg-background/70 p-5 space-y-5">
              {/* Top Dossier Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-border">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-accent text-accent-foreground font-mono font-semibold">
                      {selectedDoc.docType}
                    </span>
                    {selectedDoc.matchedSymbol && (
                      <span className="px-2 py-0.5 rounded bg-surface border border-border font-mono font-semibold">
                        {selectedDoc.matchedSymbol}
                      </span>
                    )}
                    {selectedDoc.isin && (
                      <span className="font-mono text-foreground-muted">{selectedDoc.isin}</span>
                    )}
                    {selectedDoc.domicile && (
                      <span className="text-foreground-muted">· {selectedDoc.domicile}</span>
                    )}
                    {selectedDoc.distributionPolicy && (
                      <span className="px-1.5 py-0.5 rounded bg-surface-muted font-medium">
                        {selectedDoc.distributionPolicy}
                      </span>
                    )}
                  </div>
                  <h4 className="text-base font-bold tracking-tight">{selectedDoc.fundName}</h4>
                  <div className="text-xs text-foreground-muted">
                    {[selectedDoc.issuer, selectedDoc.assetClass, selectedDoc.replicationMethod]
                      .filter(Boolean)
                      .join(" · ") || selectedDoc.fileName}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(selectedDoc.matchedSymbol || selectedDoc.isin || symbolOverride.trim()) && (
                    <button
                      type="button"
                      disabled={applyingId === selectedDoc.id}
                      onClick={() => handleApplyToHolding(selectedDoc)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      {applyingId === selectedDoc.id
                        ? "Applying..."
                        : selectedDoc.appliedAt
                          ? "Re-Apply to Holding"
                          : "Apply TER & Metadata"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDelete(selectedDoc.id)}
                    className="p-1.5 rounded-lg border border-border hover:bg-surface-muted text-foreground-muted hover:text-signal cursor-pointer"
                    title="Delete extracted document"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Key Quantitative Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="text-[10px] uppercase tracking-[0.05em] text-foreground-muted">
                    Ongoing Charge (TER)
                  </div>
                  <div className="text-lg font-bold tabular-nums mt-1">
                    {selectedDoc.terPct !== null ? `${selectedDoc.terPct.toFixed(2)}%` : "—"}
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="text-[10px] uppercase tracking-[0.05em] text-foreground-muted">
                    PRIIPs Risk (SRI)
                  </div>
                  <div className="mt-2">
                    <SriScale score={selectedDoc.sriRiskScore} />
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="text-[10px] uppercase tracking-[0.05em] text-foreground-muted">
                    Rec. Holding Period
                  </div>
                  <div className="text-lg font-bold tabular-nums mt-1">
                    {selectedDoc.recommendedHoldingYears !== null
                      ? `${selectedDoc.recommendedHoldingYears} yrs`
                      : "—"}
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="text-[10px] uppercase tracking-[0.05em] text-foreground-muted">
                    Base Currency
                  </div>
                  <div className="text-lg font-bold font-mono mt-1">
                    {selectedDoc.currency || "—"}
                  </div>
                </div>
              </div>

              {selectedDoc.benchmark && (
                <div className="text-xs text-foreground-muted">
                  <strong className="text-foreground">Benchmark / Strategy:</strong>{" "}
                  {selectedDoc.benchmark}
                </div>
              )}

              {/* Breakdown Bars */}
              {(selectedDoc.topHoldings.length > 0 ||
                selectedDoc.sectorWeights.length > 0 ||
                selectedDoc.regionWeights.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2">
                  <WeightBars title="Top Holdings" items={selectedDoc.topHoldings} />
                  <WeightBars title="Sector / Asset Mix" items={selectedDoc.sectorWeights} />
                  <WeightBars title="Regional Exposure" items={selectedDoc.regionWeights} />
                </div>
              )}

              {/* Key Risks */}
              {selectedDoc.keyRisks.length > 0 && (
                <div className="rounded-lg border border-border bg-surface p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <ShieldAlert className="w-3.5 h-3.5 text-signal" />
                    Documented Key Risks
                  </div>
                  <ul className="list-disc pl-5 space-y-1 text-xs text-foreground-muted">
                    {selectedDoc.keyRisks.map((risk, idx) => (
                      <li key={idx}>{risk}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Gemini Investor Summary */}
              {selectedDoc.summaryMd && (
                <div className="rounded-lg border border-border bg-surface p-4">
                  <div className="text-[11px] uppercase tracking-[0.05em] text-foreground-muted mb-2 font-medium">
                    Portugal EUR Investor Briefing ({selectedDoc.modelUsed})
                  </div>
                  <MarkdownRenderer content={selectedDoc.summaryMd} />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
