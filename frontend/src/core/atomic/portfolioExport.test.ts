import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PracticeAttemptStore } from "../practice/attempts";
import type { ExerciseNote } from "../practice/exerciseNote";
import {
  buildPortfolioSetupPrompt,
  exportAtomicPortfolio,
  extFor,
  sanitizePublicText,
} from "./portfolioExport";
import type { AtomicScanResult, AtomicUnit } from "./atomicTypes";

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

function makeExNote(partial: Partial<ExerciseNote> & { note_id: string; title: string; mode: string }): ExerciseNote {
  return {
    discipline: "python",
    skill: "",
    subject: "programming",
    difficulty: 1,
    statement: "Task statement",
    ...partial,
  } as unknown as ExerciseNote;
}

function makeBaseScan(atoms: AtomicUnit[], area = "2.1 Python"): AtomicScanResult {
  return {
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
      masteredAtoms: atoms.filter((a) => a.gate === "mastered").length,
      purpleMasteredAtoms: atoms.filter((a) => a.purpleMastered).length,
      masteredRemediations: 1,
      perks: [],
      achievements: [],
    },
    areas: [
      {
        space: "Programación",
        area,
        totalAtoms: atoms.length,
        masteredAtoms: atoms.filter((a) => a.gate === "mastered").length,
        unresolvedErrors: 0,
        phases: [
          {
            id: "p01",
            order: 1,
            title: "Phase 01",
            folder: `Programación/_atomic/${area}/Phase 01`,
            area,
            space: "Programación",
            gate: "mastered",
            masteredAtoms: atoms.filter((a) => a.gate === "mastered").length,
            totalAtoms: atoms.length,
            unresolvedErrors: 0,
            atoms,
          },
        ],
      },
    ],
  };
}

describe("extFor", () => {
  it("maps conceptual/open modes to .md regardless of language", () => {
    for (const mode of ["pg_true_false", "pg_quiz", "pg_compare", "pg_classify", "explain", "find_error", "review", "trace"]) {
      expect(extFor(mode, "python")).toBe("md");
      expect(extFor(mode, "sql")).toBe("md");
    }
  });

  it("maps procedural modes and languages accurately", () => {
    expect(extFor("implement", "python")).toBe("py");
    expect(extFor("implement", "javascript")).toBe("js");
    expect(extFor("implement", "typescript")).toBe("ts");
    expect(extFor("implement", "html")).toBe("html");
    expect(extFor("implement", "css")).toBe("css");
    expect(extFor("implement", "shell")).toBe("sh");
    expect(extFor("commands", "text")).toBe("sh");
    expect(extFor("query", "python")).toBe("sql");
    expect(extFor("implement", "http")).toBe("http");
    expect(extFor("implement", "text")).toBe("md");
  });
});

describe("sanitizePublicText", () => {
  it("redacts local paths, API secrets, and personal emails while keeping example.com", () => {
    const raw = [
      "Path: C:\\Users\\less\\projects\\secret\\app.py",
      "Mac: /Users/alice/private/key.pem",
      "Key: sk-1234567890abcdef1234567890",
      "Token: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",
      "Personal: real.person@gmail.com",
      "Sample: demo@example.com",
    ].join("\n");
    const clean = sanitizePublicText(raw);
    expect(clean).not.toContain("C:\\Users\\less");
    expect(clean).not.toContain("/Users/alice");
    expect(clean).not.toContain("sk-1234567890");
    expect(clean).not.toContain("eyJhbGciOi");
    expect(clean).not.toContain("real.person@gmail.com");
    expect(clean).toContain("<local-path>");
    expect(clean).toContain("<redacted-secret>");
    expect(clean).toContain("<redacted-token>");
    expect(clean).toContain("<redacted-email>");
    expect(clean).toContain("demo@example.com");
  });
});

describe("exportAtomicPortfolio", () => {
  it("exports progress.json, index.html, .nojekyll, README.md, code with statement context, and open explanations", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-portfolio-"));
    tempDirs.push(root);

    // Create exercise source files so statement extraction is tested
    const exDir = path.join(root, "Programación", "_atomic", "a01");
    fs.mkdirSync(exDir, { recursive: true });
    fs.writeFileSync(
      path.join(exDir, "ej_code_1.md"),
      "# Webhook Banner\n\n## Statement\nPrint a single-line webhook ready message.\n\n## Rubric\n- [ ] Exact match\n",
      "utf-8",
    );
    fs.writeFileSync(
      path.join(exDir, "ej_open_1.md"),
      "# Compare UX vs UI\n\n## Statement\nExplain how UX differs from UI.\n",
      "utf-8",
    );

    const store = new PracticeAttemptStore(root);
    const codeEx = makeExNote({ note_id: "ej_code_1", title: "Webhook Banner", mode: "implement" });
    const openEx = makeExNote({ note_id: "ej_open_1", title: "Compare UX vs UI", mode: "pg_compare" });
    const lowEx = makeExNote({ note_id: "ej_low_1", title: "Incomplete Draft", mode: "implement" });
    const purpleEx = makeExNote({ note_id: "ej_purple_1", title: "Production Webhook CLI", mode: "implement" });

    const pass = (answer: string, score = 100) => ({
      answer,
      hints_used: 0,
      seconds: 30,
      solution_seen: false,
      transport: "local" as const,
      quality: 5,
      result: {
        score,
        verdict: score === 100 ? ("correct" as const) : ("partial" as const),
        rubric: [score === 100],
        errors: [],
        feedback: score === 100 ? "Perfect!" : "Almost",
        next_step: "",
        example: "",
      },
    });

    store.record(codeEx, "Programación/_atomic/a01/ej_code_1.md", pass('print("Webhook ready")'));
    store.record(openEx, "Programación/_atomic/a01/ej_open_1.md", pass("UI is controls; UX is end-to-end goal completion."));
    store.record(lowEx, "Programación/_atomic/a01/ej_low_1.md", pass('print("draft")', 85));
    store.record(purpleEx, "Programación/_atomic/a01/ej_purple_1.md", pass('print("Purple mastery ok")'));

    const atom: AtomicUnit = {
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
      totalExercises: 3,
      unresolvedErrors: 0,
      totalSeconds: 75,
      totalAttempts: 3,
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
          title: "Compare UX vs UI",
          mode: "pg_compare",
          discipline: "python",
          difficulty: 1,
          bestScore: 100,
          mastered: true,
          attempts: 1,
          unresolvedErrors: 0,
        },
        {
          rel: "Programación/_atomic/a01/ej_low_1.md",
          noteId: "ej_low_1",
          title: "Incomplete Draft",
          mode: "implement",
          discipline: "python",
          difficulty: 1,
          bestScore: 85,
          mastered: false,
          attempts: 1,
          unresolvedErrors: 0,
        },
      ],
      masteryUnit: {
        id: "a01-mastery",
        order: 1,
        title: "Purple Challenge",
        folder: "Programación/_atomic/2.1 Python/Phase 01/A01/_mastery",
        atomFile: "Programación/_atomic/2.1 Python/Phase 01/A01/_mastery/atom.md",
        phaseId: "p01",
        area: "2.1 Python",
        space: "Programación",
        language: "python",
        concept: "",
        exampleCode: "",
        exampleLang: "python",
        exampleOutput: "",
        exampleExplanation: "",
        pitfall: "",
        prerequisites: [],
        gate: "mastered",
        masteredCount: 1,
        totalExercises: 1,
        unresolvedErrors: 0,
        isMasteryChallenge: true,
        exercises: [
          {
            rel: "Programación/_atomic/a01/ej_purple_1.md",
            noteId: "ej_purple_1",
            title: "Production Webhook CLI",
            mode: "implement",
            discipline: "python",
            difficulty: 3,
            bestScore: 100,
            mastered: true,
            attempts: 1,
            unresolvedErrors: 0,
          },
        ],
      },
    };

    // Plant a stale orphan file to verify solutions/ cleanup
    const orphanPath = path.join(root, "_portfolio", "solutions", "old-area", "stale.py");
    fs.mkdirSync(path.dirname(orphanPath), { recursive: true });
    fs.writeFileSync(orphanPath, "# stale", "utf-8");

    const out = exportAtomicPortfolio(root, makeBaseScan([atom]));
    // 3 verified solutions (code + pg_compare md + purple_mastery py) + progress.json + index.html + .nojekyll + README.md = 7
    expect(out.exportedFiles).toBe(7);
    expect(fs.existsSync(orphanPath)).toBe(false);
    expect(fs.existsSync(path.join(root, "_portfolio", "data", "progress.json"))).toBe(true);
    expect(fs.existsSync(path.join(root, "_portfolio", "index.html"))).toBe(true);
    expect(fs.existsSync(path.join(root, "_portfolio", ".nojekyll"))).toBe(true);
    expect(fs.existsSync(path.join(root, "_portfolio", "README.md"))).toBe(true);

    const pyFile = path.join(root, "_portfolio", "solutions", "2-1-python", "a01-print", "webhook-banner.py");
    const mdFile = path.join(root, "_portfolio", "solutions", "2-1-python", "a01-print", "compare-ux-vs-ui.md");
    const purpleFile = path.join(root, "_portfolio", "solutions", "2-1-python", "a01-print", "purple_mastery-production-webhook-cli.py");

    expect(fs.existsSync(pyFile)).toBe(true);
    expect(fs.existsSync(mdFile)).toBe(true);
    expect(fs.existsSync(purpleFile)).toBe(true);

    expect(fs.readFileSync(pyFile, "utf-8")).toContain("Task: Print a single-line webhook ready message.");
    expect(fs.readFileSync(mdFile, "utf-8")).toContain("## Problem");

    // 85/100 draft must NOT be exposed in progress.json
    const lowSnap = out.snapshot.areas[0]!.phases[0]!.atoms[0]!.exercises.find((e) => e.noteId === "ej_low_1");
    expect(lowSnap?.answer).toBe("");
    expect(lowSnap?.solutionPath).toBe("");

    const prompt = buildPortfolioSetupPrompt(root);
    expect(prompt).toContain("progress.json");
    expect(prompt).toContain("index.html");
    expect(prompt).toContain("GitHub Pages");
  });

  it("supports custom targetDir and includeAreas filter", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-portfolio-vault-"));
    const customRepo = fs.mkdtempSync(path.join(os.tmpdir(), "nv-portfolio-public-"));
    tempDirs.push(root, customRepo);

    const scan = makeBaseScan([], "2.1 Python");
    scan.areas.push({
      space: "Programación",
      area: "Frontend UX & UI Design",
      totalAtoms: 0,
      masteredAtoms: 0,
      unresolvedErrors: 0,
      phases: [],
    });

    const out = exportAtomicPortfolio(root, scan, {
      targetDir: customRepo,
      includeAreas: ["Frontend UX & UI Design"],
    });
    expect(out.portfolioDir).toBe(path.resolve(customRepo));
    expect(out.snapshot.areas).toHaveLength(1);
    expect(out.snapshot.areas[0]!.area).toBe("Frontend UX & UI Design");
    expect(fs.existsSync(path.join(customRepo, "index.html"))).toBe(true);
    expect(fs.existsSync(path.join(customRepo, "data", "progress.json"))).toBe(true);
  });
});
