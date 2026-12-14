// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AtomicMentorHome } from "./AtomicMentorHome";
import type { AtomicScanResult } from "../../lib/atomicTypes";

const mockScanResult: AtomicScanResult = {
  areas: [
    {
      space: "Programación",
      area: "2.1 Python",
      totalAtoms: 2,
      masteredAtoms: 0,
      unresolvedErrors: 1,
      phases: [
        {
          id: "p1",
          order: 1,
          title: "First Output",
          folder: "Programación/_atomic/2.1 Python/Phase 01 - First Output",
          area: "2.1 Python",
          space: "Programación",
          gate: "unlocked",
          masteredAtoms: 0,
          totalAtoms: 1,
          unresolvedErrors: 1,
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
              concept: "Use print() to output one line.",
              exampleCode: 'print("Sync started")',
              exampleLang: "python",
              exampleOutput: "Sync started",
              exampleExplanation: "Outputs Sync started.",
              pitfall: "Forgetting quotes causes a SyntaxError.",
              prerequisites: [],
              gate: "unlocked",
              masteredCount: 0,
              totalExercises: 1,
              unresolvedErrors: 1,
              exercises: [
                {
                  rel: "Programación/_atomic/2.1 Python/Phase 01 - First Output/A01 - Single print() call/Ejercicios/implement/e1.md",
                  noteId: "e1",
                  title: "Print startup log",
                  mode: "implement",
                  discipline: "python",
                  difficulty: 1,
                  bestScore: 80,
                  mastered: false,
                  attempts: 1,
                  unresolvedErrors: 1,
                },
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
          gate: "locked",
          masteredAtoms: 0,
          totalAtoms: 1,
          unresolvedErrors: 0,
          atoms: [
            {
              id: "a2",
              order: 1,
              title: "Storing text in variables",
              folder: "Programación/_atomic/2.1 Python/Phase 02 - Variables/A01 - Storing text in variables",
              atomFile: "Programación/_atomic/2.1 Python/Phase 02 - Variables/A01 - Storing text in variables/atom.md",
              phaseId: "p2",
              area: "2.1 Python",
              space: "Programación",
              language: "python",
              concept: "Store text with =.",
              exampleCode: 'env = "prod"\nprint(env)',
              exampleLang: "python",
              exampleOutput: "prod",
              exampleExplanation: "Prints prod.",
              pitfall: "",
              prerequisites: ["a1"],
              gate: "locked",
              masteredCount: 0,
              totalExercises: 1,
              unresolvedErrors: 0,
              exercises: [
                {
                  rel: "e2.md",
                  noteId: "e2",
                  title: "Store environment",
                  mode: "implement",
                  discipline: "python",
                  difficulty: 1,
                  bestScore: null,
                  mastered: false,
                  attempts: 0,
                  unresolvedErrors: 0,
                },
              ],
            },
          ],
        },
      ],
    },
  ],
  unresolvedErrors: [
    {
      id: "err_1",
      subject: "programming",
      category: "implementation",
      anchor: "",
      description: "Batch identifier typo in output.",
      repeatCount: 2,
      exerciseNoteId: "e1",
      lastSeen: "2026-12-14",
    },
  ],
};

vi.mock("../../lib/bridge", () => ({
  api: {
    atomicScan: vi.fn(async () => mockScanResult),
    practiceLoad: vi.fn(async () => ({
      note_id: "e1",
      title: "Print startup log",
      subject: "programming",
      discipline: "python",
      mode: { id: "implement", label: "Implement" },
      difficulty: 1,
      statement: "Print Sync started.",
      hints: ["Wrap text in double quotes."],
      rubric: ["Prints Sync started."],
      draft: "",
    })),
    codeRun: vi.fn(async () => ({ ok: true, stdout: "Sync started\n", stderr: "", exit_code: 0 })),
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
});

describe("AtomicMentorHome & AtomicLessonView", () => {
  it("renders phases with 100/100 lock gates, error strip, and launches Concept -> Example -> Practice flow", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<AtomicMentorHome space="Programación" />);
    });

    const phases = [...host.querySelectorAll('[data-testid="atomic-phase-card"]')];
    expect(phases).toHaveLength(2);
    expect(phases[0]!.getAttribute("data-gate")).toBe("unlocked");
    expect(phases[1]!.getAttribute("data-gate")).toBe("locked");
    expect(host.querySelector('[data-testid="atomic-error-strip"]')!.textContent).toContain("Batch identifier typo");

    const unitButtons = [...host.querySelectorAll('[data-testid="atomic-unit-card"] button')].filter(
      (b) => b.textContent?.includes("Start Lesson") || b.textContent?.includes("Locked"),
    ) as HTMLButtonElement[];
    expect(unitButtons[0]!.disabled).toBe(false);
    expect(unitButtons[1]!.disabled).toBe(true);

    // Launch Atom 1 lesson -> starts at Concept step
    await act(async () => {
      unitButtons[0]!.click();
    });
    expect(host.querySelector('[data-testid="atomic-step-concept"]')).not.toBeNull();

    // Advance to Example step
    const nextBtn = () => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Continue to Example") || b.textContent?.includes("Start Practice")) as HTMLButtonElement;
    await act(async () => {
      nextBtn().click();
    });
    expect(host.querySelector('[data-testid="atomic-step-example"]')).not.toBeNull();

    // Advance to Exercise step
    await act(async () => {
      nextBtn().click();
    });
    expect(host.querySelector('[data-testid="atomic-step-exercise"]')).not.toBeNull();
    expect(host.textContent).toContain("100/100 Required");

    act(() => root.unmount());
    host.remove();
  });
});
