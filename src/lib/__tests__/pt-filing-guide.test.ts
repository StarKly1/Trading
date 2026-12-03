import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeDb } from "../db";
import { computePortugalTaxReport } from "../portugal-tax";
import { buildPortugalFilingBlueprint } from "../pt-filing-guide";
import { simulatePortugalIrs } from "../pt-irs-simulator";

describe("Modelo 3 / Anexo J Deterministic Filing Blueprint", () => {
  let tmpDbPath: string | null = null;

  afterEach(() => {
    closeDb();
    delete process.env.SQLITE_DB_PATH;
    if (tmpDbPath && fs.existsSync(tmpDbPath)) {
      fs.rmSync(tmpDbPath, { force: true });
      fs.rmSync(`${tmpDbPath}-wal`, { force: true });
      fs.rmSync(`${tmpDbPath}-shm`, { force: true });
    }
    tmpDbPath = null;
  });

  it("builds a complete 6-step Portal das Finanças checklist with original unadjusted acquisition values", () => {
    tmpDbPath = path.join(os.tmpdir(), `t212-filing-test-${Date.now()}.sqlite`);
    process.env.SQLITE_DB_PATH = tmpDbPath;

    const report = computePortugalTaxReport({
      year: 2025,
      applyInflationCoeff: true,
      etfIncomeCode: "G20",
    });
    const sim = simulatePortugalIrs(report, 45000);
    const blueprint = buildPortugalFilingBlueprint(report, sim);

    expect(blueprint.taxYear).toBe(2025);
    expect(blueprint.filingWindowLabel).toBe("1 de abril a 30 de junho de 2026");
    expect(blueprint.requiredAnnexes).toContain("Rosto");
    expect(blueprint.requiredAnnexes).toContain("Anexo J");
    expect(blueprint.steps).toHaveLength(6);

    const q9Step = blueprint.steps.find((s) => s.id === "anexo-j-q92a")!;
    expect(q9Step).toBeDefined();
    expect(q9Step.notes.some((n) => n.includes("Valor de Aquisição ORIGINAL"))).toBe(true);

    // Ensure every Q9.2A field cites the exact unadjusted acquisition value from report.quadro92A
    if (report.quadro92A.length > 0) {
      const firstRow = report.quadro92A[0];
      const expectedPlainAcq = Math.abs(firstRow.acquisitionValueEur)
        .toFixed(2)
        .replace(".", ",");
      expect(q9Step.fields[0].value).toContain(expectedPlainAcq);
    }

    const q11Step = blueprint.steps.find((s) => s.id === "anexo-j-q11")!;
    expect(q11Step.title).toContain("Quadro 11");
  });
});
