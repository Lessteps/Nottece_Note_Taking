import { describe, expect, it } from "vitest";
import { LOGIC_R0_BANK } from "./logicGymBank";
import { runLogicContentGate } from "./logicGymRunner";

describe("LOGIC_R0_BANK — Deterministic JS/TS Content Gate", () => {
  it("contains 9 R0 exercises across 3 logic skills", () => {
    expect(LOGIC_R0_BANK.length).toBe(9);
    const skills = new Set(LOGIC_R0_BANK.map((e) => e.skillIds[0]));
    expect(skills.size).toBe(3);
  });

  it("every exercise passes the real JS/TS Content Gate (ref passes, buggy fails, anti-hardcoding)", async () => {
    for (const ex of LOGIC_R0_BANK) {
      const report = await runLogicContentGate(ex);
      expect(report.passed, `${ex.id}: ${report.errorLog ?? "ok"}`).toBe(true);
      expect(report.referencePassedAll).toBe(true);
      expect(report.buggyFailedAtLeastOne).toBe(true);
      expect(report.hardcodedVisibleRejected).toBe(true);
    }
  });
});
