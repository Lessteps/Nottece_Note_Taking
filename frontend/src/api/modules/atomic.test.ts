import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AppState } from "../appState";
import { atomicApi } from "./atomic";
import { PracticeAttemptStore } from "../../core/practice/attempts";
import { parseExercise } from "../../core/practice/exerciseNote";

const temps: string[] = [];
function makeVault(): AppState {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_atomic_test_"));
  temps.push(dir);
  fs.mkdirSync(path.join(dir, ".notevault"), { recursive: true });
  return new AppState(dir);
}

afterEach(() => {
  while (temps.length) {
    fs.rmSync(temps.pop()!, { recursive: true, force: true });
  }
});

describe("atomicApi (vault-backed scaffolding and 100/100 gating)", () => {
  it("creates phases, atoms, and exercises under _atomic/ and unlocks strictly at 100/100", () => {
    const app = makeVault();
    const api = atomicApi(app);

    const p1 = api.atomic_create_phase({ area: "2.1 Python", title: "First Output" });
    const p2 = api.atomic_create_phase({ area: "2.1 Python", title: "Variables" });
    expect(p1.order).toBe(1);
    expect(p2.order).toBe(2);

    const a1 = api.atomic_create_atom({
      area: "2.1 Python",
      phaseFolder: p1.folder,
      title: "Single print() call",
      language: "python",
      concept: "Display text with print().",
      exampleCode: 'print("Ready")',
      exampleOutput: "Ready",
      exampleExplanation: "Prints Ready.",
      starterExercise: {
        title: "Print Ready",
        mode: "implement",
        statement: "Print Ready.",
        solution: '```python\nprint("Ready")\n```',
        rubric: ["Prints Ready."],
      },
    });
    api.atomic_create_atom({
      area: "2.1 Python",
      phaseFolder: p2.folder,
      title: "Variable assignment",
      language: "python",
      concept: "Store values with =.",
      exampleCode: 'name = "app"\nprint(name)',
      exampleOutput: "app",
      exampleExplanation: "Prints app.",
      starterExercise: {
        title: "Store and print a name",
        mode: "implement",
        statement: "Store app and print it.",
        solution: '```python\nname = "app"\nprint(name)\n```',
        rubric: ["Stores and prints app."],
      },
    });

    // Initially Phase 1 is unlocked and Phase 2 is locked
    const scan1 = api.atomic_scan({ space: "Programación" });
    expect(scan1.areas).toHaveLength(1);
    const py = scan1.areas[0]!;
    expect(py.phases[0]!.gate).toBe("unlocked");
    expect(py.phases[1]!.gate).toBe("locked");

    // Score 80/100 on Atom 1 exercise -> Phase 2 stays locked
    const exAbs = app.resolve(a1.exerciseFile!);
    const exNote = parseExercise(fs.readFileSync(exAbs, "utf-8"), exAbs);
    const attempts = new PracticeAttemptStore(app.root);
    attempts.record(exNote, a1.exerciseFile!, {
      answer: 'print("ready")',
      hints_used: 0,
      seconds: 10,
      solution_seen: false,
      transport: "http",
      result: { score: 80, verdict: "partial", rubric: [false], errors: [], feedback: "Close", next_step: "Fix", example: "" },
      quality: 3,
    });

    const scan2 = api.atomic_scan({ space: "Programación" });
    expect(scan2.areas[0]!.phases[0]!.atoms[0]!.gate).toBe("unlocked");
    expect(scan2.areas[0]!.phases[1]!.gate).toBe("locked");

    // Score 100/100 on Atom 1 exercise -> Phase 1 mastered and Phase 2 unlocks!
    attempts.record(exNote, a1.exerciseFile!, {
      answer: 'print("Ready")',
      hints_used: 0,
      seconds: 15,
      solution_seen: false,
      transport: "http",
      result: { score: 100, verdict: "correct", rubric: [true], errors: [], feedback: "Great", next_step: "Next", example: "" },
      quality: 5,
    });

    const scan3 = api.atomic_scan({ space: "Programación" });
    expect(scan3.areas[0]!.phases[0]!.gate).toBe("mastered");
    expect(scan3.areas[0]!.phases[1]!.gate).toBe("unlocked");
    expect(scan3.areas[0]!.phases[1]!.atoms[0]!.gate).toBe("unlocked");
  });
});
