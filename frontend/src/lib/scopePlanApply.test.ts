import { describe, expect, it } from "vitest";
import { applyScopePlanReview, isValidTopicFolder, parseScopePlanReview, type ScopeApplyPlan } from "./scopePlanApply.js";

const mkPlan = (): ScopeApplyPlan => ({
  id: "2026-10-06_2027-04-05",
  start: "2026-10-06",
  end: "2027-04-05",
  updatedAt: "2026-11-26T00:00:00Z",
  subplans: [
    {
      id: "s1-backend",
      area: "Backend",
      areaId: "backend",
      groups: [
        { id: "bases", title: "Bases", kind: "bases", order: 0 },
        { id: "lang-python", title: "Lenguaje: Python", kind: "language", order: 10 },
        { id: "backend-fundamentals", title: "Backend fundamentals", kind: "knowledge", order: 110 },
      ],
      topics: [
        { folder: "Programación/1 Fundamentals/1.1 What programming is", title: "1.1 What programming is", estMinutes: 60, targetWeek: 1, group: "bases" },
        { folder: "Programación/2.1 Python/2.1.1 Packages", title: "2.1.1 Packages", estMinutes: 150, targetWeek: 2, group: "lang-python" },
        { folder: "Programación/2.1 Python/2.1.2 Variables", title: "2.1.2 Variables", estMinutes: 150, targetWeek: 3, group: "lang-python", completedAt: "2026-10-10" },
        { folder: "Programación/2.1 Python/2.1.3 Operators", title: "2.1.3 Operators", estMinutes: 150, targetWeek: 4, group: "lang-python" },
        { folder: "Programación/4 Backend/4.1 HTTP", title: "4.1 HTTP", estMinutes: 90, targetWeek: 5, group: "backend-fundamentals" },
      ],
      weeks: [],
    },
  ],
});

describe("scopePlanApply", () => {
  it("valida rutas relativas de tema y rechaza rutas inseguras o archivos", () => {
    expect(isValidTopicFolder("Programación/2.1 Python/2.1.0 Getting started with Python")).toBe(true);
    expect(isValidTopicFolder("../escape/a/b")).toBe(false);
    expect(isValidTopicFolder(".notevault/mentor/a")).toBe(false);
    expect(isValidTopicFolder("Programación/2.1 Python/nota.md")).toBe(false);
    expect(isValidTopicFolder("SoloDos/Carpetas")).toBe(false);
  });

  it("reorganiza temas existentes e incluye temas nuevos aunque aún no estén creados en disco", () => {
    const plan = mkPlan();
    const md = [
      "# Plan desde cero: Python",
      "## 1. Primeros pasos",
      "- **2.1.0 Getting started with Python** — `Programación/2.1 Python/2.1.0 Getting started with Python`",
      "- **2.1.2 Variables** — `Programación/2.1 Python/2.1.2 Variables`",
      "- **2.1.3 Operators** — `Programación/2.1 Python/2.1.3 Operators`",
      "## 2. Proyectos y módulos",
      "- **2.1.1 Packages** — `Programación/2.1 Python/2.1.1 Packages`",
      "## 3. Tema propuesto sin carpeta todavía",
      "- **2.1.30 Practical CLI project from scratch** — `Programación/2.1 Python/2.1.30 Practical CLI project from scratch`",
    ].join("\n");

    const parsed = parseScopePlanReview(md, plan.subplans[0]!.topics);
    expect(parsed.map((p) => p.title)).toEqual([
      "2.1.0 Getting started with Python",
      "2.1.2 Variables",
      "2.1.3 Operators",
      "2.1.1 Packages",
      "2.1.30 Practical CLI project from scratch",
    ]);

    const res = applyScopePlanReview(plan, { subplanId: "s1-backend", groupId: "lang-python", planReview: md, today: "2026-11-26" });
    expect(res.changed).toBe(true);
    expect(res.added).toEqual([
      "Programación/2.1 Python/2.1.0 Getting started with Python",
      "Programación/2.1 Python/2.1.30 Practical CLI project from scratch",
    ]);
    const sub = res.plan.subplans[0]!;
    const py = sub.topics.filter((t) => t.group === "lang-python");
    expect(py.map((t) => t.title)).toEqual([
      "2.1.0 Getting started with Python",
      "2.1.2 Variables",
      "2.1.3 Operators",
      "2.1.1 Packages",
      "2.1.30 Practical CLI project from scratch",
    ]);
    // Conserva progreso de temas existentes y mantiene intactos los demás grupos
    expect(py[1]!.completedAt).toBe("2026-10-10");
    expect(sub.topics[0]!.group).toBe("bases");
    expect(sub.topics[sub.topics.length - 1]!.group).toBe("backend-fundamentals");

    // Es idempotente: aplicarlo una segunda vez no cambia nada
    const again = applyScopePlanReview(res.plan, { subplanId: "s1-backend", groupId: "lang-python", planReview: md, today: "2026-11-26" });
    expect(again.changed).toBe(false);
    expect(again.added).toEqual([]);
  });

  it("nunca borra temas existentes que no se mencionen en el planReview", () => {
    const plan = mkPlan();
    const md = "- **2.1.3 Operators** — `Programación/2.1 Python/2.1.3 Operators`";
    const res = applyScopePlanReview(plan, { subplanId: "s1-backend", groupId: "lang-python", planReview: md });
    const py = res.plan.subplans[0]!.topics.filter((t) => t.group === "lang-python");
    expect(py.map((t) => t.title)).toEqual(["2.1.3 Operators", "2.1.1 Packages", "2.1.2 Variables"]);
  });
});
