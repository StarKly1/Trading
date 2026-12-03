"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React, { useState } from "react";
import { Sun, Moon, Menu, X } from "lucide-react";
import { useTheme } from "./ThemeProvider";

const NAV_ITEMS = [
  { href: "/", label: "Overview", section: "01" },
  { href: "/portfolio", label: "Holdings & Market", section: "02" },
  { href: "/analyst", label: "AI Analyst", section: "03" },
  { href: "/research", label: "Research Lab", section: "04" },
  { href: "/taxes", label: "Portugal IRS", section: "05" },
  { href: "/planner", label: "DCA Planner", section: "06" },
  { href: "/cashflow", label: "Cashflow", section: "07" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeItem =
    NAV_ITEMS.find((n) => (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href))) ??
    NAV_ITEMS[0];

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Quiet Swiss Editorial Index Rail */}
      <aside className="hidden lg:flex lg:flex-col lg:w-56 lg:fixed lg:inset-y-0 border-r border-border bg-background z-30 justify-between">
        <div>
          <div className="h-16 px-6 flex flex-col justify-center border-b border-border">
            <Link href="/" className="flex items-center gap-2.5 group">
              <span className="w-2 h-2 rounded-full bg-signal shrink-0" />
              <span className="text-sm font-bold tracking-[-0.025em] text-foreground">
                T212 Wealth
              </span>
            </Link>
            <span className="text-[11px] text-foreground-muted pl-4.5 tracking-wide">
              EUR · PT IRS
            </span>
          </div>

          <nav aria-label="Primary navigation" className="px-3.5 py-5 space-y-1">
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] transition-colors ${
                    isActive
                      ? "bg-accent-soft text-foreground font-semibold"
                      : "text-foreground-muted hover:text-foreground hover:bg-surface-muted/70"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-[10px] opacity-55 tabular-nums">
                      {item.section}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {isActive && <span className="w-1.5 h-1.5 rounded-full bg-signal shrink-0" />}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="px-6 pt-4 pb-12 border-t border-border text-[11px] text-foreground-muted leading-relaxed">
          <div>Read-only T212 sync</div>
          <div>Local SQLite vault</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-64 max-w-[85vw] bg-background border-r border-border flex flex-col justify-between h-full z-10">
            <div>
              <div className="h-16 px-5 flex items-center justify-between border-b border-border">
                <div className="flex items-center gap-2.5">
                  <span className="w-2 h-2 rounded-full bg-signal" />
                  <span className="font-bold text-sm tracking-[-0.025em]">T212 Wealth</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-surface-muted cursor-pointer"
                  aria-label="Close navigation"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="p-3.5 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const isActive =
                    item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center justify-between px-3 py-2.5 rounded-lg text-sm ${
                        isActive
                          ? "bg-accent-soft text-foreground font-semibold"
                          : "text-foreground-muted hover:text-foreground hover:bg-surface-muted"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="font-mono text-[10px] opacity-55">{item.section}</span>
                        <span>{item.label}</span>
                      </span>
                      {isActive && <span className="w-1.5 h-1.5 rounded-full bg-signal" />}
                    </Link>
                  );
                })}
              </nav>
            </div>
            <div className="px-5 py-4 border-t border-border text-[11px] text-foreground-muted">
              Read-only T212 sync · Local SQLite
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col lg:pl-56 min-w-0">
        <header className="sticky top-0 z-20 h-14 border-b border-border bg-background/90 backdrop-blur-sm px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 rounded-lg hover:bg-surface-muted cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[11px] text-foreground-muted hidden sm:inline">
                {activeItem.section}
              </span>
              <span className="text-border hidden sm:inline">/</span>
              <h1 className="text-sm font-semibold tracking-[-0.015em] truncate">
                {activeItem.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-[11px] font-mono text-foreground-muted">
              BASE <strong className="text-foreground">EUR (€)</strong>
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-muted text-xs font-medium transition-colors cursor-pointer"
              aria-label="Toggle warm paper or ink dark mode"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-foreground" />
                  <span className="hidden sm:inline">Warm Paper</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-foreground" />
                  <span className="hidden sm:inline">Ink Dark</span>
                </>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-10 py-7 max-w-[1360px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
