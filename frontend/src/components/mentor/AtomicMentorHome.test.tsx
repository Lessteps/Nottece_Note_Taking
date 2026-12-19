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
              totalSeconds: 75,
              totalAttempts: 1,
              passedAttempts: 0,
              failedAttempts: 1,
              recentAttempts: [
                {
                  exerciseTitle: "Print startup log",
                  noteId: "e1",
                  at: "2026-12-14T19:00:00Z",
                  score: 80,
                  verdict: "partial",
                  seconds: 75,
                  errorsCount: 1,
                },
              ],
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

const mockAutoEngine = vi.fn(async () => ({ ready: false, reason: "In-app AI is in Bridge mode.", label: "" }));
const mockAutoStart = vi.fn(async (_payload: unknown) => ({ jobId: "job-1", total: 1 }));
const mockAutoStatus = vi.fn(async (_jobId: string) => ({
  id: "job-1",
  total: 1,
  finished: 1,
  current: "",
  done: true,
  cancelled: false,
  error: "",
  log: ["✓ Generated"],
  created: ["Programación/_atomic/Software Engineering/Phase 01 - Foundations/A01 - 22.1 Software engineering"],
  failed: [],
  skipped: 0,
}));
const mockAutoCancel = vi.fn(async (_jobId: string) => ({ ok: true }));

vi.mock("../../lib/bridge", () => ({
  api: {
    atomicScan: vi.fn(async () => mockScanResult),
    atomicAutoEngine: () => mockAutoEngine(),
    atomicAutoStart: (payload: unknown) => mockAutoStart(payload),
    atomicAutoStatus: (jobId: string) => mockAutoStatus(jobId),
    atomicAutoCancel: (jobId: string) => mockAutoCancel(jobId),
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
  localStorage.clear();
  document.body.innerHTML = "";
});

describe("AtomicMentorHome & AtomicLessonView", () => {
  it("renders circular vertical map, two right-side progress bars, inline node inspector, label toggle, and hides 0-count Completed pill", async () => {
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

    // Circular map nodes exist with continuous numbering across phases (1, 2 — never resetting to 1 on Phase 2)
    const mapNodes = [...host.querySelectorAll('[data-testid="atomic-map-node"]')] as HTMLButtonElement[];
    expect(mapNodes).toHaveLength(2);
    expect(mapNodes[0]!.textContent).toBe("1");
    expect(mapNodes[1]!.textContent).toBe("2");
    expect(host.querySelectorAll('[data-testid="atomic-node-label"]')).toHaveLength(0);

    // Zero-count "Completed (100/100)" filter pill is hidden when 0 topics are completed
    const filterTabTexts = [...host.querySelectorAll('[role="tab"]')].map((el) => el.textContent || "");
    expect(filterTabTexts.some((t) => t.includes("Completed (100/100)"))).toBe(false);

    // Right slim vertical rail has ONLY the two vertical progress bars + Labels toggle (NO full sidebar or inspector box)
    const rightPanel = host.querySelector('[data-testid="atomic-right-panel"]')!;
    expect(rightPanel.querySelector('[data-testid="atomic-area-progress"]')).not.toBeNull();
    expect(rightPanel.querySelector('[data-testid="atomic-phase-progress"]')).not.toBeNull();
    expect(rightPanel.querySelector('[data-testid="atomic-node-inspector"]')).toBeNull();
    // Phase 1 errors & corrections live inline inside Phase 1 only (Phase 2 has none)
    expect(phases[0]!.querySelector('[data-testid="atomic-phase-telemetry"]')!.textContent).toContain("Batch identifier typo");
    expect(phases[0]!.querySelector('[data-testid="atomic-phase-telemetry"]')!.textContent).toContain("80/100");
    expect(phases[1]!.querySelector('[data-testid="atomic-phase-telemetry"]')).toBeNull();

    // Selected node's Title, Description, What you will learn, and Start Lesson appear directly to the RIGHT of the circular node on the map
    const inlineDetails = host.querySelector('[data-testid="atomic-node-inline-details"]')!;
    expect(inlineDetails).not.toBeNull();
    expect(inlineDetails.textContent).toContain("Single print() call");
    expect(inlineDetails.textContent).toContain("Use print() to output one line.");
    expect(inlineDetails.querySelector('[data-testid="atomic-inspector-learn"]')!.textContent).toContain("Print startup log");
    expect(inlineDetails.textContent).not.toContain("Generate");

    // Clicking the Attempts button beside the node opens the compact dropdown popover with total time and recent attempts
    const attemptsBtn = inlineDetails.querySelector('[data-testid="atomic-attempts-btn"]') as HTMLButtonElement;
    expect(attemptsBtn.textContent).toContain("Attempts (1)");
    expect(attemptsBtn.textContent).toContain("1m 15s");
    await act(async () => {
      attemptsBtn.click();
    });
    const popover = host.querySelector('[data-testid="atomic-attempts-popover"]')!;
    expect(popover).not.toBeNull();
    expect(popover.textContent).toContain("Total time: 1m 15s");
    expect(popover.textContent).toContain("80/100");
    expect(popover.textContent).toContain("1 failed");
    await act(async () => {
      attemptsBtn.click();
    });
    expect(host.querySelector('[data-testid="atomic-attempts-popover"]')).toBeNull();

    // Toggle "Show All Labels" in right nav bar -> reveals all titles & descriptions beside every circle on the map
    const toggleBtn = rightPanel.querySelector('[data-testid="atomic-toggle-labels"]') as HTMLButtonElement;
    await act(async () => {
      toggleBtn.click();
    });
    const labels = [...host.querySelectorAll('[data-testid="atomic-node-label"]')];
    expect(labels).toHaveLength(2);
    expect(labels[0]!.textContent).toContain("Single print() call");
    expect(labels[1]!.textContent).toContain("Storing text in variables");

    // Clicking Node 2 moves the inline inspector to Node 2 (right beside Node 2) and updates the vertical Phase progress bar to P02
    await act(async () => {
      mapNodes[1]!.click();
    });
    expect(rightPanel.textContent).toContain("P02");
    const lockedStartBtn = [...host.querySelectorAll('[data-testid="atomic-node-inspector"] button')].find(
      (b) => b.textContent?.includes("Locked"),
    ) as HTMLButtonElement;
    expect(lockedStartBtn.disabled).toBe(true);

    // Click Node 1 back and launch Concept -> Example -> Practice flow from the inline button beside Node 1
    await act(async () => {
      mapNodes[0]!.click();
    });
    const startBtn = [...host.querySelectorAll('[data-testid="atomic-node-inspector"] button')].find(
      (b) => b.textContent?.includes("Start Lesson"),
    ) as HTMLButtonElement;
    expect(startBtn.disabled).toBe(false);

    await act(async () => {
      startBtn.click();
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

  it("shows all plan areas and ungenerated topics, and opens single and batch generation prompts", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    const mockPlan = {
      id: "plan-1",
      name: "Full Stack",
      start: "2026-10-06",
      end: "2027-04-05",
      preconditions: { subjects: ["Programación"] },
      subplans: [
        {
          id: "s-se",
          area: "Software Engineering",
          areaId: "software-engineering",
          objective: "Requirements and design",
          groups: [{ id: "foundation", title: "Foundations" }],
          topics: [
            { folder: "Programación/22 Software Engineering/22.1 Software engineering", title: "22.1 Software engineering", group: "foundation" },
            { folder: "Programación/22 Software Engineering/22.2 Software requirements", title: "22.2 Software requirements", group: "foundation" },
          ],
          weeks: [],
        },
      ],
    } as unknown as import("../../lib/types").MentorPlan;

    await act(async () => {
      root.render(<AtomicMentorHome space="Programación" plan={mockPlan} navSelection="atomic:area:s-se" />);
    });

    const missingCards = [...host.querySelectorAll('[data-testid="atomic-missing-card"]')];
    // 2 plan topics + 1 auto-appended Phase Capstone node at the end of the multi-topic phase
    expect(missingCards).toHaveLength(3);
    expect(host.querySelectorAll('[data-testid="atomic-map-node"][data-capstone="true"]')).toHaveLength(1);
    const inlineDetails = host.querySelector('[data-testid="atomic-node-inline-details"]')!;
    expect(inlineDetails.textContent).toContain("22.1 Software engineering");
    expect(inlineDetails.textContent).toContain("Not Generated");

    // Click single missing topic's Generate button inline beside the circle -> opens Web Chat / Agent modal
    const firstGenerateBtn = [...inlineDetails.querySelectorAll("button")].find((b) => b.textContent === "Generate") as HTMLButtonElement;
    await act(async () => {
      firstGenerateBtn.click();
    });
    expect(host.querySelector('[data-testid="atomic-web-paste-modal"]')).not.toBeNull();
    const agentTab = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Agente de código")) as HTMLButtonElement;
    expect(agentTab).toBeTruthy();
    await act(async () => {
      agentTab.click();
    });
    const ta = host.querySelector('[data-testid="atomic-prompt-textarea"]') as HTMLTextAreaElement;
    expect(ta).not.toBeNull();
    expect(ta.value).toContain("22.1 Software engineering");
    expect(ta.value).toContain("atomic_practice_skill");

    // Close modal, multi-select all 3 missing topics (2 topics + Phase Capstone) -> open batch prompt
    const closeBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Cerrar") as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });

    const selectAllBtn = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Select 3 missing")) as HTMLButtonElement;
    await act(async () => {
      selectAllBtn.click();
    });

    const batchBar = host.querySelector('[data-testid="atomic-batch-bar"]')!;
    expect(batchBar.textContent).toContain("3 missing topics selected");
    const batchBtn = [...batchBar.querySelectorAll("button")].find((b) => b.textContent?.includes("Generate Batch Prompt (3)")) as HTMLButtonElement;
    await act(async () => {
      batchBtn.click();
    });

    const batchTa = host.querySelector('[data-testid="atomic-prompt-textarea"]') as HTMLTextAreaElement;
    expect(batchTa.value).toContain("22.1 Software engineering");
    expect(batchTa.value).toContain("22.2 Software requirements");

    act(() => root.unmount());
    host.remove();
  });

  it("automatically partitions oversized flat groups (>8 topics) into bounded Phases", async () => {
    const { buildPhasedAtomicAreas, MAX_TOPICS_PER_PHASE } = await import("../../lib/atomicPhases");
    const bigPlan = {
      id: "plan-big",
      name: "Big",
      start: "2026-10-06",
      end: "2027-04-05",
      preconditions: { subjects: ["Programación"] },
      subplans: [
        {
          id: "s-big",
          area: "Backend",
          areaId: "backend",
          groups: [{ id: "lang-python", title: "Python" }],
          topics: Array.from({ length: 20 }, (_, i) => ({
            folder: `Programación/2.1 Python/2.1.${i + 1} Topic ${i + 1}`,
            title: `2.1.${i + 1} Topic ${i + 1}`,
            group: "lang-python",
          })),
          weeks: [],
        },
      ],
    } as unknown as import("../../lib/types").MentorPlan;

    const areas = buildPhasedAtomicAreas(bigPlan, { areas: [], unresolvedErrors: [] }, "atomic:area:s-big");
    expect(areas).toHaveLength(1);
    expect(areas[0]!.phases.length).toBeGreaterThanOrEqual(3);
    for (const p of areas[0]!.phases) {
      const nonCapstone = p.topics.filter((t) => !t.isCapstone);
      expect(nonCapstone.length).toBeLessThanOrEqual(MAX_TOPICS_PER_PHASE);
      if (nonCapstone.length >= 2) {
        expect(p.topics[p.topics.length - 1]!.isCapstone).toBe(true);
      }
    }
  });

  it("triggers one-click in-app automated generation when AI engine is ready", async () => {
    mockAutoEngine.mockResolvedValueOnce({ ready: true, reason: "", label: "Claude · sonnet" });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    const mockPlan = {
      id: "plan-auto",
      name: "Full Stack",
      start: "2026-10-06",
      end: "2027-04-05",
      preconditions: { subjects: ["Programación"] },
      subplans: [
        {
          id: "s-se",
          area: "Software Engineering",
          areaId: "software-engineering",
          groups: [{ id: "foundation", title: "Foundations" }],
          topics: [
            { folder: "Programación/22 Software Engineering/22.1 Software engineering", title: "22.1 Software engineering", group: "foundation" },
          ],
          weeks: [],
        },
      ],
    } as unknown as import("../../lib/types").MentorPlan;

    await act(async () => {
      root.render(<AtomicMentorHome space="Programación" plan={mockPlan} navSelection="atomic:area:s-se" />);
    });

    const genBtn = [...host.querySelectorAll('[data-testid="atomic-node-inspector"] button')].find(
      (b) => b.textContent === "Generate",
    ) as HTMLButtonElement;
    expect(genBtn).toBeDefined();

    await act(async () => {
      genBtn.click();
    });

    expect(mockAutoStart).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="atomic-auto-banner"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="atomic-prompt-textarea"]')).toBeNull();

    act(() => root.unmount());
    host.remove();
  });

  it("supports switching between Main Path (All) and Single Paths inside multi-track areas like Backend", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    const multiTrackPlan = {
      id: "plan-multi",
      name: "Full Stack",
      start: "2026-10-06",
      end: "2027-04-05",
      preconditions: { subjects: ["Programación"] },
      subplans: [
        {
          id: "s-backend",
          area: "Backend",
          areaId: "backend",
          groups: [
            { id: "lang-python", title: "Python" },
            { id: "apis", title: "APIs & FastAPI" },
          ],
          topics: [
            { folder: "Programación/2.1 Python/2.1.1 Variables", title: "2.1.1 Variables", group: "lang-python" },
            { folder: "Programación/4.1 APIs/4.1.1 HTTP Basics", title: "4.1.1 HTTP Basics", group: "apis" },
          ],
          weeks: [],
        },
      ],
    } as unknown as import("../../lib/types").MentorPlan;

    await act(async () => {
      root.render(<AtomicMentorHome space="Programación" plan={multiTrackPlan} navSelection="atomic:area:s-backend" />);
    });

    const switcher = host.querySelector('[data-testid="atomic-path-switcher"]')!;
    expect(switcher).not.toBeNull();
    expect(switcher.textContent).toContain("Main Path (All)");
    expect(switcher.textContent).toContain("Python");
    expect(switcher.textContent).toContain("APIs & FastAPI");

    // In Main Path, both Python and APIs phases are present
    expect(host.textContent).toContain("APIs & FastAPI");
    expect(host.textContent).toContain("First Output");

    // Click "APIs & FastAPI" single path -> only APIs phase is shown (Python is filtered out)
    const apisBtn = [...switcher.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("APIs & FastAPI"),
    ) as HTMLButtonElement;
    await act(async () => {
      apisBtn.click();
    });
    expect(host.querySelector('[data-testid="atomic-node-inline-details"]')!.textContent).toContain("4.1.1 HTTP Basics");
    expect(host.textContent).not.toContain("First Output");

    // Click "Main Path (All)" -> returns to full Backend main path
    const mainBtn = [...host.querySelectorAll('[data-testid="atomic-path-switcher"] button')].find((b) =>
      b.textContent?.includes("Main Path (All)"),
    ) as HTMLButtonElement;
    await act(async () => {
      mainBtn.click();
    });
    expect(host.textContent).toContain("First Output");

    act(() => root.unmount());
    host.remove();
  });
});
