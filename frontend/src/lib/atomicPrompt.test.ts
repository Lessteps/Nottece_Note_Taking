import { describe, expect, it } from "vitest";
import { parseAtomicAutoReply } from "./atomicPrompt";

describe("parseAtomicAutoReply anti-clone guard", () => {
  it("rejects exercises that clone the exact same multi-line code template with renamed variables/strings", () => {
    const clonedPayload = JSON.stringify({
      title: "Purple Mastery: Single print() call",
      concept: "Combine print() with variables and blank lines.",
      exampleCode: [
        'service = "BackupAgent"',
        'region = "us-east"',
        'print("== STARTUP ==")',
        "print()",
        'print("Service:", service)',
        'print("Region:", region)',
      ].join("\n"),
      exampleOutput: "== STARTUP ==\n\nService: BackupAgent\nRegion: us-east",
      exampleExplanation: "Prints a header, a blank line, and two fields.",
      pitfall: "Forgetting quotes.",
      exercises: [
        {
          title: "Trace a multi-section sync log",
          mode: "trace",
          difficulty: 2,
          statement:
            'Predict the output:\n```python\njob = "NightlySync"\ntarget = "warehouse"\nprint("JOB START")\nprint("Name:", job)\nprint()\nprint("Target:", target)\nprint("JOB COMPLETE")\n```',
          hints: ["Hint 1"],
          solution: "```text\nJOB START\nName: NightlySync\n\nTarget: warehouse\nJOB COMPLETE\n```",
          rubric: ["Line 1 matches", "Blank line included"],
        },
        {
          title: "Fix a broken deployment banner script",
          mode: "debug",
          difficulty: 2,
          statement: "Fix the script.",
          hints: ["Hint 1"],
          solution:
            '```python\nenv = "staging"\nowner = "ops-team"\nprint("DEPLOY NOTICE")\nprint("Environment:", env)\nprint()\nprint("Owner:", owner)\nprint("Done")\n```',
          rubric: ["Wraps header in quotes", "Outputs exact 5 lines"],
        },
      ],
    });

    const res = parseAtomicAutoReply(clonedPayload, 2);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("clones the exact same code structure");
    }
  });

  it("accepts genuinely distinct exercises with different code structures", () => {
    const diversePayload = JSON.stringify({
      title: "Purple Mastery: Single print() call",
      concept: "Combine print() with variables and blank lines.",
      exampleCode: 'service = "BackupAgent"\nprint("Ready:", service)',
      exampleOutput: "Ready: BackupAgent",
      exampleExplanation: "Prints a status line.",
      pitfall: "Forgetting quotes.",
      exercises: [
        {
          title: "Trace a multi-section sync log",
          mode: "trace",
          difficulty: 2,
          statement:
            'Predict the output:\n```python\njob = "NightlySync"\ntarget = "warehouse"\nprint("JOB START")\nprint("Name:", job)\nprint()\nprint("Target:", target)\nprint("JOB COMPLETE")\n```',
          hints: ["Hint 1"],
          solution: "```text\nJOB START\nName: NightlySync\n\nTarget: warehouse\nJOB COMPLETE\n```",
          rubric: ["Line 1 matches", "Blank line included"],
        },
        {
          title: "Fix a webhook retry log with rebinding",
          mode: "debug",
          difficulty: 2,
          statement: "Fix the retry log.",
          hints: ["Hint 1"],
          solution:
            '```python\nstatus = "retrying"\nprint("[1/2] Webhook status:", status)\nstatus = "delivered"\nprint("[2/2] Webhook status:", status)\nprint("HTTP 200 OK")\n```',
          rubric: ["Rebinds status before second print", "Outputs 3 exact lines"],
        },
      ],
    });

    const res = parseAtomicAutoReply(diversePayload, 2);
    expect(res.ok).toBe(true);
  });
});
