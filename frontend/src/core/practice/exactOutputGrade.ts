/**
 * Deterministic local grader for fixed-output exercises:
 * 1. `trace`: compares learner's predicted text directly against expected output.
 * 2. `implement` / `cloze` / `debug` with fixed expected output: runs learner code locally via `runCode`,
 *    checks exit_code === 0 and exact stdout match against expected output.
 * Exact, instant, offline, and zero AI calls — AI is reserved strictly for open-ended exercises.
 */

import { runCode } from "../codeDebugger.js";
import type { ExerciseNote } from "./exerciseNote.js";
import type { GradeResult } from "./grading.js";

const CODE_OUTPUT_MODES = new Set(["implement", "cloze", "debug", "refactor"]);
const RUNNABLE_DISCIPLINES = new Set(["python", "javascript", "typescript", "node", "bash", "sh"]);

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

function extractTextFence(src: string): string | null {
  const trimmed = (src || "").trim();
  if (!trimmed) return null;
  const textFence = trimmed.match(/```(?:text|txt|output|console)[ \t]*\n([\s\S]*?)```/i);
  if (textFence && textFence[1] !== undefined) {
    const norm = normalizeOutput(textFence[1]);
    if (norm.length > 0) return norm;
  }
  return null;
}

/**
 * Extracts a deterministic expected output string from an exercise.
 * - For `trace`: checks `solution` and `mastery_signal` (fenced or plain).
 * - For code modes (`implement`, `cloze`, `debug`): checks `mastery_signal`, `solution`, and `statement` for a ```text block.
 */
export function extractExpectedOutput(
  ex: Pick<ExerciseNote, "solution" | "mastery_signal"> & Partial<Pick<ExerciseNote, "statement" | "mode">>,
): string | null {
  const mode = String(ex.mode || "trace").toLowerCase();

  if (mode === "trace") {
    const sources = [ex.solution || "", ex.mastery_signal || ""];
    for (const src of sources) {
      const trimmed = src.trim();
      if (!trimmed) continue;
      const fenced = trimmed.match(/```(?:text|txt|output|console)?[ \t]*\n([\s\S]*?)```/i);
      if (fenced && fenced[1] !== undefined) {
        const norm = normalizeOutput(fenced[1]);
        if (norm.length > 0) return norm;
      }
      if (!trimmed.includes("```") && !/^#/m.test(trimmed)) {
        const norm = normalizeOutput(trimmed);
        if (norm.length > 0) return norm;
      }
    }
    return null;
  }

  // Code modes: require an explicit ```text / ```output / ```console block in mastery_signal, solution, or statement
  for (const src of [ex.mastery_signal || "", ex.solution || "", ex.statement || ""]) {
    const found = extractTextFence(src);
    if (found !== null) return found;
  }
  return null;
}

export function extractTestStdin(ex: Pick<ExerciseNote, "frontmatter">): string | null {
  const raw = ex.frontmatter?.test_stdin ?? ex.frontmatter?.stdin;
  if (typeof raw === "string") return raw.replace(/\\n/g, "\n");
  if (Array.isArray(raw)) return raw.map((x) => String(x)).join("\n");
  return null;
}

/**
 * Extracts local unit test assertions (Python `assert ...` or JS/TS `assert(...)`)
 * from `frontmatter.test_code` or a `## Tests` fenced code block in the exercise body.
 */
export function extractUnitTestCode(
  ex: Partial<Pick<ExerciseNote, "frontmatter" | "statement" | "solution">> & { raw?: string },
): string | null {
  const fmTest = ex.frontmatter?.test_code;
  if (typeof fmTest === "string" && fmTest.trim()) return stripOuterFence(fmTest);
  for (const src of [String(ex.raw || ""), String(ex.solution || ""), String(ex.statement || "")]) {
    if (!src) continue;
    const sec = src.match(/(?:^|\n)##\s+(?:Tests|Unit Tests)\s*\n([\s\S]*?)(?=\n##\s+|$)/i);
    if (!sec || !sec[1]) continue;
    const fence = sec[1].match(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/);
    if (fence && fence[1]?.trim()) return fence[1].trim();
  }
  return null;
}

/**
 * Returns true when an exercise can be graded 100% locally without AI.
 * Used both by `practice_load` (to hide AI grading buttons) and `practice_grade`.
 */
export function isLocallyGradable(ex: ExerciseNote): boolean {
  if (ex.mode === "ls_dictation" && Boolean((ex.audio_text || "").trim())) return true;
  if (ex.mode === "project_structure" || (ex.subject === "programming" && ex.mode === "commands")) return true;
  if (ex.mode === "trace") return extractExpectedOutput(ex) !== null;

  if (ex.subject === "programming" && CODE_OUTPUT_MODES.has(ex.mode)) {
    const lang = String(ex.code_lang || ex.discipline || "").toLowerCase();
    if (!RUNNABLE_DISCIPLINES.has(lang)) return false;
    // Local unit tests (`## Tests` or `test_code`) allow instant grading of functions & edge cases
    if (extractUnitTestCode(ex) !== null) return true;
    if (extractExpectedOutput(ex) === null) return false;
    // Interactive input() exercises require explicit `test_stdin` in frontmatter to grade deterministically
    const usesInput = /\binput\s*\(/.test(ex.solution || "");
    if (usesInput && extractTestStdin(ex) === null) return false;
    return true;
  }
  return false;
}

function buildOutputComparisonResult(
  expected: string,
  actualRaw: string,
  rubricCount: number,
  kind: "trace" | "code",
): GradeResult {
  const actual = normalizeOutput(actualRaw);

  if (actual === expected) {
    return {
      score: 100,
      verdict: "correct",
      rubric: Array(rubricCount).fill(true),
      errors: [],
      feedback:
        kind === "code"
          ? "Exact match (100/100)! Your code ran with exit code 0 and produced the exact expected output."
          : "Exact match (100/100)! Your predicted output matches the expected terminal output line for line.",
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
  const expectedLineHint = expLines[firstDiffLine - 1] ?? "(no line expected)";

  return {
    score,
    verdict,
    rubric,
    errors: [
      {
        category: kind === "code" ? "implementation" : "logical",
        anchor: "",
        description: `Output differs from the expected result starting at line ${firstDiffLine}.${lineCountDiff}`,
        evidence: actualLineEvidence,
        fix: `Check exact spelling, spacing, and capitalization on line ${firstDiffLine} (got "${actualLineEvidence}", expected "${expectedLineHint}").`,
      },
    ],
    feedback: `Not quite yet (${score}/100). Your output differs starting at line ${firstDiffLine}: got "${actualLineEvidence}" instead of "${expectedLineHint}".${lineCountDiff}`,
    next_step: `Fix line ${firstDiffLine} so your output matches character for character, then check again to reach 100/100.`,
    example: "",
  };
}

/**
 * Grades a `trace` / fixed-output answer deterministically against the expected output.
 */
export function gradeExactOutput(
  ex: Pick<ExerciseNote, "solution" | "mastery_signal" | "rubric"> & Partial<Pick<ExerciseNote, "statement" | "mode">>,
  answer: string,
): GradeResult | null {
  const expected = extractExpectedOutput(ex);
  if (expected === null) return null;
  return buildOutputComparisonResult(expected, answer, Math.max(1, ex.rubric?.length ?? 1), "trace");
}

/**
 * Runs the learner's code locally via `runCode` and compares stdout against the expected output.
 * Returns `null` if the exercise is not locally gradable (falls back to AI).
 */
export async function gradeCodeByOutput(
  ex: ExerciseNote,
  code: string,
  runner: typeof runCode = runCode,
): Promise<GradeResult | null> {
  if (!isLocallyGradable(ex) || !CODE_OUTPUT_MODES.has(ex.mode)) return null;
  const lang = String(ex.code_lang || ex.discipline || "python").toLowerCase();
  const stdin = extractTestStdin(ex) ?? "";
  const rubricCount = Math.max(1, ex.rubric?.length ?? 1);
  const unitTests = extractUnitTestCode(ex);

  // Path 1: Multi-case local unit tests (`## Tests` or `frontmatter.test_code`)
  if (unitTests) {
    const combined = `${code}\n\n${unitTests}\n`;
    const outcome = await runner(lang, combined, { stdin });
    if (outcome.ok && (outcome.exit_code ?? 0) === 0) {
      return {
        score: 100,
        verdict: "correct",
        rubric: Array(rubricCount).fill(true),
        errors: [],
        feedback: "All local unit tests passed (100/100)! Your solution handles every required case cleanly.",
        next_step: "Continue to the next exercise.",
        example: "",
      };
    }
    const errText = (outcome.stderr || outcome.stdout || "One or more unit tests failed.").trim().slice(0, 360);
    const lastLine = errText.split("\n").filter(Boolean).pop() || errText;
    const isSyntax = /SyntaxError|IndentationError/i.test(errText);
    const isAssert = /AssertionError|assert/i.test(errText);
    return {
      score: isSyntax ? 0 : 40,
      verdict: isSyntax ? "incorrect" : "partial",
      rubric: Array(rubricCount).fill(false),
      errors: [
        {
          category: isSyntax ? "syntax" : isAssert ? "logical" : "implementation",
          anchor: "",
          description: isAssert
            ? `Unit test assertion failed: ${lastLine}`
            : `Code failed during test execution (exit ${outcome.exit_code ?? 1}): ${lastLine}`,
          evidence: errText,
          fix: isAssert
            ? "Check the failing assertion and verify edge cases in your function/logic."
            : "Fix the runtime or syntax error reported above and re-run.",
        },
      ],
      feedback: `Not quite yet (${isSyntax ? 0 : 40}/100). ${isAssert ? "A unit test failed" : "Your code raised an error"}: ${lastLine}`,
      next_step: "Inspect the failing test/error above, fix your code, and click Check Answer again.",
      example: "",
    };
  }

  // Path 2: Deterministic exact stdout comparison
  const expected = extractExpectedOutput(ex);
  if (expected === null) return null;

  const outcome = await runner(lang, code, { stdin });
  if (!outcome.ok || (outcome.exit_code ?? 0) !== 0) {
    const errText = (outcome.stderr || "Code exited with a non-zero status.").trim().slice(0, 320);
    return {
      score: 0,
      verdict: "incorrect",
      rubric: Array(rubricCount).fill(false),
      errors: [
        {
          category: /SyntaxError|IndentationError/i.test(errText) ? "syntax" : "implementation",
          anchor: "",
          description: `Code failed to execute cleanly (exit ${outcome.exit_code ?? 1}): ${errText.split("\n").pop() || errText}`,
          evidence: errText,
          fix: "Fix the error reported by the runtime and run your code again until it exits with code 0.",
        },
      ],
      feedback: `Your code raised an error before producing the expected output (exit ${outcome.exit_code ?? 1}): ${errText}`,
      next_step: "Fix the runtime/syntax error shown above and test locally before checking again.",
      example: "",
    };
  }

  return buildOutputComparisonResult(expected, outcome.stdout || "", rubricCount, "code");
}
