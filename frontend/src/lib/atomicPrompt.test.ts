import { describe, expect, it } from "vitest";
import {
  atomicTargetPaths,
  buildAtomicAutoFixMessage,
  buildAtomicAutoMessages,
  buildAtomicGenerationPrompt,
  buildErrorRemediationPrompt,
  buildPurpleMasteryPrompt,
  parseAtomicAutoReply,
  type AtomicTopicPromptTarget,
} from "./atomicPrompt";

const TARGET: AtomicTopicPromptTarget = {
  space: "Programación",
  area: "Backend: Core/API",
  phaseOrder: 1,
  phaseTitle: "HTTP & REST?",
  atomOrder: 2,
  title: "Status Codes*!",
  prerequisites: ["Client-Server Model"],
  language: "TypeScript",
};

const VALID_PAYLOAD = {
  title: "HTTP Status Codes",
  concept: "Status codes communicate the result of an HTTP request.",
  exampleCode: "res.status(201).json({ ok: true });",
  exampleOutput: "201 Created",
  exampleExplanation: "201 indicates a resource was successfully created.",
  pitfall: "Returning 200 OK for failed validations.",
  exercises: [
    {
      title: "Return 201 on create",
      mode: "implement",
      difficulty: 1,
      statement: "Send 201 when creating a user.",
      hints: ["Use res.status(201)"],
      solution: "res.status(201).json(user);",
      rubric: ["Sets HTTP status 201", "Returns JSON payload"],
    },
    {
      title: "Handle missing resource",
      mode: "fix",
      difficulty: 2,
      statement: "Return 404 when the user is absent.",
      hints: ["Check null before replying"],
      solution: "if (!user) return res.status(404).end();",
      rubric: ["Detects missing user", "Sends 404"],
    },
  ],
};

describe("atomicPrompt", () => {
  it("normalizes atomicTargetPaths segments and slugs cleanly", () => {
    const paths = atomicTargetPaths(TARGET);
    expect(paths.phaseFolder).toBe("Programación/_atomic/Backend CoreAPI/Phase 01 - HTTP & REST");
    expect(paths.atomFolder).toBe("Programación/_atomic/Backend CoreAPI/Phase 01 - HTTP & REST/A02 - Status Codes!");
    expect(paths.atomFile).toBe(`${paths.atomFolder}/atom.md`);
    expect(paths.exercisesDir).toBe(`${paths.atomFolder}/Ejercicios`);
    expect(paths.phaseId).toMatch(/^[a-z0-9-]+$/);
    expect(paths.atomId).toMatch(/^[a-z0-9-]+$/);
  });

  it("builds generation, auto, fix, remediation, and purple mastery prompts", () => {
    const genPrompt = buildAtomicGenerationPrompt([TARGET]);
    expect(genPrompt).toContain(TARGET.title);
    expect(genPrompt).toContain("Client-Server Model");

    const autoMessages = buildAtomicAutoMessages(TARGET);
    expect(autoMessages.length).toBeGreaterThanOrEqual(2);
    expect(autoMessages.some((m) => m.content.includes("TypeScript"))).toBe(true);

    const fixMsg = buildAtomicAutoFixMessage("Missing rubric item");
    expect(fixMsg).toContain("Missing rubric item");

    const remPrompt = buildErrorRemediationPrompt(
      {
        area: "Backend",
        atomTitle: "Status Codes",
        atomFolder: "Programación/_atomic/Backend/Phase 01/A02",
        language: "TypeScript",
        branchOrder: 1,
        errors: [
          {
            id: "e1",
            category: "conceptual",
            description: "404 handling: used 200 instead of 404",
            repeatCount: 2,
          },
        ],
      },
      "web",
    );
    expect(remPrompt).toContain("404 handling");
    expect(remPrompt).toContain("repeated x2");
    expect(remPrompt).toContain("JSON");

    const purplePrompt = buildPurpleMasteryPrompt(
      {
        area: "Backend",
        phaseTitle: "HTTP & REST",
        atomTitle: "Status Codes",
        atomFolder: "Programación/_atomic/Backend/Phase 01/A02",
        language: "TypeScript",
        chapterTopics: ["Client-Server Model", "Status Codes"],
      },
      "agent",
    );
    expect(purplePrompt).toContain("Purple Mastery");
    expect(purplePrompt).toContain("_mastery");
  });

  it("parses valid plain and fenced JSON replies", () => {
    const plain = parseAtomicAutoReply(JSON.stringify(VALID_PAYLOAD));
    expect(plain.ok).toBe(true);
    if (plain.ok) {
      expect(plain.data.title).toBe("HTTP Status Codes");
      expect(plain.data.exercises).toHaveLength(2);
    }

    const fenced = parseAtomicAutoReply(`Here is the result:\n\`\`\`json\n${JSON.stringify(VALID_PAYLOAD)}\n\`\`\``);
    expect(fenced.ok).toBe(true);
    if (fenced.ok) {
      expect(fenced.data.concept).toContain("Status codes");
    }
  });

  it("rejects malformed JSON and missing required fields", () => {
    expect(parseAtomicAutoReply("not json at all").ok).toBe(false);
    expect(parseAtomicAutoReply(JSON.stringify({ ...VALID_PAYLOAD, concept: "" })).ok).toBe(false);
    expect(parseAtomicAutoReply(JSON.stringify({ ...VALID_PAYLOAD, exercises: [VALID_PAYLOAD.exercises[0]] })).ok).toBe(false);
    expect(
      parseAtomicAutoReply(
        JSON.stringify({
          ...VALID_PAYLOAD,
          exercises: [
            { ...VALID_PAYLOAD.exercises[0], rubric: ["only one"] },
            VALID_PAYLOAD.exercises[1],
          ],
        }),
      ).ok,
    ).toBe(false);
  });
});
