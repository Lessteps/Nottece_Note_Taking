import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PracticeAttemptStore } from "../practice/attempts";
import type { ExerciseNote } from "../practice/exerciseNote";
import { exportAtomicPortfolio, buildPortfolioSetupPrompt } from "./portfolioExport";
import type { AtomicScanResult } from "./atomicTypes";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe("exportAtomicPortfolio", () => {
  it("exports progress.json, README.md, code solutions, and open-ended explanations", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-portfolio-"));
    tempDirs.push(root);

    const store = new PracticeAttemptStore(root);
    const codeEx = {
      note_id: "ej_code_1",
      title: "Webhook Banner",
      mode: "implement",
      discipline: "python",
      skill: "",
      subject: "programming",
      difficulty: 1,
      statement: "Print banner",
    } as unknown as ExerciseNote;
    const openEx = {
      note_id: "ej_open_1",
      title: "Explain print separator",
      mode: "pg_true_false",
      discipline: "python",
      skill: "",
      subject: "programming",
      difficulty: 1,
      statement: "Explain spacing",
    } as unknown as ExerciseNote;

    store.record(codeEx, "Programación/_atomic/a01/ej_code_1.md", {
      answer: 'print("Webhook ready")',
      hints_used: 0,
      seconds: 30,
      solution_seen: false,
      transport: "local",
      quality: 5,
      result: {
        score: 100,
        verdict: "correct",
        rubric: [true],
        errors: [],
        feedback: "Perfect!",
        next_step: "",
        example: "",
      },
    });
    store.record(openEx, "Programación/_atomic/a01/ej_open_1.md", {
      answer: "1. False\n2. print() adds one default space between arguments on top of the trailing space inside the string.",
      hints_used: 0,
      seconds: 45,
      solution_seen: false,
      transport: "bridge",
      quality: 5,
      result: {
        score: 100,
        verdict: "correct",
        rubric: [true, true],
        errors: [],
        feedback: "Clear explanation!",
        next_step: "",
        example: "",
      },
    });

    const scan: AtomicScanResult = {
      unresolvedErrors: [],
      gamification: {
        streakDays: 4,
        streakFreezes: 0,
        maxFreezes: 2,
        activeToday: true,
        weekDays: [],
        dailyXp: 70,
        dailyGoalXp: 50,
        dailyGoalPct: 100,
        weeklyActiveDays: 4,
        weeklyXp: 210,
        weeklyGoalXp: 300,
        totalXp: 270,
        level: 2,
        xpIntoLevel: 120,
        xpForNextLevel: 175,
        levelPct: 69,
        masteredAtoms: 1,
        purpleMasteredAtoms: 1,
        masteredRemediations: 1,
        perks: [],
        achievements: [],
      },
      areas: [
        {
          space: "Programación",
          area: "2.1 Python",
          totalAtoms: 1,
          masteredAtoms: 1,
          unresolvedErrors: 0,
          phases: [
            {
              id: "p01",
              order: 1,
              title: "Phase 01",
              folder: "Programación/_atomic/2.1 Python/Phase 01",
              area: "2.1 Python",
              space: "Programación",
              gate: "mastered",
              masteredAtoms: 1,
              totalAtoms: 1,
              unresolvedErrors: 0,
              atoms: [
                {
                  id: "a01",
                  order: 1,
                  title: "print()",
                  folder: "Programación/_atomic/2.1 Python/Phase 01/A01",
                  atomFile: "Programación/_atomic/2.1 Python/Phase 01/A01/atom.md",
                  phaseId: "p01",
                  area: "2.1 Python",
                  space: "Programación",
                  language: "python",
                  concept: "c",
                  exampleCode: "print(1)",
                  exampleLang: "python",
                  exampleOutput: "1",
                  exampleExplanation: "e",
                  pitfall: "",
                  prerequisites: [],
                  gate: "mastered",
                  masteredCount: 2,
                  totalExercises: 2,
                  unresolvedErrors: 0,
                  totalSeconds: 75,
                  totalAttempts: 2,
                  purpleMastered: true,
                  exercises: [
                    {
                      rel: "Programación/_atomic/a01/ej_code_1.md",
                      noteId: "ej_code_1",
                      title: "Webhook Banner",
                      mode: "implement",
                      discipline: "python",
                      difficulty: 1,
                      bestScore: 100,
                      mastered: true,
                      attempts: 1,
                      unresolvedErrors: 0,
                    },
                    {
                      rel: "Programación/_atomic/a01/ej_open_1.md",
                      noteId: "ej_open_1",
                      title: "Explain print separator",
                      mode: "pg_true_false",
                      discipline: "python",
                      difficulty: 1,
                      bestScore: 100,
                      mastered: true,
                      attempts: 1,
                      unresolvedErrors: 0,
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const out = exportAtomicPortfolio(root, scan);
    expect(out.exportedFiles).toBe(4); // progress.json + README.md + 1 .py + 1 .md explanation
    expect(fs.existsSync(path.join(root, "_portfolio", "data", "progress.json"))).toBe(true);
    expect(fs.existsSync(path.join(root, "_portfolio", "README.md"))).toBe(true);
    expect(fs.existsSync(path.join(root, "_portfolio", "solutions", "2.1 Python", "A01-print()", "Webhook Banner.py"))).toBe(true);
    expect(fs.existsSync(path.join(root, "_portfolio", "solutions", "2.1 Python", "A01-print()", "Explain print separator.md"))).toBe(true);

    const prompt = buildPortfolioSetupPrompt(root);
    expect(prompt).toContain("progress.json");
    expect(prompt).toContain("GitHub Pages");
  });
});
