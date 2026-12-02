import { describe, expect, it } from "vitest";
import { applyAiPlanPatch, buildAiFastRoutePrompt, buildAiPlanBrief, verifyPlanInvariants } from "./aiPlanOps";

const basePlan = () => ({
  id: "2026-10-06_2026-11-30",
  name: "Full Stack",
  start: "2026-10-06",
  end: "2026-11-30",
  updatedAt: "2026-10-06T00:00:00.000Z",
  rationale: "Ruta completa desde cero.",
  subplans: [
    {
      id: "s1-backend",
      area: "Backend",
      areaId: "backend",
      phase: { fromWeek: 1, toWeek: 8 },
      groups: [
        { id: "bases", title: "Bases", kind: "bases", order: 0 },
        { id: "lang-python", title: "Lenguaje: Python", kind: "language", order: 10 },
      ],
      topics: [
        { folder: "Programación/1 Fundamentals/1.1 Intro", title: "1.1 Intro", estMinutes: 60, targetWeek: 1, group: "bases" },
        { folder: "Programación/2.1 Python/2.1.0 Getting started", title: "2.1.0 Getting started", estMinutes: 45, targetWeek: 2, group: "lang-python" },
        { folder: "Programación/2.1 Python/2.1.2 Variables", title: "2.1.2 Variables", estMinutes: 60, targetWeek: 3, group: "lang-python" },
      ],
      weeks: [],
    },
  ],
});

describe("aiPlanOps", () => {
  it("aplica add (incluso sin existir en disco), move, reorder y redistributeWeeks y verifica invariantes", () => {
    const res = applyAiPlanPatch(basePlan(), {
      label: "Completar Python desde cero",
      ops: [
        {
          op: "add",
          subplanId: "s1-backend",
          groupId: "lang-python",
          folder: "Programación/2.1 Python/2.1.0.1 Installing Python and REPL",
          after: "2.1.0 Getting started",
          estMinutes: 45,
        },
        {
          op: "move",
          subplanId: "s1-backend",
          folder: "Programación/2.1 Python/2.1.2 Variables",
          before: "2.1.0.1 Installing Python and REPL",
        },
        {
          op: "reorder",
          subplanId: "s1-backend",
          groupId: "lang-python",
          folders: [
            "Programación/2.1 Python/2.1.0 Getting started",
            "Programación/2.1 Python/2.1.0.1 Installing Python and REPL",
            "Programación/2.1 Python/2.1.2 Variables",
          ],
        },
        { op: "redistributeWeeks", subplanId: "s1-backend", clearPinned: true },
      ],
    }, { today: "2026-11-26" });

    expect(res.changed).toBe(true);
    expect(res.added).toEqual(["Programación/2.1 Python/2.1.0.1 Installing Python and REPL"]);
    expect(res.verification.ok).toBe(true);
    expect(res.verification.needsOrganize).toBe(false);
    const py = res.plan.subplans[0]!.topics.filter((t) => t.group === "lang-python");
    expect(py.map((t) => t.title)).toEqual([
      "2.1.0 Getting started",
      "2.1.0.1 Installing Python and REPL",
      "2.1.2 Variables",
    ]);
    expect(res.plan.subplans[0]!.weeks.length).toBeGreaterThan(0);
  });

  it("detecta duplicados y grupos inválidos al verificar invariantes", () => {
    const broken = basePlan();
    broken.subplans[0]!.topics.push({
      folder: "Programación/1 Fundamentals/1.1 Intro",
      title: "1.1 Intro",
      estMinutes: 60,
      targetWeek: 1,
      group: "inexistente",
    });
    const v = verifyPlanInvariants(broken);
    expect(v.ok).toBe(false);
    expect(v.issues.some((i) => i.code === "duplicate-topic")).toBe(true);
    expect(v.issues.some((i) => i.code === "invalid-group")).toBe(true);
  });

  it("genera brief compacto y prompt de ruta rápida IA", () => {
    const brief = buildAiPlanBrief(basePlan(), { subplanId: "s1-backend", groupId: "lang-python" });
    expect(brief.areas).toHaveLength(1);
    expect(brief.areas[0]!.groups[0]!.topics).toHaveLength(2);
    const prompt = buildAiFastRoutePrompt({ planId: "p1", subplanId: "s1-backend", groupId: "lang-python" });
    expect(prompt).toContain("ai-plan.mjs");
    expect(prompt).toContain('"ops"');
  });
});
