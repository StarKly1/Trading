"use client";

import React from "react";

function renderInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 rounded bg-surface-muted font-mono text-[0.85em] text-foreground"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={i} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function parseAlignments(sepLine: string): Array<"left" | "center" | "right"> {
  return splitTableRow(sepLine).map((cell) => {
    const starts = cell.startsWith(":");
    const ends = cell.endsWith(":");
    if (starts && ends) return "center";
    if (ends) return "right";
    return "left";
  });
}

export function MarkdownRenderer({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`${keyPrefix}-ul`} className="list-disc pl-5 space-y-1.5 my-2.5 text-sm leading-relaxed">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInline(item)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    // Fenced code blocks (```lang ... ```)
    if (line.startsWith("```")) {
      flushList(`code-${i}`);
      const lang = line.slice(3).trim();
      const codeLines: string[] = [];
      const startIdx = i;
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith("```")) {
        i++;
      }
      blocks.push(
        <div
          key={`codeblock-${startIdx}`}
          className="my-3 rounded-xl border border-border bg-surface-muted/70 overflow-hidden"
        >
          {lang && (
            <div className="px-3 py-1 border-b border-border text-[10px] font-mono uppercase tracking-wider text-foreground-muted">
              {lang}
            </div>
          )}
          <pre className="p-3 overflow-x-auto text-xs font-mono leading-relaxed text-foreground">
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>
      );
      continue;
    }

    // GFM pipe tables: header line + separator line + body lines
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      flushList(`table-${i}`);
      const startIdx = i;
      const headers = splitTableRow(line);
      const alignments = parseAlignments(lines[i + 1]);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes("|")) break;
        bodyRows.push(splitTableRow(rowLine));
        i++;
      }
      const alignClass = (colIdx: number) => {
        const a = alignments[colIdx] ?? "left";
        if (a === "right") return "text-right";
        if (a === "center") return "text-center";
        return "text-left";
      };
      blocks.push(
        <div
          key={`table-${startIdx}`}
          className="my-3 overflow-x-auto rounded-xl border border-border"
        >
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-surface-muted/60 text-foreground-muted">
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className={`py-2 px-3 font-semibold ${alignClass(hIdx)}`}>
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-surface-muted/30">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className={`py-2 px-3 ${alignClass(cIdx)}`}>
                      {renderInline(row[cIdx] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (!line) {
      flushList(`empty-${i}`);
      i++;
      continue;
    }

    if (line.startsWith("- ") || line.startsWith("* ")) {
      listItems.push(line.slice(2));
      i++;
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      listItems.push(line.replace(/^\d+\.\s+/, ""));
      i++;
      continue;
    }

    flushList(`line-${i}`);

    if (line.startsWith("### ")) {
      blocks.push(
        <h4 key={i} className="text-sm font-semibold text-foreground mt-4 mb-1.5">
          {renderInline(line.slice(4))}
        </h4>
      );
    } else if (line.startsWith("## ")) {
      blocks.push(
        <h3 key={i} className="text-base font-semibold text-foreground mt-4 mb-2">
          {renderInline(line.slice(3))}
        </h3>
      );
    } else if (line.startsWith("# ")) {
      blocks.push(
        <h2 key={i} className="text-lg font-semibold text-foreground mt-4 mb-2">
          {renderInline(line.slice(2))}
        </h2>
      );
    } else if (line.startsWith("> ")) {
      blocks.push(
        <blockquote
          key={i}
          className="border-l-2 border-accent pl-3 py-1.5 my-2.5 bg-accent-soft/50 rounded-r-lg text-xs sm:text-sm text-foreground-muted"
        >
          {renderInline(line.slice(2))}
        </blockquote>
      );
    } else {
      blocks.push(
        <p key={i} className="text-sm leading-relaxed my-2 text-foreground/90">
          {renderInline(line)}
        </p>
      );
    }
    i++;
  }

  flushList("final");

  return <div className="space-y-0.5">{blocks}</div>;
}
