import { NextResponse } from "next/server";
import {
  getFundDocumentByHash,
  resolveMatchedSymbol,
  saveFundDocument,
  sha256Hex,
  validatePdfBuffer,
} from "@/lib/fund-documents";
import {
  AI_DISCLAIMER,
  extractFundDocumentFromPdf,
  getGeminiDisplayLabel,
  type ModelTier,
} from "@/lib/gemini";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const symbolHintRaw = formData.get("symbol");
    const modelTierRaw = formData.get("modelTier");
    const forceRaw = formData.get("force");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Please attach a PDF file." }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const pdfBuffer = Buffer.from(arrayBuffer);

    const validation = validatePdfBuffer(pdfBuffer);
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const symbolHint =
      typeof symbolHintRaw === "string" && symbolHintRaw.trim().length > 0
        ? symbolHintRaw.trim().toUpperCase()
        : null;
    const modelTier: ModelTier = modelTierRaw === "deep" ? "deep" : "fast";
    const force = forceRaw === "1" || forceRaw === "true";

    const fileHash = sha256Hex(pdfBuffer);
    if (!force) {
      const existing = getFundDocumentByHash(fileHash);
      if (existing) {
        return NextResponse.json({
          document: existing,
          cached: true,
          modelLabel: getGeminiDisplayLabel(modelTier),
          configured: existing.configured,
          disclaimer: AI_DISCLAIMER,
        });
      }
    }

    const result = await extractFundDocumentFromPdf({
      pdfBuffer,
      fileName: file.name || "document.pdf",
      symbolHint,
      modelTier,
    });

    const matchedSymbol = resolveMatchedSymbol({
      symbolHint,
      isin: result.extracted.isin,
    });

    const saved = saveFundDocument({
      fileName: file.name || "document.pdf",
      fileHash,
      fileSizeBytes: pdfBuffer.length,
      matchedSymbol,
      isin: result.extracted.isin,
      fundName: result.extracted.fundName,
      docType: result.extracted.docType,
      issuer: result.extracted.issuer,
      domicile: result.extracted.domicile,
      terPct: result.extracted.terPct,
      distributionPolicy: result.extracted.distributionPolicy,
      replicationMethod: result.extracted.replicationMethod,
      currency: result.extracted.currency,
      assetClass: result.extracted.assetClass,
      benchmark: result.extracted.benchmark,
      sriRiskScore: result.extracted.sriRiskScore,
      recommendedHoldingYears: result.extracted.recommendedHoldingYears,
      topHoldings: result.extracted.topHoldings,
      sectorWeights: result.extracted.sectorWeights,
      regionWeights: result.extracted.regionWeights,
      keyRisks: result.extracted.keyRisks,
      summaryMd: result.extracted.summaryMd,
      modelUsed: result.modelUsed,
      configured: result.configured,
    });

    return NextResponse.json({
      document: saved,
      cached: false,
      modelLabel: result.modelLabel,
      configured: result.configured,
      disclaimer: AI_DISCLAIMER,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to extract PDF metadata" },
      { status: 500 }
    );
  }
}
