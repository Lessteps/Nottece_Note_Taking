import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PracticeAttemptStore } from "../../core/practice/attempts";
import type { ExerciseNote } from "../../core/practice/exerciseNote";
import { StudyErrorManager } from "../../core/studyErrorManager";
import type { AppState } from "../appState";
import { atomicApi } from "./atomic";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const d = tempDirs.pop()!;
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

function makeApp(root: string): AppState {
  return {
    root,
    rel: (abs: string) => path.relative(root, abs).replace(/\\/g, "/"),
    resolve: (rel: string) => path.join(root, ...rel.split("/")),
  } as unknown as AppState;
}

function recordScore(root: string, noteId: string, rel: string, score: number) {
  const store = new PracticeAttemptStore(root);
  const ex = {
    note_id: noteId,
    title: noteId,
    mode: "implement",
    discipline: "python",
    skill: "",
    subject: "programming",
    difficulty: 1,
    statement: "s",
  } as unknown as ExerciseNote;
  store.record(ex, rel, {
    answer: 'print("ok")',
    hints_used: 0,
    seconds: 15,
    solution_seen: false,
    transport: "local",
    quality: score >= 100 ? 5 : 2,
    result: {
      score,
      verdict: score >= 100 ? "correct" : "partial",
      rubric: [score >= 100],
      errors: [],
      feedback: "",
      next_step: "",
      example: "",
    },
  });
}

describe("Atomic Purple Mastery vs Blue/Green Error Sub-Path transitions", () => {
  it("transitions Green -> Blue immediately when remediation hits 100/100, and keeps Purple permanent once mastered", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-purple-blue-"));
    tempDirs.push(root);
    const app = makeApp(root);
    const api = atomicApi(app);

    // 1. Create Phase 01 and Atom 01 with 1 exercise
    const phase = api.atomic_create_phase({ space: "Programación", area: "2.1 Python", title: "Basics", order: 1 });
    const atom = api.atomic_create_atom({
      space: "Programación",
      area: "2.1 Python",
      phaseFolder: phase.folder,
      title: "print()",
      order: 1,
      language: "python",
      concept: "print outputs text.",
      exampleCode: 'print("hi")',
      exampleOutput: "hi",
      exampleExplanation: "Prints hi.",
      starterExercise: {
        title: "Print hi",
        mode: "implement",
        discipline: "python",
        difficulty: 1,
        statement: "Print hi",
        hints: ["Use print"],
        solution: 'print("hi")',
        rubric: ["Prints hi"],
      },
    });

    const scan1 = api.atomic_scan({ space: "Programación" });
    const a1 = scan1.areas[0]!.phases[0]!.atoms[0]!;
    const ex1 = a1.exercises[0]!;

    // 2. Fail once (records error) then pass at 100/100 -> Completed WITH uncured error (Green state)
    const errMgr = new StudyErrorManager(root);
    const err = errMgr.recordError(
      "conceptual",
      "programming",
      "python",
      'print("hi ")',
      "Remove trailing space",
      "Trailing space inside string",
      ex1.rel,
      ex1.noteId,
    );
    recordScore(root, ex1.noteId, ex1.rel, 50);
    recordScore(root, ex1.noteId, ex1.rel, 100);

    const scanGreen = api.atomic_scan({ space: "Programación" });
    const aGreen = scanGreen.areas[0]!.phases[0]!.atoms[0]!;
    expect(aGreen.gate).toBe("mastered");
    expect(aGreen.unresolvedErrors).toBe(1);
    expect(aGreen.failedAttempts).toBe(1);
    expect(aGreen.purpleMastered).toBe(false);

    // 3. Create error remediation sub-path R01 via Web AI paste and master it -> IMMEDIATELY resolves error (Blue state!)
    const remJson = JSON.stringify({
      title: "Fix Trailing Space",
      concept: "No extra space inside quotes.",
      exampleCode: 'print("A:", "B")',
      exampleOutput: "A: B",
      exampleExplanation: "Comma adds one space.",
      pitfall: "Avoid trailing space.",
      exercises: [
        {
          title: "Clean print",
          mode: "implement",
          difficulty: 1,
          statement: "Print A: B",
          hints: ["No trailing space"],
          solution: 'print("A:", "B")',
          rubric: ["Prints A: B", "No double space"],
        },
      ],
    });
    await api.atomic_remediation_create({
      atomFolder: atom.folder,
      atomTitle: "print()",
      area: "2.1 Python",
      phaseId: aGreen.phaseId,
      language: "python",
      errorIds: [err.id],
      via: "paste",
      jsonText: remJson,
    });

    const scanWithRem = api.atomic_scan({ space: "Programación" });
    const remEx = scanWithRem.areas[0]!.phases[0]!.atoms[0]!.remediations![0]!.exercises[0]!;
    recordScore(root, remEx.noteId, remEx.rel, 100);

    // On the VERY FIRST scan after mastering R01, unresolvedErrors must drop to 0 immediately (Blue state!)
    const scanBlue = api.atomic_scan({ space: "Programación" });
    const aBlue = scanBlue.areas[0]!.phases[0]!.atoms[0]!;
    expect(aBlue.unresolvedErrors).toBe(0);
    expect(aBlue.nodeErrors).toHaveLength(0);
    expect(aBlue.remediations![0]!.gate).toBe("mastered");
    expect(aBlue.purpleMastered).toBe(false);

    // 4. Create Extensive Review & Practice (Purple Mastery) via Web AI paste and master it -> Purple state!
    const purpleJson = JSON.stringify({
      title: "Extensive print() Practice",
      concept: "Combine print() with phase skills.",
      exampleCode: 'print("ok")',
      exampleOutput: "ok",
      exampleExplanation: "Prints ok.",
      pitfall: "Check spacing.",
      exercises: [
        {
          title: "Extensive drill 1",
          mode: "implement",
          difficulty: 2,
          statement: "Print ok",
          hints: ["Use print"],
          solution: 'print("ok")',
          rubric: ["Prints ok", "Clean syntax"],
        },
      ],
    });
    await api.atomic_mastery_create({
      atomFolder: atom.folder,
      atomTitle: "print()",
      area: "2.1 Python",
      phaseId: aBlue.phaseId,
      phaseTitle: "Basics",
      language: "python",
      chapterTopics: ["print()"],
      via: "paste",
      jsonText: purpleJson,
    });

    const scanWithPurple = api.atomic_scan({ space: "Programación" });
    const mEx = scanWithPurple.areas[0]!.phases[0]!.atoms[0]!.masteryUnit!.exercises[0]!;
    recordScore(root, mEx.noteId, mEx.rel, 100);

    const scanPurple = api.atomic_scan({ space: "Programación" });
    const aPurple = scanPurple.areas[0]!.phases[0]!.atoms[0]!;
    expect(aPurple.purpleMastered).toBe(true);
    expect(aPurple.masteryUnit!.gate).toBe("mastered");
    // Verify purple_mastered: true was persisted to _mastery/atom.md so Purple is permanent
    const masteryMd = fs.readFileSync(path.join(root, aPurple.masteryUnit!.atomFile), "utf-8");
    expect(masteryMd).toContain("purple_mastered: true");

    // 5. Even if a new unmastered exercise is added later to _mastery/, Purple stays true permanently!
    const extraExPath = path.join(root, aPurple.masteryUnit!.folder, "Ejercicios", "implement", "ej_extra.md");
    fs.writeFileSync(extraExPath, "---\nid: ej_extra\ntitle: Extra\nmode: implement\ndiscipline: python\n---\n# Extra\n", "utf-8");
    const scanStillPurple = api.atomic_scan({ space: "Programación" });
    expect(scanStillPurple.areas[0]!.phases[0]!.atoms[0]!.purpleMastered).toBe(true);
  });
});
