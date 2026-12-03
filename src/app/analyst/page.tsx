"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Sparkles,
  Send,
  Zap,
  Brain,
  AlertTriangle,
  ShieldAlert,
  Layers,
  Globe2,
  Scale,
  RotateCcw,
  Activity,
  MessageSquare,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { PortfolioRiskXRay } from "@/components/PortfolioRiskXRay";
import { formatEur } from "@/lib/format";
import type { PortfolioSnapshot } from "@/lib/types";

interface MessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  modelLabel?: string;
  configured?: boolean;
}

const AUDIT_PROMPTS = [
  {
    id: "concentration",
    title: "Concentration & Sector Risk",
    subtitle: "Check mega-cap tech tilt & top-holding weight",
    icon: ShieldAlert,
    prompt:
      "Perform a thorough Concentration & Sector Risk audit on my current portfolio. Identify my top-3 holding weight, direct and look-through US Technology concentration, and any single-stock or sector vulnerabilities.",
  },
  {
    id: "overlap",
    title: "ETF Overlap & TER Audit",
    subtitle: "Inspect UCITS overlap, TER drag & Acc vs. Dist",
    icon: Layers,
    prompt:
      "Run an ETF Overlap & TER Audit on my holdings. Highlight overlap across VWCE, VUAA, QDVE, IUSN, and VHYL, quantify my weighted TER cost in EUR/year, and assess Accumulating vs. Distributing efficiency for a Portugal-based investor.",
  },
  {
    id: "fx",
    title: "FX Exposure",
    subtitle: "Listing currency vs. true economic USD/EUR exposure",
    icon: Globe2,
    prompt:
      "Analyze my true Currency (FX) Exposure. Distinguish between EUR listing currency and underlying USD/global equity exposure across my UCITS ETFs and individual stocks, and comment on EUR-hedged fixed income (EUNA).",
  },
  {
    id: "rebalance",
    title: "Rebalancing Ideas",
    subtitle: "Deploy free cash without triggering capital gains",
    icon: Scale,
    prompt:
      "Suggest tax-aware Rebalancing Ideas using my available free cash in EUR so I can improve diversification and keep my core-satellite ETF structure balanced without unnecessarily realizing taxable capital gains in Portugal.",
  },
];

export default function AnalystPage() {
  const [activeTab, setActiveTab] = useState<"xray" | "chat">("xray");
  const [portfolio, setPortfolio] = useState<PortfolioSnapshot | null>(null);
  const [modelTier, setModelTier] = useState<"fast" | "deep">("fast");
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch("/api/portfolio")
      .then((r) => r.json())
      .then((json: PortfolioSnapshot) => setPortfolio(json))
      .catch(() => {});
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: MessageItem = {
      id: `u-${Date.now()}`,
      role: "user",
      content: trimmed,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/analyst", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelTier,
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const json = (await res.json()) as {
        reply?: string;
        modelLabel?: string;
        configured?: boolean;
        error?: string;
      };

      const assistantMsg: MessageItem = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: json.reply || json.error || "Unable to produce analysis.",
        modelLabel: json.modelLabel,
        configured: json.configured,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: `Request failed: ${(err as Error).message}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* Header Controls & Model Switch */}
      <div className="pb-5 border-b border-border flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.11em] text-foreground-muted font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-signal" />
            <span>GEMINI PORTFOLIO AUDIT</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.04em] mt-1">
            AI Portfolio Analyst
          </h2>
          <p className="text-xs text-foreground-muted mt-1">
            Grounded in your live SQLite positions, weights, TERs, and EUR P&amp;L
            {portfolio && (
              <span className="tabular-nums">
                {" "}
                · {portfolio.positions.length} holdings ({formatEur(portfolio.kpis.totalValueEur)})
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-surface border border-border text-xs">
            <button
              type="button"
              onClick={() => setModelTier("fast")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                modelTier === "fast"
                  ? "bg-accent text-accent-foreground"
                  : "text-foreground-muted hover:text-foreground"
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              Gemini 4 Neon
            </button>
            <button
              type="button"
              onClick={() => setModelTier("deep")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                modelTier === "deep"
                  ? "bg-accent text-accent-foreground"
                  : "text-foreground-muted hover:text-foreground"
              }`}
            >
              <Brain className="w-3.5 h-3.5" />
              Gemini 4 Carbon
            </button>
          </div>

          {activeTab === "chat" && messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs text-foreground-muted hover:text-foreground hover:bg-surface-muted cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Mode Switcher: Risk X-Ray vs Interactive Chat */}
      <div className="inline-flex p-1 rounded-xl border border-border bg-surface text-xs">
        <button
          type="button"
          onClick={() => setActiveTab("xray")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold transition-colors cursor-pointer ${
            activeTab === "xray"
              ? "bg-accent text-accent-foreground"
              : "text-foreground-muted hover:text-foreground"
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          Overlap, Correlation &amp; Risk X-Ray
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("chat")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold transition-colors cursor-pointer ${
            activeTab === "chat"
              ? "bg-accent text-accent-foreground"
              : "text-foreground-muted hover:text-foreground"
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          Interactive AI Chat
        </button>
      </div>

      {activeTab === "xray" ? (
        <PortfolioRiskXRay modelTier={modelTier} onModelTierChange={setModelTier} />
      ) : (
        <>
      {/* One-Click Audit Prompts */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {AUDIT_PROMPTS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              disabled={loading}
              onClick={() => sendMessage(item.prompt)}
              className="text-left rounded-xl border border-border bg-surface hover:border-foreground/40 p-4 transition-colors cursor-pointer disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-foreground-muted mb-2">
                <Icon className="w-3.5 h-3.5 text-foreground" />
                <span className="text-xs font-bold text-foreground">{item.title}</span>
              </div>
              <div className="text-[11px] text-foreground-muted leading-snug">
                {item.subtitle}
              </div>
            </button>
          );
        })}
      </div>

      {/* Chat Container */}
      <div className="rounded-xl border border-border bg-surface flex flex-col min-h-[430px] max-h-[620px]">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
              <Sparkles className="w-5 h-5 text-signal mb-3" />
              <h3 className="text-sm font-bold tracking-tight">
                Ask anything about your Trading 212 portfolio
              </h3>
              <p className="text-xs text-foreground-muted max-w-md mt-1 leading-relaxed">
                Select one of the one-click institutional audits above or ask a custom question
                about ETF overlap, Portugal tax efficiency, sector concentration, or cash deployment.
              </p>
              {portfolio && !portfolio.geminiConfigured && (
                <div className="mt-4 px-3.5 py-2 rounded-lg border border-border bg-background text-foreground-muted text-xs max-w-lg">
                  <strong className="text-foreground">GEMINI_API_KEY</strong> is not set in{" "}
                  <code>.env.local</code> yet — prompts will run in Local Quantitative Preview Mode.
                </div>
              )}
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-4 py-3 ${
                    msg.role === "user"
                      ? "bg-accent text-accent-foreground text-sm"
                      : "bg-background border border-border text-foreground"
                  }`}
                >
                  {msg.role === "assistant" && msg.modelLabel && (
                    <div className="flex items-center gap-2 mb-2 text-[11px] text-foreground-muted">
                      <span className="font-mono font-semibold text-foreground">
                        {msg.modelLabel}
                      </span>
                      {msg.configured === false && (
                        <span className="px-1.5 py-0.5 rounded bg-surface-muted text-foreground-muted">
                          Local Preview
                        </span>
                      )}
                    </div>
                  )}
                  {msg.role === "user" ? (
                    <p className="leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                  ) : (
                    <MarkdownRenderer content={msg.content} />
                  )}
                </div>
              </div>
            ))
          )}
          {loading && (
            <div className="flex justify-start">
              <div className="rounded-xl px-4 py-3 bg-background border border-border text-xs text-foreground-muted flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-signal animate-pulse" />
                Analyzing portfolio with{" "}
                {modelTier === "deep" ? "Gemini 4 Carbon" : "Gemini 4 Neon"}...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="p-3 border-t border-border flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about your ETF weights, TER drag, USD exposure, or rebalancing..."
            className="flex-1 px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-accent text-accent-foreground text-sm font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </form>
      </div>

      {/* Research Disclaimer */}
        </>
      )}

      <div className="rounded-xl border border-border bg-surface-muted/40 px-4 py-3 flex items-start gap-2.5 text-xs text-foreground-muted">
        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
        <p>
          <strong>Research &amp; Analysis Disclaimer:</strong> AI Portfolio Analyst outputs are
          generated for informational and research purposes only and do not constitute regulated
          financial, investment, or tax advice. Always verify data independently before executing
          trades.
        </p>
      </div>
    </div>
  );
}
