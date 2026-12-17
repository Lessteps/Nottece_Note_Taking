import { describe, expect, it } from "vitest";
import { ALL_AREAS_STARTER_BANK } from "./allAreasGymBank";
import { runPatternContentGate } from "./allAreasGymRunner";

describe("ALL_AREAS_STARTER_BANK — Frontend, Backend & Tooling Content Gate", () => {
  it("provides starter R0 exercises for frontend, backend and tooling", () => {
    const cats = new Set(ALL_AREAS_STARTER_BANK.map((e) => e.categoryId));
    expect(cats.has("frontend")).toBe(true);
    expect(cats.has("backend")).toBe(true);
    expect(cats.has("tooling")).toBe(true);
  });

  it("every starter exercise passes the deterministic Content Gate", async () => {
    for (const ex of ALL_AREAS_STARTER_BANK) {
      const report = await runPatternContentGate(ex);
      expect(report.passed, `${ex.id}: ${report.errorLog ?? "ok"}`).toBe(true);
    }
  });
});
