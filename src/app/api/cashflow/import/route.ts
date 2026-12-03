import { NextResponse } from "next/server";
import {
  batchApplyCashflowCategories,
  getEmergencyFundSettings,
  importCashflowRows,
  listCashflowTransactions,
} from "@/lib/cashflow";
import { computeCashflowAnalytics, parseBankCsv } from "@/lib/cashflow-parser";
import { categorizeTransactionsWithGemini } from "@/lib/gemini";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") || "";
    let csvText = "";
    let bankHint: string | undefined;
    let useGemini = true;

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (file instanceof File) {
        if (file.size > 8 * 1024 * 1024) {
          return NextResponse.json(
            { error: "CSV file exceeds 8 MB limit." },
            { status: 400 }
          );
        }
        csvText = await file.text();
      }
      const hint = form.get("bankHint");
      if (typeof hint === "string" && hint.trim()) bankHint = hint.trim();
      const geminiFlag = form.get("useGemini");
      if (geminiFlag === "false") useGemini = false;
    } else {
      const body = (await request.json().catch(() => ({}))) as {
        csvText?: string;
        bankHint?: string;
        useGemini?: boolean;
      };
      csvText = typeof body.csvText === "string" ? body.csvText : "";
      bankHint = typeof body.bankHint === "string" && body.bankHint.trim() ? body.bankHint : undefined;
      useGemini = body.useGemini !== false;
    }

    if (!csvText.trim()) {
      return NextResponse.json({ error: "No CSV content provided." }, { status: 400 });
    }

    const parsed = parseBankCsv(csvText, bankHint);
    if (parsed.rows.length === 0) {
      return NextResponse.json(
        {
          error: parsed.warnings[0] || "Could not parse any valid transactions from CSV.",
          warnings: parsed.warnings,
        },
        { status: 400 }
      );
    }

    const imported = importCashflowRows(parsed.rows);

    // Optional 1-shot Gemini batch categorization for newly imported 'Other' rows
    let aiCategorizedCount = 0;
    if (useGemini && imported.insertedIds.length > 0) {
      const idSet = new Set(imported.insertedIds);
      const allTx = listCashflowTransactions(500);
      const needsAi = allTx
        .filter((tx) => idSet.has(tx.id) && tx.category === "Other")
        .slice(0, 80)
        .map((tx) => ({
          id: tx.id,
          description: tx.description,
          amountEur: tx.amountEur,
          bookedDate: tx.bookedDate,
        }));

      if (needsAi.length > 0) {
        const aiRes = await categorizeTransactionsWithGemini({
          items: needsAi,
          modelTier: "fast",
        });
        if (aiRes.results.length > 0) {
          aiCategorizedCount = batchApplyCashflowCategories(aiRes.results);
        }
      }
    }

    const transactions = listCashflowTransactions(500);
    const settings = getEmergencyFundSettings();
    const analytics = computeCashflowAnalytics(transactions, settings);

    return NextResponse.json({
      detectedBank: parsed.detectedBank,
      parsedCount: parsed.rows.length,
      insertedCount: imported.insertedCount,
      duplicateCount: imported.duplicateCount,
      skippedRows: parsed.skippedRows,
      aiCategorizedCount,
      warnings: parsed.warnings,
      transactions,
      analytics,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to import bank CSV" },
      { status: 500 }
    );
  }
}
