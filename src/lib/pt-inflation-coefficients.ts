/**
 * Official Portuguese Monetary Devaluation Coefficients (Coeficientes de Desvalorização da Moeda)
 * per Art. 50.º n.º 1 CIRS, published annually by Portaria do Ministério das Finanças.
 *
 * Legal eligibility (Art. 50.º n.º 1 CIRS):
 * - Applies ONLY to `STOCK` (partes sociais / corporate shares), NOT to OICs / UCITS ETFs
 *   (`ETF` / `BOND_ETF`).
 * - Applies ONLY when strictly MORE than 24 calendar months ("mais de 24 meses") have elapsed
 *   between acquisition date and disposal date.
 * - IMPORTANT FOR PORTAL DAS FINANÇAS: On Modelo 3 (Anexo J Quadro 9.2A / Anexo G Quadro 9),
 *   always declare the ORIGINAL unadjusted acquisition value. Autoridade Tributária applies
 *   the Art. 50.º coefficient automatically to eligible shares during assessment.
 *
 * Official Diário da República sources:
 * - 2023 disposals: Portaria n.º 340/2023, de 8 de novembro
 * - 2024 disposals: Portaria n.º 288/2024/1, de 7 de novembro
 * - 2025 disposals: Portaria n.º 382/2025/1, de 11 de novembro
 * - 2026 disposals: Portaria n.º 457/2026/1, de 15 de outubro
 */

const PORTARIA_CITATIONS: Record<number, string> = {
  2023: "Portaria n.º 340/2023, de 8 de novembro",
  2024: "Portaria n.º 288/2024/1, de 7 de novembro",
  2025: "Portaria n.º 382/2025/1, de 11 de novembro",
  2026: "Portaria n.º 457/2026/1, de 15 de outubro",
};

const COEFFICIENTS_BY_SALE_YEAR: Record<number, Record<number, number>> = {
  2023: {
    2021: 1.08,
    2020: 1.09,
    2019: 1.09,
    2018: 1.09,
    2017: 1.1,
    2016: 1.11,
    2015: 1.12,
    2014: 1.12,
    2013: 1.12,
    2012: 1.12,
    2011: 1.16,
    2010: 1.2,
    2009: 1.22,
    2008: 1.2,
    2007: 1.24,
    2006: 1.26,
    2005: 1.31,
    2004: 1.34,
    2003: 1.36,
    2002: 1.4,
    2001: 1.46,
    2000: 1.56,
  },
  2024: {
    2022: 1.04,
    2021: 1.13,
    2020: 1.14,
    2019: 1.14,
    2018: 1.14,
    2017: 1.15,
    2016: 1.16,
    2015: 1.17,
    2014: 1.17,
    2013: 1.17,
    2012: 1.17,
    2011: 1.21,
    2010: 1.25,
    2009: 1.27,
    2008: 1.25,
    2007: 1.29,
    2006: 1.31,
    2005: 1.37,
    2004: 1.4,
    2003: 1.42,
    2002: 1.46,
    2001: 1.52,
    2000: 1.63,
  },
  2025: {
    2023: 1.02,
    2022: 1.06,
    2021: 1.16,
    2020: 1.17,
    2019: 1.17,
    2018: 1.17,
    2017: 1.18,
    2016: 1.19,
    2015: 1.2,
    2014: 1.2,
    2013: 1.2,
    2012: 1.2,
    2011: 1.24,
    2010: 1.28,
    2009: 1.3,
    2008: 1.28,
    2007: 1.32,
    2006: 1.34,
    2005: 1.4,
    2004: 1.43,
    2003: 1.45,
    2002: 1.49,
    2001: 1.55,
    2000: 1.67,
  },
  2026: {
    2024: 1.02,
    2023: 1.04,
    2022: 1.08,
    2021: 1.19,
    2020: 1.2,
    2019: 1.2,
    2018: 1.2,
    2017: 1.21,
    2016: 1.22,
    2015: 1.23,
    2014: 1.23,
    2013: 1.23,
    2012: 1.23,
    2011: 1.27,
    2010: 1.31,
    2009: 1.33,
    2008: 1.31,
    2007: 1.35,
    2006: 1.37,
    2005: 1.43,
    2004: 1.46,
    2003: 1.48,
    2002: 1.52,
    2001: 1.58,
    2000: 1.71,
  },
};

export interface InflationCoefficientLookup {
  coefficient: number;
  fallback: boolean;
  portaria?: string;
}

export function getPortariaCitation(saleYear: number): string | null {
  return PORTARIA_CITATIONS[saleYear] ?? null;
}

/**
 * Look up the Art. 50.º n.º 1 CIRS monetary devaluation coefficient for a disposal in `saleYear`
 * of eligible corporate shares (`STOCK`) acquired in `acquisitionYear`.
 * Caller must verify assetType === "STOCK" and holding period > 24 calendar months before applying.
 */
export function getPortugalInflationCoefficient(
  saleYear: number,
  acquisitionYear: number
): InflationCoefficientLookup {
  const portaria = PORTARIA_CITATIONS[saleYear];
  if (acquisitionYear > saleYear - 2) {
    return { coefficient: 1.0, fallback: false, portaria };
  }
  const yearTable = COEFFICIENTS_BY_SALE_YEAR[saleYear];
  if (yearTable && typeof yearTable[acquisitionYear] === "number") {
    return { coefficient: yearTable[acquisitionYear], fallback: false, portaria };
  }
  return { coefficient: 1.0, fallback: true, portaria };
}
