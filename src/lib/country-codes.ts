export interface PtCountryInfo {
  iso2: string;
  codePt: string; // Portuguese Autoridade Tributária numeric country code (ISO 3166-1 numeric)
  namePt: string;
  nameEn: string;
  /**
   * Maximum dividend withholding tax rate (%) creditable in Portugal under the bilateral
   * Double Taxation Treaty (CDT) for retail individual investors (Art. 81.º CIRS).
   * `null` means no bilateral CDT cap applies (domestic / non-treaty jurisdiction).
   */
  treatyDividendMaxPct: number | null;
}

const COUNTRY_MAP: Record<string, PtCountryInfo> = {
  IE: { iso2: "IE", codePt: "372", namePt: "Irlanda", nameEn: "Ireland", treatyDividendMaxPct: 15 },
  US: { iso2: "US", codePt: "840", namePt: "Estados Unidos da América", nameEn: "United States", treatyDividendMaxPct: 15 },
  NL: { iso2: "NL", codePt: "528", namePt: "Países Baixos", nameEn: "Netherlands", treatyDividendMaxPct: 10 },
  LU: { iso2: "LU", codePt: "442", namePt: "Luxemburgo", nameEn: "Luxembourg", treatyDividendMaxPct: 15 },
  DE: { iso2: "DE", codePt: "276", namePt: "Alemanha", nameEn: "Germany", treatyDividendMaxPct: 15 },
  FR: { iso2: "FR", codePt: "250", namePt: "França", nameEn: "France", treatyDividendMaxPct: 15 },
  GB: { iso2: "GB", codePt: "826", namePt: "Reino Unido", nameEn: "United Kingdom", treatyDividendMaxPct: 10 },
  PT: { iso2: "PT", codePt: "620", namePt: "Portugal", nameEn: "Portugal", treatyDividendMaxPct: null },
  ES: { iso2: "ES", codePt: "724", namePt: "Espanha", nameEn: "Spain", treatyDividendMaxPct: 15 },
  IT: { iso2: "IT", codePt: "380", namePt: "Itália", nameEn: "Italy", treatyDividendMaxPct: 15 },
  CH: { iso2: "CH", codePt: "756", namePt: "Suíça", nameEn: "Switzerland", treatyDividendMaxPct: 15 },
  BE: { iso2: "BE", codePt: "056", namePt: "Bélgica", nameEn: "Belgium", treatyDividendMaxPct: 15 },
  AT: { iso2: "AT", codePt: "040", namePt: "Áustria", nameEn: "Austria", treatyDividendMaxPct: 15 },
  DK: { iso2: "DK", codePt: "208", namePt: "Dinamarca", nameEn: "Denmark", treatyDividendMaxPct: 10 },
  SE: { iso2: "SE", codePt: "752", namePt: "Suécia", nameEn: "Sweden", treatyDividendMaxPct: 10 },
  NO: { iso2: "NO", codePt: "578", namePt: "Noruega", nameEn: "Norway", treatyDividendMaxPct: 15 },
  FI: { iso2: "FI", codePt: "246", namePt: "Finlândia", nameEn: "Finland", treatyDividendMaxPct: 15 },
  CA: { iso2: "CA", codePt: "124", namePt: "Canadá", nameEn: "Canada", treatyDividendMaxPct: 15 },
  JP: { iso2: "JP", codePt: "392", namePt: "Japão", nameEn: "Japan", treatyDividendMaxPct: 10 },
  AU: { iso2: "AU", codePt: "036", namePt: "Austrália", nameEn: "Australia", treatyDividendMaxPct: 15 },
  HK: { iso2: "HK", codePt: "344", namePt: "Hong Kong", nameEn: "Hong Kong", treatyDividendMaxPct: 10 },
  CN: { iso2: "CN", codePt: "156", namePt: "China", nameEn: "China", treatyDividendMaxPct: 10 },
  TW: { iso2: "TW", codePt: "158", namePt: "Taiwan", nameEn: "Taiwan", treatyDividendMaxPct: null },
  KR: { iso2: "KR", codePt: "410", namePt: "Coreia do Sul", nameEn: "South Korea", treatyDividendMaxPct: 15 },
  SG: { iso2: "SG", codePt: "702", namePt: "Singapura", nameEn: "Singapore", treatyDividendMaxPct: 10 },
  BR: { iso2: "BR", codePt: "076", namePt: "Brasil", nameEn: "Brazil", treatyDividendMaxPct: 15 },
  MX: { iso2: "MX", codePt: "484", namePt: "México", nameEn: "Mexico", treatyDividendMaxPct: 10 },
  KY: { iso2: "KY", codePt: "136", namePt: "Ilhas Caimão", nameEn: "Cayman Islands", treatyDividendMaxPct: null },
  BM: { iso2: "BM", codePt: "060", namePt: "Bermudas", nameEn: "Bermuda", treatyDividendMaxPct: null },
  JE: { iso2: "JE", codePt: "832", namePt: "Jersey", nameEn: "Jersey", treatyDividendMaxPct: null },
  GG: { iso2: "GG", codePt: "831", namePt: "Guernsey", nameEn: "Guernsey", treatyDividendMaxPct: null },
  IM: { iso2: "IM", codePt: "833", namePt: "Ilha de Man", nameEn: "Isle of Man", treatyDividendMaxPct: null },
  VG: { iso2: "VG", codePt: "092", namePt: "Ilhas Virgens Britânicas", nameEn: "British Virgin Islands", treatyDividendMaxPct: null },
  BS: { iso2: "BS", codePt: "044", namePt: "Bahamas", nameEn: "Bahamas", treatyDividendMaxPct: null },
  PA: { iso2: "PA", codePt: "591", namePt: "Panamá", nameEn: "Panama", treatyDividendMaxPct: 15 },
  GI: { iso2: "GI", codePt: "292", namePt: "Gibraltar", nameEn: "Gibraltar", treatyDividendMaxPct: null },
  LI: { iso2: "LI", codePt: "438", namePt: "Liechtenstein", nameEn: "Liechtenstein", treatyDividendMaxPct: null },
  UY: { iso2: "UY", codePt: "858", namePt: "Uruguai", nameEn: "Uruguay", treatyDividendMaxPct: 10 },
  MC: { iso2: "MC", codePt: "492", namePt: "Mónaco", nameEn: "Monaco", treatyDividendMaxPct: null },
  IL: { iso2: "IL", codePt: "376", namePt: "Israel", nameEn: "Israel", treatyDividendMaxPct: 15 },
  PL: { iso2: "PL", codePt: "616", namePt: "Polónia", nameEn: "Poland", treatyDividendMaxPct: 15 },
  CY: { iso2: "CY", codePt: "196", namePt: "Chipre", nameEn: "Cyprus", treatyDividendMaxPct: 10 },
  MT: { iso2: "MT", codePt: "470", namePt: "Malta", nameEn: "Malta", treatyDividendMaxPct: 15 },
  ZA: { iso2: "ZA", codePt: "710", namePt: "África do Sul", nameEn: "South Africa", treatyDividendMaxPct: 15 },
};

/**
 * Portuguese "Lista Negra" of clearly more favorable tax regimes (Portaria n.º 150/2004,
 * de 13 de fevereiro, as amended) — common financial / ISIN issuer jurisdictions.
 *
 * Note: Portaria n.º 292/2025/1, de 5 de setembro, removed Hong Kong (HK), Liechtenstein (LI),
 * and Uruguay (UY) with fiscal effect starting January 1, 2026.
 */
const PT_BLACKLIST_PERMANENT_ISO2 = new Set<string>([
  "KY", // Ilhas Caimão
  "BM", // Bermudas
  "JE", // Jersey
  "GG", // Guernsey
  "IM", // Ilha de Man
  "VG", // Ilhas Virgens Britânicas
  "BS", // Bahamas
  "PA", // Panamá
  "GI", // Gibraltar
  "MC", // Mónaco
  "BZ", // Belize
  "SC", // Seychelles
  "MU", // Maurícias
  "AI", // Anguila
  "AG", // Antígua e Barbuda
  "AW", // Aruba
  "BB", // Barbados
  "DM", // Dominica
  "GD", // Granada
  "KN", // São Cristóvão e Neves
  "LC", // Santa Lúcia
  "VC", // São Vicente e Granadinas
  "TC", // Ilhas Turcas e Caicos
  "VU", // Vanuatu
  "WS", // Samoa
  "MH", // Ilhas Marshall
  "LR", // Libéria
  "BH", // Bahrein
  "AE", // Emirados Árabes Unidos
  "QA", // Catar
  "KW", // Kuwait
  "OM", // Omã
  "JO", // Jordânia
  "LB", // Líbano
  "MV", // Maldivas
  "BN", // Brunei
  "PF", // Polinésia Francesa
  "PR", // Porto Rico
  "VI", // Ilhas Virgens EUA
  "GU", // Guam
  "AS", // Samoa Americana
]);

const PT_BLACKLIST_REMOVED_2026_ISO2 = new Set<string>([
  "HK", // Hong Kong — removed by Portaria n.º 292/2025/1 effective 2026-01-01
  "LI", // Liechtenstein — removed by Portaria n.º 292/2025/1 effective 2026-01-01
  "UY", // Uruguai — removed by Portaria n.º 292/2025/1 effective 2026-01-01
]);

export function isPtBlacklistedJurisdiction(
  iso2Raw: string | null | undefined,
  taxYear: number
): boolean {
  const iso2 = (iso2Raw || "").trim().slice(0, 2).toUpperCase();
  if (!iso2) return false;
  if (PT_BLACKLIST_PERMANENT_ISO2.has(iso2)) return true;
  if (taxYear <= 2025 && PT_BLACKLIST_REMOVED_2026_ISO2.has(iso2)) return true;
  return false;
}

export function getPtCountryByIso2(iso2Raw: string | null | undefined): PtCountryInfo {
  const iso2 = (iso2Raw || "").trim().slice(0, 2).toUpperCase();
  if (iso2 && COUNTRY_MAP[iso2]) {
    return COUNTRY_MAP[iso2];
  }
  return {
    iso2: iso2 || "XX",
    codePt: "999",
    namePt: iso2 ? `Outro (${iso2})` : "Desconhecido",
    nameEn: iso2 ? `Other (${iso2})` : "Unknown",
    treatyDividendMaxPct: null,
  };
}

export function getPtCountryByCodePt(codePtRaw: string | null | undefined): PtCountryInfo {
  const code = (codePtRaw || "").trim();
  const match = Object.values(COUNTRY_MAP).find((c) => c.codePt === code);
  if (match) return match;
  return {
    iso2: "XX",
    codePt: code || "999",
    namePt: code ? `Outro (${code})` : "Desconhecido",
    nameEn: code ? `Other (${code})` : "Unknown",
    treatyDividendMaxPct: null,
  };
}

export function getPtCountryFromIsin(isin: string | null | undefined): PtCountryInfo {
  return getPtCountryByIso2((isin || "").trim().slice(0, 2));
}

/**
 * Counterparty country ("País da Contraparte") for Anexo J Quadro 9.2A.
 * Defaults to Cyprus (196 — Trading 212 Markets Ltd, EU entity serving Portuguese residents).
 * Configurable via T212_BROKER_COUNTRY_ISO2 (e.g. "DE" for Trading 212 Germany, "GB" for UK).
 */
export function getBrokerCounterpartyCountry(): PtCountryInfo {
  const envIso2 =
    typeof process !== "undefined" ? process.env.T212_BROKER_COUNTRY_ISO2 : undefined;
  return getPtCountryByIso2(envIso2 || "CY");
}
