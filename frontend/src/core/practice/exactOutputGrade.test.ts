import { describe, expect, it } from "vitest";
import { ExerciseNote } from "./exerciseNote";
import { extractExpectedOutput, gradeCodeByOutput, gradeExactOutput, isLocallyGradable } from "./exactOutputGrade";

describe("exactOutputGrade (deterministic local grading for fixed-output trace & code exercises)", () => {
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

  it("grades fixed-output implement exercises locally via runner stdout without AI", async () => {
    const implEx = new ExerciseNote({
      subject: "programming",
      discipline: "python",
      code_lang: "python",
      mode: "implement",
      statement: "Print:\n```text\nWebhook listener ready\nWaiting for events\n```",
      solution: '```python\nprint("Webhook listener ready")\nprint("Waiting for events")\n```',
      rubric: ["Prints line 1", "Prints line 2"],
    });
    expect(isLocallyGradable(implEx)).toBe(true);

    const pass = await gradeCodeByOutput(implEx, 'print("Webhook listener ready")\nprint("Waiting for events")', async () => ({
      ok: true,
      stdout: "Webhook listener ready\nWaiting for events\n",
      stderr: "",
      exit_code: 0,
      ms: 20,
      timed_out: false,
      truncated: false,
      runtime: "python",
    }));
    expect(pass?.score).toBe(100);
    expect(pass?.verdict).toBe("correct");

    const fail = await gradeCodeByOutput(implEx, 'print("Web hook listener ready")\nprint("Waiting for events")', async () => ({
      ok: true,
      stdout: "Web hook listener ready\nWaiting for events\n",
      stderr: "",
      exit_code: 0,
      ms: 20,
      timed_out: false,
      truncated: false,
      runtime: "python",
    }));
    expect(fail?.score).toBeLessThan(100);
    expect(fail?.errors[0]!.description).toContain("line 1");
  });

  it("keeps open-ended pg_true_false and interactive input() exercises on AI grading", () => {
    const tfEx = new ExerciseNote({
      subject: "programming",
      discipline: "python",
      mode: "pg_true_false",
      statement: "True or False and justify.",
      solution: "False.",
    });
    expect(isLocallyGradable(tfEx)).toBe(false);

    const inputEx = new ExerciseNote({
      subject: "programming",
      discipline: "python",
      code_lang: "python",
      mode: "implement",
      statement: "Example:\n```text\nEnv: staging\n```",
      solution: '```python\nx = input("Env: ")\nprint(x)\n```',
    });
    expect(isLocallyGradable(inputEx)).toBe(false);
  });

  it("grades function-based exercises locally via frontmatter.test_code assertions", async () => {
    const ex = new ExerciseNote({
      subject: "programming",
      discipline: "python",
      code_lang: "python",
      mode: "implement",
      statement: "Write add_tax(amount).",
      solution: "def add_tax(a): return a * 1.1",
      rubric: ["Returns amount with 10% tax"],
      frontmatter: { test_code: "assert round(add_tax(100), 2) == 110.0" },
    });

    expect(isLocallyGradable(ex)).toBe(true);
    const pass = await gradeCodeByOutput(ex, "def add_tax(a): return a * 1.1", async () => ({
      ok: true,
      exit_code: 0,
      stdout: "",
      stderr: "",
      timed_out: false,
      ms: 12,
      truncated: false,
      runtime: "python",
    }));
    expect(pass?.score).toBe(100);
    expect(pass?.verdict).toBe("correct");

    const fail = await gradeCodeByOutput(ex, "def add_tax(a): return a", async () => ({
      ok: false,
      exit_code: 1,
      stdout: "",
      stderr: "AssertionError: expected 110.0",
      timed_out: false,
      ms: 12,
      truncated: false,
      runtime: "python",
    }));
    expect(fail?.score).toBe(40);
    expect(fail?.errors[0]?.category).toBe("logical");
  });
});
