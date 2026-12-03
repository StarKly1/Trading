"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CheckSquare,
  Square,
  Copy,
  Check,
  Sparkles,
  Zap,
  Brain,
  Send,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  FileCheck2,
} from "lucide-react";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { buildPortugalFilingBlueprint } from "@/lib/pt-filing-guide";
import type { PortugalIrsSimulation } from "@/lib/pt-irs-simulator";
import type { PortugalTaxReport } from "@/lib/types";

interface PortugalFilingAssistantProps {
  report: PortugalTaxReport;
  simulation: PortugalIrsSimulation;
  applyInflation: boolean;
  etfCode: "G01" | "G20";
  otherAnnualIncomeEur: number;
  englobarCatG: boolean;
  englobarCatE: boolean;
}

interface AssistantTurn {
  role: "user" | "assistant";
  content: string;
}

const QUICK_QUESTIONS = [
  "Should I tick Englobamento on Cat. G, Cat. E, or neither?",
  "Why must I enter unadjusted Valor de Aquisição on Portal das Finanças?",
  "Explain G20 vs G01 for my UCITS ETFs and País da Contraparte 196.",
  "Do I need to fill Quadro 11 for my Trading 212 account?",
];

export function PortugalFilingAssistant({
  report,
  simulation,
  applyInflation,
  etfCode,
  otherAnnualIncomeEur,
  englobarCatG,
  englobarCatE,
}: PortugalFilingAssistantProps) {
  const blueprint = useMemo(
    () => buildPortugalFilingBlueprint(report, simulation),
    [report, simulation]
  );

  const storageKey = `pt-filing-checked-${report.taxYear}`;
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({
    rosto: true,
    "anexo-j-q8": report.quadro8ByCountry.length > 0,
    "anexo-j-q92a": report.quadro92A.length > 0,
  });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [modelTier, setModelTier] = useState<"fast" | "deep">("fast");
  const [walkthroughLoading, setWalkthroughLoading] = useState(false);
  const [walkthroughText, setWalkthroughText] = useState<string | null>(null);
  const [walkthroughMeta, setWalkthroughMeta] = useState<{
    modelLabel: string;
    configured: boolean;
    cached: boolean;
  } | null>(null);

  const [chatHistory, setChatHistory] = useState<AssistantTurn[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

  // Load persisted checklist ticks per tax year
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (raw) {
          setCheckedSteps(JSON.parse(raw) as Record<string, boolean>);
        } else {
          setCheckedSteps({});
        }
      } catch {
        setCheckedSteps({});
      }
      setWalkthroughText(null);
      setWalkthroughMeta(null);
      setChatHistory([]);
    });
    return () => window.cancelAnimationFrame(id);
  }, [storageKey]);

  const toggleChecked = (stepId: string) => {
    setCheckedSteps((prev) => {
      const next = { ...prev, [stepId]: !prev[stepId] };
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const toggleExpanded = (stepId: string) => {
    setExpandedSteps((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  const completedCount = blueprint.steps.filter((s) => checkedSteps[s.id]).length;

  const handleGenerateWalkthrough = async (force = false) => {
    setWalkthroughLoading(true);
    try {
      const res = await fetch("/api/taxes/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          year: report.taxYear,
          applyInflation,
          etfCode,
          otherAnnualIncomeEur,
          englobarCatG,
          englobarCatE,
          modelTier,
          force,
        }),
      });
      const json = (await res.json()) as {
        reply?: string;
        modelLabel?: string;
        configured?: boolean;
        cached?: boolean;
        error?: string;
      };
      setWalkthroughText(json.reply || json.error || "Unable to generate filing walkthrough.");
      setWalkthroughMeta({
        modelLabel: json.modelLabel || "Gemini 4",
        configured: Boolean(json.configured),
        cached: Boolean(json.cached),
      });
    } finally {
      setWalkthroughLoading(false);
    }
  };

  const handleAskQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || chatLoading) return;
    const nextHistory: AssistantTurn[] = [...chatHistory, { role: "user", content: trimmed }];
    setChatHistory(nextHistory);
    setChatInput("");
    setChatLoading(true);

    try {
      const res = await fetch("/api/taxes/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          year: report.taxYear,
          applyInflation,
          etfCode,
          otherAnnualIncomeEur,
          englobarCatG,
          englobarCatE,
          modelTier,
          messages: nextHistory,
        }),
      });
      const json = (await res.json()) as { reply?: string; error?: string };
      setChatHistory([
        ...nextHistory,
        {
          role: "assistant",
          content: json.reply || json.error || "No response from filing assistant.",
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <section className="rounded-xl border border-border bg-surface p-5 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-border">
        <div>
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-foreground" />
            <h3 className="text-base font-bold tracking-tight">
              Modelo 3 / Anexo J Filing Walkthrough Assistant ({report.taxYear})
            </h3>
          </div>
          <p className="text-xs text-foreground-muted mt-1 max-w-2xl">
            Deterministic Portal das Finanças field-by-field checklist grounded in your verified{" "}
            {report.taxYear} FIFO numbers, paired with a Gemini filing walkthrough &amp; Q&amp;A.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-lg bg-surface-muted font-mono tabular-nums">
            {completedCount}/{blueprint.steps.length} steps checked
          </span>
          <span className="px-2.5 py-1 rounded-lg border border-border font-mono">
            {blueprint.filingWindowLabel}
          </span>
        </div>
      </div>

      {/* Deterministic Filing Blueprint Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="rounded-lg border border-border bg-background/70 p-3.5">
          <div className="text-[10px] uppercase tracking-[0.05em] text-foreground-muted">
            Required Annexes
          </div>
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {blueprint.requiredAnnexes.map((a) => (
              <span
                key={a}
                className="px-2 py-0.5 rounded bg-accent text-accent-foreground font-mono font-semibold text-[11px]"
              >
                {a}
              </span>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background/70 p-3.5">
          <div className="text-[10px] uppercase tracking-[0.05em] text-foreground-muted">
            Cat. G · Quadro 9.2 (Capital Gains)
          </div>
          <div className="font-bold text-foreground mt-1.5">{blueprint.recommendedCatGAction}</div>
        </div>

        <div className="rounded-lg border border-border bg-background/70 p-3.5">
          <div className="text-[10px] uppercase tracking-[0.05em] text-foreground-muted">
            Cat. E · Quadro 8 (Dividends / Interest)
          </div>
          <div className="font-bold text-foreground mt-1.5">{blueprint.recommendedCatEAction}</div>
        </div>
      </div>

      {/* Step-by-Step Interactive Portal das Finanças Checklist */}
      <div className="space-y-2.5">
        {blueprint.steps.map((step) => {
          const isChecked = Boolean(checkedSteps[step.id]);
          const isExpanded = Boolean(expandedSteps[step.id]);

          return (
            <div
              key={step.id}
              className={`rounded-xl border transition-colors ${
                isChecked
                  ? "border-positive/35 bg-positive/[0.03]"
                  : "border-border bg-background/50"
              }`}
            >
              <div className="p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleChecked(step.id)}
                    className="text-foreground hover:opacity-80 shrink-0 cursor-pointer"
                    aria-label={`Mark step ${step.stepNumber} complete`}
                  >
                    {isChecked ? (
                      <CheckSquare className="w-4 h-4 text-positive" />
                    ) : (
                      <Square className="w-4 h-4 text-foreground-muted" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleExpanded(step.id)}
                    className="flex flex-wrap items-center gap-2 text-left min-w-0 cursor-pointer"
                  >
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-muted text-foreground-muted">
                      0{step.stepNumber} · {step.anexo}
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        isChecked ? "line-through text-foreground-muted" : "text-foreground"
                      }`}
                    >
                      {step.title}
                    </span>
                    {!step.required && (
                      <span className="text-[10px] text-foreground-muted">(verify / optional)</span>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => toggleExpanded(step.id)}
                  className="p-1 rounded hover:bg-surface-muted text-foreground-muted shrink-0 cursor-pointer"
                  aria-label="Toggle step details"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </button>
              </div>

              {isExpanded && (
                <div className="px-4 pb-4 pt-1 border-t border-border/60 space-y-3 text-xs">
                  <p className="text-foreground-muted leading-relaxed">{step.summary}</p>

                  {step.fields.length > 0 && (
                    <div className="space-y-1.5">
                      {step.fields.map((f, idx) => {
                        const fieldKey = `${step.id}-${idx}`;
                        return (
                          <div
                            key={fieldKey}
                            className="rounded-lg border border-border bg-surface px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] font-medium text-foreground-muted">
                                {f.label}
                              </div>
                              <div className="font-mono text-xs text-foreground break-all mt-0.5">
                                {f.value}
                              </div>
                              {f.hint && (
                                <div className="text-[10px] text-foreground-muted mt-0.5">
                                  {f.hint}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(fieldKey, f.value)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border hover:bg-surface-muted text-[11px] shrink-0 cursor-pointer"
                            >
                              {copiedKey === fieldKey ? (
                                <>
                                  <Check className="w-3 h-3 text-positive" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  Copy
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {step.notes.length > 0 && (
                    <ul className="list-disc pl-5 space-y-1 text-[11px] text-foreground-muted">
                      {step.notes.map((n, idx) => (
                        <li key={idx}>{n}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Gemini Filing Walkthrough & Interactive Q&A */}
      <div className="rounded-xl border border-border bg-background/60 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-foreground" />
              <h4 className="text-sm font-bold tracking-tight">
                Gemini Portal das Finanças Walkthrough &amp; Q&amp;A
              </h4>
            </div>
            <p className="text-[11px] text-foreground-muted mt-0.5">
              Grounded strictly in your verified {report.taxYear} figures above — never recalculates
              or alters EUR amounts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-0.5 rounded-lg bg-surface border border-border text-xs">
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

            {walkthroughText && (
              <button
                type="button"
                onClick={() => handleGenerateWalkthrough(true)}
                disabled={walkthroughLoading}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-muted text-xs cursor-pointer"
                title="Refresh walkthrough"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            )}

            <button
              type="button"
              onClick={() => handleGenerateWalkthrough(false)}
              disabled={walkthroughLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {walkthroughLoading ? "Preparing Guide..." : "Generate Walkthrough"}
            </button>
          </div>
        </div>

        {walkthroughText && (
          <div className="rounded-xl border border-border bg-surface p-4">
            {walkthroughMeta && (
              <div className="flex flex-wrap items-center gap-2 mb-2.5 text-[11px] text-foreground-muted">
                <span className="font-mono font-semibold text-foreground">
                  {walkthroughMeta.modelLabel}
                </span>
                {walkthroughMeta.cached && (
                  <span className="px-2 py-0.5 rounded bg-surface-muted">Cached (0 tokens)</span>
                )}
              </div>
            )}
            <MarkdownRenderer content={walkthroughText} />
          </div>
        )}

        {/* Quick Questions */}
        <div className="flex flex-wrap gap-1.5">
          {QUICK_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={chatLoading}
              onClick={() => void handleAskQuestion(q)}
              className="px-2.5 py-1 rounded-lg border border-border bg-surface hover:bg-surface-muted text-[11px] text-foreground-muted hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Follow-up Q&A Messages */}
        {chatHistory.length > 0 && (
          <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
            {chatHistory.map((turn, idx) => (
              <div
                key={idx}
                className={`rounded-xl p-3.5 text-xs ${
                  turn.role === "user"
                    ? "bg-accent text-accent-foreground ml-8"
                    : "border border-border bg-surface mr-4"
                }`}
              >
                {turn.role === "user" ? (
                  <div className="font-medium">{turn.content}</div>
                ) : (
                  <MarkdownRenderer content={turn.content} />
                )}
              </div>
            ))}
            {chatLoading && (
              <div className="rounded-xl border border-border bg-surface p-3.5 text-xs text-foreground-muted animate-pulse mr-4">
                Checking your {report.taxYear} Modelo 3 figures...
              </div>
            )}
          </div>
        )}

        {/* Chat Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAskQuestion(chatInput);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            placeholder={`Ask anything about filing your ${report.taxYear} Modelo 3 / Anexo J...`}
            className="flex-1 px-3.5 py-2 rounded-lg border border-border bg-surface text-xs focus:outline-none focus:ring-2 focus:ring-foreground/20"
          />
          <button
            type="submit"
            disabled={chatLoading || !chatInput.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Ask
          </button>
        </form>
      </div>
    </section>
  );
}
