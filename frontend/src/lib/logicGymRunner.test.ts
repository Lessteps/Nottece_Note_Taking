import { describe, expect, it } from "vitest";
import { runLogicExerciseDeterministic } from "./logicGymRunner";
import type { ApprovedGymExercise } from "./skillGymV3";

function makeExercise(fnName = "solve", args: unknown[] = [[1, 2, 3]], expected: unknown = 6): ApprovedGymExercise {
  return {
    id: "test-logic-1",
    categoryId: "logic",
    subcategoryId: "logic.arrays",
    skillIds: ["logic.loops"],
    rank: "R0",
    engine: "js",
    title: "Sum array",
    statement: "Return the sum of numbers.",
    starterCode: "function solve(nums) { return 0; }",
    referenceSolution: "function solve(nums) { return nums.reduce((a, b) => a + b, 0); }",
    buggyVariant: "function solve(nums) { return 0; }",
    hints: [],
    datasets: [
      {
        id: "ds-1",
        visibility: "visible",
        label: "Visible",
        seedSql: JSON.stringify({ fnName, args, expected }),
        expectedQuery: "",
      },
    ],
    source: "curated",
    approvedAt: "2026-12-19T00:00:00.000Z",
  } as unknown as ApprovedGymExercise;
}

describe("logicGymRunner sandbox & validation", () => {
  it("runs valid JS and simple TS-annotated solutions", async () => {
    const ex = makeExercise("solve", [[2, 4, 6]], 12);
    const jsRes = await runLogicExerciseDeterministic(ex, "function solve(nums) { return nums.reduce((a, b) => a + b, 0); }");
    expect(jsRes.passed).toBe(true);

    const tsRes = await runLogicExerciseDeterministic(ex, "function solve(nums: number[]): number { return nums.reduce((a, b) => a + b, 0); }");
    expect(tsRes.passed).toBe(true);
  });

  it("rejects invalid fnName payloads without executing code", async () => {
    const ex = makeExercise("solve; process.exit(1)", [[]], 0);
    const res = await runLogicExerciseDeterministic(ex, "function solve() { return 0; }");
    expect(res.passed).toBe(false);
    expect(res.datasetResults[0]?.error).toMatch(/inválido/i);
  });

  it("terminates infinite loops with a timeout error", async () => {
    const ex = makeExercise("solve", [[]], 0);
    const res = await runLogicExerciseDeterministic(ex, "function solve() { while (true) {} }");
    expect(res.passed).toBe(false);
    expect(res.datasetResults[0]?.error).toMatch(/timed out/i);
  }, 10_000);

  it("isolates code from Node process and require", async () => {
    const ex = makeExercise("solve", [[]], "safe");
    const res = await runLogicExerciseDeterministic(
      ex,
      'function solve() { return typeof process === "undefined" && typeof require === "undefined" ? "safe" : "exposed"; }',
    );
    expect(res.passed).toBe(true);
  });
});
