import { describe, expect, it } from "vitest";
import { extractExpectedOutput, gradeExactOutput } from "./exactOutputGrade";

describe("exactOutputGrade (deterministic local grading for fixed-output trace exercises)", () => {
  const sampleEx = {
    solution: "```text\nStep 1: connect\nStep 2: fetch\nStep 3: done\n```",
    mastery_signal: "",
    rubric: ["Outputs Step 1: connect", "Outputs Step 2: fetch", "Outputs Step 3: done"],
  };

  it("extracts expected output from fenced text block", () => {
    expect(extractExpectedOutput(sampleEx)).toBe("Step 1: connect\nStep 2: fetch\nStep 3: done");
  });

  it("awards instant 100/100 on exact match (ignoring trailing spaces and CRLF)", () => {
    const res = gradeExactOutput(sampleEx, "Step 1: connect  \r\nStep 2: fetch\r\nStep 3: done\n")!;
    expect(res.score).toBe(100);
    expect(res.verdict).toBe("correct");
    expect(res.rubric).toEqual([true, true, true]);
    expect(res.errors).toHaveLength(0);
  });

  it("scores strictly below 100 and identifies the first differing line without leaking the solution", () => {
    const res = gradeExactOutput(sampleEx, "Step 1: connect\nStep 2: wrong\nStep 3: done")!;
    expect(res.score).toBeLessThan(100);
    expect(res.verdict).toBe("partial");
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]!.description).toContain("line 2");
    expect(res.example).toBe("");
  });
});
