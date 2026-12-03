import { formatEur } from "./format";
import type { PortugalIrsSimulation } from "./pt-irs-simulator";
import type {
  FilingChecklistStep,
  FilingFieldCopyItem,
  PortugalFilingBlueprint,
  PortugalTaxReport,
} from "./types";

function fmtPlainEur(val: number): string {
  return Math.abs(val).toFixed(2).replace(".", ",");
}

/**
 * Generates a 100% deterministic, legally grounded Portal das Finanças Modelo 3
 * filing blueprint from the verified PortugalTaxReport and PortugalIrsSimulation.
 */
export function buildPortugalFilingBlueprint(
  report: PortugalTaxReport,
  simulation: PortugalIrsSimulation
): PortugalFilingBlueprint {
  const year = report.taxYear;
  const filingYear = year + 1;
  const filingWindowLabel = `1 de abril a 30 de junho de ${filingYear}`;

  const hasAnexoJDisposals = report.quadro92A.length > 0;
  const hasAnexoJDividends = report.quadro8ByCountry.length > 0;
  const hasAnexoJInterest = (report.quadro8InterestByCountry?.length ?? 0) > 0;
  const hasAnyAnexoJ = hasAnexoJDisposals || hasAnexoJDividends || hasAnexoJInterest;
  const hasAnexoG = (report.anexoG?.length ?? 0) > 0;

  const requiredAnnexes: string[] = ["Rosto"];
  if (hasAnyAnexoJ) requiredAnnexes.push("Anexo J");
  if (hasAnexoG) requiredAnnexes.push("Anexo G");

  const best = simulation.bestStrategy;
  const recommendedCatGAction: PortugalFilingBlueprint["recommendedCatGAction"] =
    !hasAnexoJDisposals && !hasAnexoG
      ? "Sem Operações"
      : best.englobarCatG
        ? "Englobar"
        : "Taxa Autónoma (28%)";

  const recommendedCatEAction: PortugalFilingBlueprint["recommendedCatEAction"] =
    !hasAnexoJDividends && !hasAnexoJInterest
      ? "Sem Rendimentos"
      : best.englobarCatE
        ? "Englobar"
        : "Taxa Autónoma (28%)";

  const steps: FilingChecklistStep[] = [];

  // Step 1: Rosto & Annexes
  steps.push({
    id: "rosto",
    stepNumber: 1,
    anexo: "Rosto",
    title: "Selecionar Anexos no Portal das Finanças",
    required: true,
    summary: `Aceda a Portal das Finanças → IRS → Entregar Declaração → Modelo 3 (${year}). Adicione os anexos necessários ao seu Rosto.`,
    fields: [
      { label: "Ano dos Rendimentos", value: String(year) },
      { label: "Prazo Legal de Entrega", value: filingWindowLabel },
      { label: "Anexos a Incluir", value: requiredAnnexes.join(" + ") },
    ],
    notes: [
      hasAnyAnexoJ
        ? "Anexo J é obrigatório porque existem rendimentos ou alienações de valores mobiliários estrangeiros (ISIN não-PT / corretora estrangeira)."
        : "Sem rendimentos ou alienações estrangeiras detetadas neste ano fiscal — confirme se tem contas de depósito estrangeiras para o Quadro 11.",
      hasAnexoG
        ? `Anexo G é necessário para ${report.anexoG!.length} alienação(ões) de títulos portugueses (ISIN PT*).`
        : "Não tem alienações de títulos portugueses (ISIN PT*) neste ano — não precisa do Anexo G para a sua carteira T212.",
    ],
  });

  // Step 2: Anexo J — Quadro 8 (Dividends & Cash Interest)
  const q8Fields: FilingFieldCopyItem[] = [];
  for (const row of report.quadro8ByCountry) {
    q8Fields.push({
      label: `Dividendo ${row.codigoRendimento} · ${row.countryCodePt} (${row.countryNamePt})`,
      value: `Código ${row.codigoRendimento} | País ${row.countryCodePt} | Bruto ${fmtPlainEur(row.grossEur)} | Imp. Estrangeiro ${fmtPlainEur(row.withholdingTaxEur)}`,
      hint:
        row.treatyDividendMaxPct !== null && row.treatyDividendMaxPct !== undefined
          ? `Limite CDT: ${row.treatyDividendMaxPct}%`
          : undefined,
    });
  }
  for (const row of report.quadro8InterestByCountry ?? []) {
    q8Fields.push({
      label: `Juros ${row.codigoRendimento} · ${row.countryCodePt} (${row.countryNamePt})`,
      value: `Código ${row.codigoRendimento} | País ${row.countryCodePt} | Bruto ${fmtPlainEur(row.grossEur)} | Imp. Estrangeiro ${fmtPlainEur(row.withholdingTaxEur)}`,
      hint: "Juros de saldo não investido (T212)",
    });
  }

  const q8Notes: string[] = [];
  if (hasAnexoJDividends || hasAnexoJInterest) {
    q8Notes.push(
      `Opção de englobamento Quadro 8B (Categoria E): o simulador recomenda "${recommendedCatEAction}" (independente da Categoria G).`
    );
    if (best.excessNonCreditableWhtEur > 0.01) {
      q8Notes.push(
        `Atenção Art. 81.º CIRS: ${formatEur(best.excessNonCreditableWhtEur)} de retenção estrangeira excede o limite do acordo CDT aplicável e não é creditável no IRS português.`
      );
    }
  } else {
    q8Notes.push(
      "Sem dividendos (E11) nem juros estrangeiros (E21) registados neste ano. ETFs UCITS de acumulação (Acc) não geram linhas no Quadro 8."
    );
  }

  steps.push({
    id: "anexo-j-q8",
    stepNumber: 2,
    anexo: "Anexo J · Q8",
    title: "Preencher Quadro 8 — Dividendos (E11) e Juros (E21)",
    required: hasAnexoJDividends || hasAnexoJInterest,
    summary:
      hasAnexoJDividends || hasAnexoJInterest
        ? `Declarar ${report.quadro8ByCountry.length} linha(s) agregadas por país de dividendos (E11) e ${report.quadro8InterestByCountry?.length ?? 0} linha(s) de juros (E21).`
        : "Nenhuma linha a preencher no Quadro 8 neste ano fiscal.",
    fields: q8Fields,
    notes: q8Notes,
  });

  // Step 3: Anexo J — Quadro 9.2A (Foreign Capital Gains & Losses)
  const q9Fields: FilingFieldCopyItem[] = report.quadro92A.slice(0, 20).map((row, idx) => ({
    label: `#${idx + 1} ${row.isin} (${row.codigoRendimento}) · ${row.saleDate}`,
    value: `País ${row.countryCodePt} | Cód ${row.codigoRendimento} | Realiz. ${row.saleDate} (${fmtPlainEur(row.saleValueEur)}) | Aquisição ${row.acquisitionDate} (${fmtPlainEur(row.acquisitionValueEur)}) | Despesas ${fmtPlainEur(row.expensesEur)} | Contraparte ${row.counterpartyCountryCodePt || "196"}`,
    hint: `Detenção ${row.holdingYears.toFixed(1)}a · Excl. Art. 43.º: ${row.exclusionRatePct}%${row.isBlacklistedJurisdiction ? " · 35% Lista Negra" : ""}`,
  }));

  if (report.quadro92A.length > 20) {
    q9Fields.push({
      label: `... e mais ${report.quadro92A.length - 20} linhas FIFO`,
      value: "Use o botão 'Export CSV' no topo desta página para obter todas as linhas completas.",
    });
  }

  const q9Notes: string[] = [
    "REGRA CRÍTICA (Art. 50.º CIRS): Introduza SEMPRE o Valor de Aquisição ORIGINAL (não ajustado pela inflação). O Portal das Finanças aplica automaticamente o coeficiente oficial às ações elegíveis (>24 meses).",
    "REGRA CRÍTICA (Art. 43.º n.º 5 CIRS): Não reduza os valores de venda — a AT aplica automaticamente as exclusões de 10% / 20% / 30% conforme as datas de aquisição e realização.",
  ];
  if (simulation.mandatoryShortTermTriggered) {
    q9Notes.push(
      `ENGLOBAMENTO OBRIGATÓRIO (Art. 72.º n.º 14 CIRS): Tem mais-valias de curto prazo (<365 dias) e rendimento coletável >= ${formatEur(simulation.schedule.topBracketThresholdEur)}. Deve assinalar "Sim" no englobamento da Categoria G.`
    );
  } else if (hasAnexoJDisposals) {
    q9Notes.push(
      `Opção de englobamento Quadro 9.2C (Categoria G): o simulador sugere "${recommendedCatGAction}"${simulation.hasLossCarryForwardOption ? " — atenção: tem menos-valia líquida e englobar permite reportar o prejuízo por 5 anos (Art. 55.º n.º 1 al. d))" : ""}.`
    );
  }
  if (report.summary.hasBlacklistedJurisdiction) {
    q9Notes.push(
      "Jurisdição de lista negra detetada (Portaria n.º 150/2004): sujeita a taxa autónoma agravada de 35% (Art. 72.º n.º 17) e sem exclusão de antiguidade."
    );
  }

  steps.push({
    id: "anexo-j-q92a",
    stepNumber: 3,
    anexo: "Anexo J · Q9.2A",
    title: "Preencher Quadro 9.2A — Mais e Menos-Valias (FIFO)",
    required: hasAnexoJDisposals,
    summary: hasAnexoJDisposals
      ? `Introduzir ${report.quadro92A.length} lote(s) FIFO em EUR. Código ETF selecionado: ${report.options?.etfIncomeCode ?? "G20"} (ações: G01). Total realização: ${formatEur(report.summary.totalSaleProceedsEur)} · Aquisição original: ${formatEur(report.summary.totalAcquisitionCostEur)}.`
      : "Sem alienações estrangeiras neste ano fiscal — Quadro 9.2A fica em branco.",
    fields: q9Fields,
    notes: q9Notes,
  });

  // Step 4: Anexo G (Portuguese domestic securities)
  const anexoGFields: FilingFieldCopyItem[] = (report.anexoG ?? []).slice(0, 10).map((row, idx) => ({
    label: `#${idx + 1} ${row.isin} (${row.codigoRendimento})`,
    value: `Realiz. ${row.saleDate} (${fmtPlainEur(row.saleValueEur)}) | Aquisição ${row.acquisitionDate} (${fmtPlainEur(row.acquisitionValueEur)}) | Despesas ${fmtPlainEur(row.expensesEur)}`,
  }));

  steps.push({
    id: "anexo-g",
    stepNumber: 4,
    anexo: "Anexo G",
    title: "Anexo G — Títulos Portugueses (ISIN PT*)",
    required: hasAnexoG,
    summary: hasAnexoG
      ? `Declarar ${report.anexoG!.length} alienação(ões) de emitentes portugueses (ISIN PT*) no Quadro 9 do Anexo G.`
      : "Não aplicável — sem vendas de títulos com ISIN PT* neste ano.",
    fields: anexoGFields,
    notes: [
      hasAnexoG
        ? "Títulos emitidos em Portugal pertencem ao Anexo G (e não ao Anexo J), mesmo quando negociados através de corretora estrangeira."
        : "Mantenha o Anexo G desmarcado a menos que tenha outras mais-valias nacionais (ex: imóveis ou títulos PT fora da T212).",
    ],
  });

  // Step 5: Quadro 11 — Foreign bank/deposit accounts
  steps.push({
    id: "anexo-j-q11",
    stepNumber: 5,
    anexo: "Anexo J · Q11",
    title: "Verificar Quadro 11 — Contas no Estrangeiro (IBAN)",
    required: false,
    summary:
      "O Quadro 11 do Anexo J exige a declaração de contas de depósito ou de títulos abertas em instituições financeiras não residentes em Portugal.",
    fields: [
      {
        label: "Corretora",
        value: "Trading 212 Markets Ltd (Chipre — Código 196)",
        hint: "Verifique o seu extrato anual T212 para confirmar se tem IBAN individual atribuído",
      },
    ],
    notes: [
      "Contas de depósito bancário (ex: IBAN pessoal no estrangeiro, Revolut LT, N26 DE, etc.) são obrigatórias no Quadro 11.",
      "Para contas de corretagem puras com contas omnibus sem IBAN individual, a prática varia — confirme com um Contabilista Certificado ou no extrato anual da Trading 212 se existe IBAN nominativo a declarar.",
    ],
  });

  // Step 6: Simulation & Submission
  steps.push({
    id: "entrega",
    stepNumber: 6,
    anexo: "Entrega",
    title: "Validar, Simular na AT e Submeter",
    required: true,
    summary:
      "Antes de clicar em 'Entregar Declaração', execute 'Validar' e 'Simular' no Portal das Finanças para confirmar que o imposto calculado bate certo com a nossa estimativa.",
    fields: [
      {
        label: "Imposto Estimado (Melhor Estratégia)",
        value: formatEur(best.totalNetTaxEur),
        hint: best.label,
      },
      {
        label: "Mais/Menos-Valia Tributável (após Art. 43.º)",
        value: formatEur(report.summary.totalTaxableCapitalGainEur, true),
      },
      {
        label: "Crédito Imposto Estrangeiro (Art. 81.º)",
        value: formatEur(best.whtCreditEur),
      },
    ],
    notes: [
      "Guarde o ficheiro CSV FIFO exportado desta app e o extrato anual oficial da Trading 212 durante pelo menos 4 anos (prazo de caducidade fiscal em Portugal).",
      "Este guia é uma ferramenta de preparação informática e não substitui validação por um Contabilista Certificado.",
    ],
  });

  return {
    taxYear: year,
    filingWindowLabel,
    requiredAnnexes,
    recommendedCatGAction,
    recommendedCatEAction,
    steps,
  };
}
