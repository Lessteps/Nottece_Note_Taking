import { describe, expect, it } from "vitest";
import { computeAtomicGates, isExerciseMastered } from "./atomicGate";
import { parseAtomMarkdown } from "./atomicParser";
import { buildAtomMarkdown, buildAtomicExerciseMarkdown } from "./atomicScaffold";
import type { RawAtomicPhase } from "./atomicTypes";

const samplePhases = (): RawAtomicPhase[] => [
  {
    id: "p1",
    order: 1,
    title: "First Output",
    folder: "Programación/_atomic/2.1 Python/Phase 01 - First Output",
    area: "2.1 Python",
    space: "Programación",
    atoms: [
      {
        id: "a1",
        order: 1,
        title: "Single print() call",
        folder: "Programación/_atomic/2.1 Python/Phase 01 - First Output/A01 - Single print() call",
        atomFile: "Programación/_atomic/2.1 Python/Phase 01 - First Output/A01 - Single print() call/atom.md",
        phaseId: "p1",
        area: "2.1 Python",
        space: "Programación",
        language: "python",
        concept: "Use print() to output text.",
        exampleCode: 'print("OK")',
        exampleLang: "python",
        exampleOutput: "OK",
        exampleExplanation: "Outputs OK.",
        pitfall: "Forgetting quotes.",
        prerequisites: [],
        exercises: [
          { rel: "e1.md", noteId: "e1", title: "Ex 1", mode: "implement", discipline: "python", difficulty: 1 },
          { rel: "e2.md", noteId: "e2", title: "Ex 2", mode: "trace", discipline: "python", difficulty: 1 },
        ],
      },
      {
        id: "a2",
        order: 2,
        title: "Comma-separated print()",
        folder: "Programación/_atomic/2.1 Python/Phase 01 - First Output/A02 - Comma-separated print()",
        atomFile: "Programación/_atomic/2.1 Python/Phase 01 - First Output/A02 - Comma-separated print()/atom.md",
        phaseId: "p1",
        area: "2.1 Python",
        space: "Programación",
        language: "python",
        concept: "Commas insert a space.",
        exampleCode: 'print("A:", "1")',
        exampleLang: "python",
        exampleOutput: "A: 1",
        exampleExplanation: "Single space inserted.",
        pitfall: "Trailing space creates double space.",
        prerequisites: ["a1"],
        exercises: [
          { rel: "e3.md", noteId: "e3", title: "Ex 3", mode: "implement", discipline: "python", difficulty: 1 },
        ],
      },
    ],
  },
  {
    id: "p2",
    order: 2,
    title: "Variables",
    folder: "Programación/_atomic/2.1 Python/Phase 02 - Variables",
    area: "2.1 Python",
    space: "Programación",
    atoms: [
      {
        id: "a3",
        order: 1,
        title: "Assigning values with =",
        folder: "Programación/_atomic/2.1 Python/Phase 02 - Variables/A01 - Assigning values with =",
        atomFile: "Programación/_atomic/2.1 Python/Phase 02 - Variables/A01 - Assigning values with =/atom.md",
        phaseId: "p2",
        area: "2.1 Python",
        space: "Programación",
        language: "python",
        concept: "Bind a name to a value.",
        exampleCode: "x = 1\nprint(x)",
        exampleLang: "python",
        exampleOutput: "1",
        exampleExplanation: "Prints 1.",
        pitfall: "",
        prerequisites: ["a2"],
        exercises: [
          { rel: "e4.md", noteId: "e4", title: "Ex 4", mode: "implement", discipline: "python", difficulty: 1 },
        ],
      },
    ],
  },
];

describe("Atomic 100/100 phase & atom gating", () => {
  it("requires an exact 100/100 score — 99/100 does not master or unlock the next atom", () => {
    expect(isExerciseMastered(null)).toBe(false);
    expect(isExerciseMastered(99)).toBe(false);
    expect(isExerciseMastered(100)).toBe(true);

    const stats = new Map([
      ["e1", { bestScore: 100, attempts: 1 }],
      ["e2", { bestScore: 99, attempts: 2 }],
    ]);
    const gated = computeAtomicGates(samplePhases(), stats);
    expect(gated[0]!.gate).toBe("unlocked");
    expect(gated[0]!.atoms[0]!.gate).toBe("unlocked");
    expect(gated[0]!.atoms[0]!.masteredCount).toBe(1);
    expect(gated[0]!.atoms[1]!.gate).toBe("locked");
    expect(gated[1]!.gate).toBe("locked");
    expect(gated[1]!.atoms[0]!.gate).toBe("locked");
  });

  it("unlocks Atom 2 when all exercises in Atom 1 hit 100/100, and unlocks Phase 2 only when all Phase 1 atoms hit 100/100", () => {
    const statsAfterA1 = new Map([
      ["e1", { bestScore: 100, attempts: 1 }],
      ["e2", { bestScore: 100, attempts: 1 }],
    ]);
    const g1 = computeAtomicGates(samplePhases(), statsAfterA1);
    expect(g1[0]!.atoms[0]!.gate).toBe("mastered");
    expect(g1[0]!.atoms[1]!.gate).toBe("unlocked");
    expect(g1[1]!.gate).toBe("locked");

    const statsAfterP1 = new Map([
      ["e1", { bestScore: 100, attempts: 1 }],
      ["e2", { bestScore: 100, attempts: 1 }],
      ["e3", { bestScore: 100, attempts: 1 }],
    ]);
    const g2 = computeAtomicGates(samplePhases(), statsAfterP1);
    expect(g2[0]!.gate).toBe("mastered");
    expect(g2[1]!.gate).toBe("unlocked");
    expect(g2[1]!.atoms[0]!.gate).toBe("unlocked");
  });

  it("never auto-masters an atom with zero exercises", () => {
    const phases = samplePhases();
    phases[0]!.atoms[0]!.exercises = [];
    const gated = computeAtomicGates(phases, new Map());
    expect(gated[0]!.atoms[0]!.gate).toBe("unlocked");
    expect(gated[0]!.atoms[1]!.gate).toBe("locked");
  });
});

describe("Atomic markdown scaffolding and parsing roundtrip", () => {
  it("builds and parses atom.md cleanly in English", () => {
    const md = buildAtomMarkdown({
      atomId: "py-p1-a1",
      phaseId: "py-p1",
      order: 1,
      title: "Single print() call",
      area: "2.1 Python",
      language: "python",
      concept: "Use `print(...)` to write one line to the terminal.",
      exampleCode: 'print("Sync started")',
      exampleOutput: "Sync started",
      exampleExplanation: "Outputs the exact string inside quotes.",
      pitfall: "Forgetting quotes raises a SyntaxError.",
    });
    const parsed = parseAtomMarkdown(md, "Fallback", 99);
    expect(parsed.id).toBe("py-p1-a1");
    expect(parsed.order).toBe(1);
    expect(parsed.title).toBe("Single print() call");
    expect(parsed.concept).toContain("print(...)");
    expect(parsed.exampleCode).toBe('print("Sync started")');
    expect(parsed.exampleOutput).toBe("Sync started");
    expect(parsed.pitfall).toContain("SyntaxError");
  });

  it("builds standard NoteVault exercise markdown tagged with learning_system: atomic", () => {
    const ex = buildAtomicExerciseMarkdown({
      noteId: "ej_implement_a1_1",
      title: "Print a startup message",
      mode: "implement",
      discipline: "python",
      difficulty: 1,
      atomId: "py-p1-a1",
      phaseId: "py-p1",
      topicLabel: "Single print() call",
      statement: 'Print `Sync started`.',
      hints: ["Wrap text in double quotes."],
      solution: '```python\nprint("Sync started")\n```',
      rubric: ["Prints Sync started exactly."],
    });
    expect(ex).toContain("learning_system: atomic");
    expect(ex).toContain("type: exercise");
    expect(ex).toContain("## Rubric");
  });
});
