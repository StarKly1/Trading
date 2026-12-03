import crypto from "node:crypto";
import { getDb, withTransaction } from "./db";
import type {
  DistributionPolicy,
  ExtractedWeightItem,
  FundDocType,
  FundDocumentRecord,
} from "./types";

export const MAX_PDF_SIZE_BYTES = 12 * 1024 * 1024; // 12 MB

export function validatePdfBuffer(buffer: Buffer): { ok: true } | { ok: false; error: string } {
  if (!buffer || buffer.length === 0) {
    return { ok: false, error: "Uploaded file is empty." };
  }
  if (buffer.length > MAX_PDF_SIZE_BYTES) {
    return { ok: false, error: "PDF exceeds the 12 MB maximum file size." };
  }
  // PDF files start with %PDF- (allow up to 1024 bytes leading junk per PDF spec)
  const headerSlice = buffer.subarray(0, Math.min(1024, buffer.length)).toString("latin1");
  if (!headerSlice.includes("%PDF-")) {
    return { ok: false, error: "File does not appear to be a valid PDF document." };
  }
  return { ok: true };
}

export function sha256Hex(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function parseJsonArray<T>(raw: unknown): T[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function mapRow(r: Record<string, unknown>): FundDocumentRecord {
  const dist = r.distribution_policy ? String(r.distribution_policy) : null;
  const normalizedDist: DistributionPolicy | null =
    dist === "Acc" || dist === "Dist" ? dist : null;

  return {
    id: String(r.id),
    fileName: String(r.file_name),
    fileHash: String(r.file_hash),
    fileSizeBytes: Number(r.file_size_bytes || 0),
    matchedSymbol: r.matched_symbol ? String(r.matched_symbol) : null,
    isin: r.isin ? String(r.isin) : null,
    fundName: String(r.fund_name),
    docType: (String(r.doc_type || "KID") as FundDocType) || "KID",
    issuer: r.issuer ? String(r.issuer) : null,
    domicile: r.domicile ? String(r.domicile) : null,
    terPct: r.ter_pct !== null && r.ter_pct !== undefined ? Number(r.ter_pct) : null,
    distributionPolicy: normalizedDist,
    replicationMethod: r.replication_method ? String(r.replication_method) : null,
    currency: r.currency ? String(r.currency) : null,
    assetClass: r.asset_class ? String(r.asset_class) : null,
    benchmark: r.benchmark ? String(r.benchmark) : null,
    sriRiskScore:
      r.sri_risk_score !== null && r.sri_risk_score !== undefined
        ? Number(r.sri_risk_score)
        : null,
    recommendedHoldingYears:
      r.recommended_holding_years !== null && r.recommended_holding_years !== undefined
        ? Number(r.recommended_holding_years)
        : null,
    topHoldings: parseJsonArray<ExtractedWeightItem>(r.top_holdings_json),
    sectorWeights: parseJsonArray<ExtractedWeightItem>(r.sector_weights_json),
    regionWeights: parseJsonArray<ExtractedWeightItem>(r.region_weights_json),
    keyRisks: parseJsonArray<string>(r.key_risks_json),
    summaryMd: String(r.summary_md || ""),
    modelUsed: String(r.model_used || ""),
    configured: Number(r.configured) === 1,
    appliedAt: r.applied_at ? String(r.applied_at) : null,
    createdAt: String(r.created_at),
  };
}

export function listFundDocuments(filter?: {
  symbol?: string;
  isin?: string;
}): FundDocumentRecord[] {
  const db = getDb();
  if (filter?.symbol && filter?.isin) {
    const rows = db
      .prepare(
        `SELECT * FROM fund_documents
         WHERE UPPER(matched_symbol) = UPPER(?) OR UPPER(isin) = UPPER(?)
         ORDER BY created_at DESC`
      )
      .all(filter.symbol.trim(), filter.isin.trim()) as Array<Record<string, unknown>>;
    return rows.map(mapRow);
  }
  if (filter?.symbol) {
    const rows = db
      .prepare(
        `SELECT * FROM fund_documents
         WHERE UPPER(matched_symbol) = UPPER(?)
         ORDER BY created_at DESC`
      )
      .all(filter.symbol.trim()) as Array<Record<string, unknown>>;
    return rows.map(mapRow);
  }
  if (filter?.isin) {
    const rows = db
      .prepare(
        `SELECT * FROM fund_documents
         WHERE UPPER(isin) = UPPER(?)
         ORDER BY created_at DESC`
      )
      .all(filter.isin.trim()) as Array<Record<string, unknown>>;
    return rows.map(mapRow);
  }
  const rows = db
    .prepare("SELECT * FROM fund_documents ORDER BY created_at DESC")
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapRow);
}

export function getFundDocumentByHash(fileHash: string): FundDocumentRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM fund_documents WHERE file_hash = ?")
    .get(fileHash) as Record<string, unknown> | undefined;
  return row ? mapRow(row) : null;
}

export function getFundDocumentById(id: string): FundDocumentRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM fund_documents WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapRow(row) : null;
}

/**
 * Resolves a matching Yahoo symbol from existing holdings or instruments by ISIN or symbol hint.
 */
export function resolveMatchedSymbol(params: {
  symbolHint?: string | null;
  isin?: string | null;
}): string | null {
  const db = getDb();
  if (params.isin && params.isin.trim().length >= 10) {
    const pos = db
      .prepare("SELECT yahoo_symbol FROM positions WHERE UPPER(isin) = UPPER(?) LIMIT 1")
      .get(params.isin.trim()) as { yahoo_symbol: string } | undefined;
    if (pos?.yahoo_symbol) return pos.yahoo_symbol;

    const inst = db
      .prepare("SELECT yahoo_symbol FROM instruments WHERE UPPER(isin) = UPPER(?) LIMIT 1")
      .get(params.isin.trim()) as { yahoo_symbol: string } | undefined;
    if (inst?.yahoo_symbol) return inst.yahoo_symbol;
  }

  if (params.symbolHint && params.symbolHint.trim().length > 0) {
    return params.symbolHint.trim().toUpperCase();
  }
  return null;
}

export function saveFundDocument(doc: Omit<FundDocumentRecord, "id" | "appliedAt" | "createdAt">): FundDocumentRecord {
  const db = getDb();
  const id = `doc-${crypto.randomBytes(6).toString("hex")}`;
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO fund_documents (
      id, file_name, file_hash, file_size_bytes, matched_symbol, isin, fund_name, doc_type,
      issuer, domicile, ter_pct, distribution_policy, replication_method, currency,
      asset_class, benchmark, sri_risk_score, recommended_holding_years,
      top_holdings_json, sector_weights_json, region_weights_json, key_risks_json,
      summary_md, model_used, configured, applied_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
    ON CONFLICT(file_hash) DO UPDATE SET
      file_name = excluded.file_name,
      file_size_bytes = excluded.file_size_bytes,
      matched_symbol = COALESCE(excluded.matched_symbol, fund_documents.matched_symbol),
      isin = COALESCE(excluded.isin, fund_documents.isin),
      fund_name = excluded.fund_name,
      doc_type = excluded.doc_type,
      issuer = excluded.issuer,
      domicile = excluded.domicile,
      ter_pct = excluded.ter_pct,
      distribution_policy = excluded.distribution_policy,
      replication_method = excluded.replication_method,
      currency = excluded.currency,
      asset_class = excluded.asset_class,
      benchmark = excluded.benchmark,
      sri_risk_score = excluded.sri_risk_score,
      recommended_holding_years = excluded.recommended_holding_years,
      top_holdings_json = excluded.top_holdings_json,
      sector_weights_json = excluded.sector_weights_json,
      region_weights_json = excluded.region_weights_json,
      key_risks_json = excluded.key_risks_json,
      summary_md = excluded.summary_md,
      model_used = excluded.model_used,
      configured = excluded.configured,
      created_at = excluded.created_at`
  ).run(
    id,
    doc.fileName,
    doc.fileHash,
    doc.fileSizeBytes,
    doc.matchedSymbol,
    doc.isin,
    doc.fundName,
    doc.docType,
    doc.issuer,
    doc.domicile,
    doc.terPct,
    doc.distributionPolicy,
    doc.replicationMethod,
    doc.currency,
    doc.assetClass,
    doc.benchmark,
    doc.sriRiskScore,
    doc.recommendedHoldingYears,
    JSON.stringify(doc.topHoldings),
    JSON.stringify(doc.sectorWeights),
    JSON.stringify(doc.regionWeights),
    JSON.stringify(doc.keyRisks),
    doc.summaryMd,
    doc.modelUsed,
    doc.configured ? 1 : 0,
    createdAt
  );

  return getFundDocumentByHash(doc.fileHash)!;
}

export function deleteFundDocument(id: string): boolean {
  const db = getDb();
  const res = db.prepare("DELETE FROM fund_documents WHERE id = ?").run(id);
  return Number(res.changes ?? 0) > 0;
}

/**
 * Safely applies extracted KID/Factsheet metadata (TER, distribution policy, sector, region)
 * to matching positions and instruments in SQLite. Never alters quantities, cost basis, or orders.
 */
export function applyFundDocumentToHoldings(
  docId: string,
  targetSymbolOverride?: string
): {
  updatedPositions: number;
  updatedInstruments: number;
  document: FundDocumentRecord;
} {
  const doc = getFundDocumentById(docId);
  if (!doc) {
    throw new Error("Document not found.");
  }

  const targetSymbol = (targetSymbolOverride || doc.matchedSymbol || "").trim().toUpperCase();
  const targetIsin = (doc.isin || "").trim().toUpperCase();

  if (!targetSymbol && !targetIsin) {
    throw new Error("No matched symbol or ISIN available to apply metadata to.");
  }

  const primarySector =
    doc.sectorWeights[0]?.name || doc.assetClass || null;
  const primaryRegion =
    doc.regionWeights[0]?.name || null;
  const nowIso = new Date().toISOString();

  let updatedPositions = 0;
  let updatedInstruments = 0;

  withTransaction((db) => {
    const conds: string[] = [];
    const condArgs: string[] = [];
    if (targetIsin) {
      conds.push("UPPER(isin) = ?");
      condArgs.push(targetIsin);
    }
    if (targetSymbol) {
      conds.push("UPPER(yahoo_symbol) = ?");
      condArgs.push(targetSymbol);
    }
    const whereClause = conds.join(" OR ");

    const setClauses: string[] = ["updated_at = ?"];
    const setArgs: Array<string | number | null> = [nowIso];

    if (doc.terPct !== null && Number.isFinite(doc.terPct)) {
      setClauses.push("ter = ?");
      setArgs.push(doc.terPct);
    }
    if (doc.distributionPolicy === "Acc" || doc.distributionPolicy === "Dist") {
      setClauses.push("distribution = ?");
      setArgs.push(doc.distributionPolicy);
    }
    if (primarySector) {
      setClauses.push("sector = ?");
      setArgs.push(primarySector);
    }
    if (primaryRegion) {
      setClauses.push("region = ?");
      setArgs.push(primaryRegion);
    }

    if (setClauses.length > 1) {
      const posRes = db
        .prepare(`UPDATE positions SET ${setClauses.join(", ")} WHERE ${whereClause}`)
        .run(...setArgs, ...condArgs);
      updatedPositions = Number(posRes.changes ?? 0);

      const instRes = db
        .prepare(`UPDATE instruments SET ${setClauses.join(", ")} WHERE ${whereClause}`)
        .run(...setArgs, ...condArgs);
      updatedInstruments = Number(instRes.changes ?? 0);
    }

    db.prepare(
      `UPDATE fund_documents
       SET applied_at = ?, matched_symbol = COALESCE(?, matched_symbol)
       WHERE id = ?`
    ).run(nowIso, targetSymbol || null, docId);
  });

  return {
    updatedPositions,
    updatedInstruments,
    document: getFundDocumentById(docId)!,
  };
}
