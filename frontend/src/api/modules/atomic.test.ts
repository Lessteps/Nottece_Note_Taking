import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AIConfig } from "../../core/aiClient";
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

  it("auto-generates atoms + exercises via in-app AI, skips existing, and rolls back invalid output", async () => {
    const app = makeVault();
    const readyCfg = AIConfig.fromDict({ provider: "anthropic", api_key: "sk-test-key", model: "claude-sonnet-4-6" });
    const validReply = JSON.stringify({
      concept: "Use print() with a string to emit a single status line to stdout.",
      exampleCode: 'print("Webhook received")',
      exampleOutput: "Webhook received",
      exampleExplanation: "print() writes the string to stdout followed by a newline.",
      pitfall: "Forgetting quotes turns the text into an undefined variable NameError.",
      exercises: [
        {
          title: "Trace a startup log",
          mode: "trace",
          difficulty: 1,
          statement: 'What does `print("Worker ready")` output?',
          hints: ["print() outputs the text inside the quotes without the quotes."],
          solution: "```text\nWorker ready\n```",
          rubric: ["Outputs exact text Worker ready", "Does not include quotes around the output"],
        },
        {
          title: "Print a sync banner",
          mode: "implement",
          difficulty: 1,
          statement: "Write a Python script that prints `Sync complete`.",
          hints: ["Pass the string inside quotes to print()."],
          solution: '```python\nprint("Sync complete")\n```',
          rubric: ["Calls print() once", "Outputs Sync complete with exact casing"],
        },
      ],
    });

    const api = atomicApi(app, {
      aiConfig: () => readyCfg,
      ask: async () => validReply,
    });

    expect(api.atomic_auto_engine().ready).toBe(true);

    const target = {
      space: "Programación",
      area: "2.1 Python",
      phaseOrder: 1,
      phaseTitle: "First Output",
      atomOrder: 1,
      title: "Single print() call",
      language: "python",
    };

    const started = api.atomic_auto_start({ targets: [target] });
    expect(started.total).toBe(1);

    // Wait for background job to finish
    let status = api.atomic_auto_status(started.jobId);
    for (let i = 0; i < 40 && !status.done; i++) {
      await new Promise((r) => setTimeout(r, 15));
      status = api.atomic_auto_status(started.jobId);
    }

    expect(status.done).toBe(true);
    expect(status.created).toHaveLength(1);
    expect(status.failed).toHaveLength(0);

    // Verify atom.md and 2 exercises were written cleanly under _atomic/ and scanned
    const scan = api.atomic_scan({ space: "Programación" });
    expect(scan.areas).toHaveLength(1);
    expect(scan.areas[0]!.phases[0]!.atoms[0]!.exercises).toHaveLength(2);

    // Re-running on the same target skips it cleanly without error
    const rerun = api.atomic_auto_start({ targets: [target] });
    let status2 = api.atomic_auto_status(rerun.jobId);
    for (let i = 0; i < 40 && !status2.done; i++) {
      await new Promise((r) => setTimeout(r, 15));
      status2 = api.atomic_auto_status(rerun.jobId);
    }
    expect(status2.skipped).toBe(1);
    expect(status2.created).toHaveLength(0);

    // Invalid AI reply rolls back without leaving partial folders behind
    const badApi = atomicApi(app, {
      aiConfig: () => readyCfg,
      ask: async () => "not valid json at all",
    });
    const badTarget = { ...target, atomOrder: 2, title: "Broken Atom" };
    const badStart = badApi.atomic_auto_start({ targets: [badTarget] });
    let badStatus = badApi.atomic_auto_status(badStart.jobId);
    for (let i = 0; i < 40 && !badStatus.done; i++) {
      await new Promise((r) => setTimeout(r, 15));
      badStatus = badApi.atomic_auto_status(badStart.jobId);
    }
    expect(badStatus.done).toBe(true);
    expect(badStatus.failed).toHaveLength(1);
    const brokenDir = path.join(app.root, "Programación", "_atomic", "2.1 Python", "Phase 01 - First Output", "A02 - Broken Atom");
    expect(fs.existsSync(brokenDir)).toBe(false);
  });

  it("reports engine not ready when configured in bridge mode", () => {
    const app = makeVault();
    const bridgeCfg = AIConfig.fromDict({ provider: "bridge_antigravity" });
    const api = atomicApi(app, { aiConfig: () => bridgeCfg });
    const status = api.atomic_auto_engine();
    expect(status.ready).toBe(false);
    expect(status.reason).toContain("Bridge mode");
  });
});
