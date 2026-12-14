/**
 * Deterministic local grader for fixed-output exercises (e.g. `trace` output prediction).
 * Exact, instant, offline, and zero AI calls — AI is reserved only for open-ended exercises.
 */

import type { ExerciseNote } from "./exerciseNote.js";
import type { GradeResult } from "./grading.js";

function stripOuterFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```[^\n]*\n([\s\S]*?)\n?```$/);
  return fenced ? fenced[1]! : trimmed;
}

function normalizeOutput(raw: string): string {
  return stripOuterFence(raw)
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

/**
 * Extracts a deterministic expected output string from an exercise's `solution` or `mastery_signal`.
 * Returns `null` if no unambiguous expected output is present.
 */
export function extractExpectedOutput(ex: Pick<ExerciseNote, "solution" | "mastery_signal">): string | null {
  const sources = [ex.solution || "", ex.mastery_signal || ""];
  for (const src of sources) {
    const trimmed = src.trim();
    if (!trimmed) continue;
    const textFence = trimmed.match(/```(?:text|txt|output|console)?[ \t]*\n([\s\S]*?)```/i);
    if (textFence && textFence[1] !== undefined) {
      const norm = normalizeOutput(textFence[1]);
      if (norm.length > 0) return norm;
    }
    // Plain non-fenced solution (no markdown headings)
    if (!trimmed.includes("```") && !/^#/m.test(trimmed)) {
      const norm = normalizeOutput(trimmed);
      if (norm.length > 0) return norm;
    }
  }
  return null;
}

/**
 * Grades a `trace` / fixed-output answer deterministically against the expected output.
 * Returns `null` if the exercise does not have a deterministic expected output (falls back to AI).
 */
export function gradeExactOutput(ex: Pick<ExerciseNote, "solution" | "mastery_signal" | "rubric">, answer: string): GradeResult | null {
  const expected = extractExpectedOutput(ex);
  if (expected === null) return null;

  const actual = normalizeOutput(answer);
  const rubricCount = Math.max(1, ex.rubric?.length ?? 1);

  if (actual === expected) {
    return {
      score: 100,
      verdict: "correct",
      rubric: Array(rubricCount).fill(true),
      errors: [],
      feedback: "Exact match! Your predicted output matches the expected terminal output line for line (graded locally, no AI needed).",
      next_step: "Continue to the next exercise.",
      example: expected,
    };
  }

  const expLines = expected.split("\n");
  const actLines = actual ? actual.split("\n") : [];
  const totalLines = Math.max(expLines.length, actLines.length);
  let matchedLines = 0;
  let firstDiffLine = 1;
  let foundDiff = false;

  for (let i = 0; i < totalLines; i++) {
    if (expLines[i] === actLines[i]) {
      matchedLines += 1;
    } else if (!foundDiff) {
      firstDiffLine = i + 1;
      foundDiff = true;
    }
  }

  const ratio = totalLines > 0 ? matchedLines / totalLines : 0;
  const score = Math.min(85, Math.round(ratio * 100));
  const verdict: GradeResult["verdict"] = matchedLines > 0 ? "partial" : "incorrect";
  const passedRubric = Math.min(rubricCount - 1, Math.floor(ratio * rubricCount));
  const rubric = Array.from({ length: rubricCount }, (_, i) => i < passedRubric);

  const lineCountDiff =
    actLines.length !== expLines.length
      ? ` Expected ${expLines.length} line${expLines.length === 1 ? "" : "s"}, got ${actLines.length}.`
      : "";
  const actualLineEvidence = actLines[firstDiffLine - 1] ?? "(missing line)";

  return {
    score,
    verdict,
    rubric,
    errors: [
      {
        category: "logical",
        anchor: "",
        description: `Predicted output differs from the expected output starting at line ${firstDiffLine}.${lineCountDiff}`,
        evidence: actualLineEvidence,
        fix: `Re-trace the code top to bottom and check the exact text, spacing, and capitalization on line ${firstDiffLine}.`,
      },
    ],
    feedback: `Not quite yet (${score}/100). Your predicted output differs starting at line ${firstDiffLine}.${lineCountDiff} Check exact spelling, capitalization, and line order without adding extra quotes.`,
    next_step: `Trace line ${firstDiffLine} of the code again and update your predicted output to reach 100/100.`,
    example: "",
  };
}
