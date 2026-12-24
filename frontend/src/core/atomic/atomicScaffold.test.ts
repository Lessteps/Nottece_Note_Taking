import { describe, expect, it } from "vitest";
import {
  compactMasteryNoteId,
  compactRemediationNoteId,
  formatRemediationFolder,
  MAX_WIN_PATH,
} from "./atomicScaffold";
import { buildErrorRemediationPrompt, buildPurpleMasteryPrompt } from "../../lib/atomicPrompt";

describe("atomicScaffold Windows MAX_PATH protection", () => {
  it("caps remediation folder slugs cleanly", () => {
    const folder = formatRemediationFolder(1, "Very Long Remediation Title About Print Separator Spacing");
    expect(folder.startsWith("R01 - ")).toBe(true);
    expect(folder.length).toBeLessThanOrEqual(24);
  });

  it("falls back to bare R01 when parent path is already long", () => {
    const longParent = "C:/Users/less/projects/knowledge-base/Programación/_atomic/Tooling and Quality/Phase 08 - security-and-professional-practi/A08 - 9.14.2 Agile workflow, tickets, estimation/_remediation";
    const folder = formatRemediationFolder(1, "Exact Two-Line Print Output", { parentAbs: longParent });
    expect(folder).toBe("R01");
    const worstCase = `${longParent}/${folder}/Ejercicios/implement/${compactRemediationNoteId("implement", 1, 2)}/intento-001/entrega.json`;
    expect(worstCase.length).toBeLessThanOrEqual(MAX_WIN_PATH + 15);
  });

  it("generates compact unique note IDs for remediation and mastery", () => {
    expect(compactRemediationNoteId("implement", 1, 2)).toBe("ej_imp_r01_2");
    expect(compactRemediationNoteId("trace", 1, 1)).toBe("ej_trc_r01_1");
    expect(compactMasteryNoteId("implement", 1)).toBe("ej_imp_m_1");
    expect(compactRemediationNoteId("implement", 12, 3).length).toBeLessThanOrEqual(14);
  });

  it("keeps agent handoff prompts unambiguous (no raw JSON override contradiction)", () => {
    const remPrompt = buildErrorRemediationPrompt(
      {
        atomTitle: "Single print() call",
        atomFolder: "Programación/_atomic/2.1 Python/Phase 01/A01",
        area: "2.1 Python",
        language: "python",
        branchOrder: 1,
        errors: [{ id: "err_1", category: "implementation", description: "missed newline", repeatCount: 1 }],
      },
      "agent",
    );
    expect(remPrompt).toContain("DO NOT OUTPUT RAW JSON");
    expect(remPrompt).not.toContain("OR return ONLY the JSON object");
    expect(remPrompt).toContain("235 characters");

    const masteryPrompt = buildPurpleMasteryPrompt(
      {
        atomTitle: "Single print() call",
        atomFolder: "Programación/_atomic/2.1 Python/Phase 01/A01",
        area: "2.1 Python",
        phaseTitle: "Phase 01",
        language: "python",
        chapterTopics: ["Single print() call"],
      },
      "agent",
    );
    expect(masteryPrompt).toContain("DO NOT OUTPUT RAW JSON");
    expect(masteryPrompt).not.toContain("OR return ONLY the JSON object");
  });
});
