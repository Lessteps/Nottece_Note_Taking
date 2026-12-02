import { expect, it } from "vitest";
import type { MentorPlan } from "./types";
import { scopePlanDiagnostics } from "./scopePlanDiagnostics";

it("detecta semanas sobrecargadas de la asignatura sin contar temas excluidos ni otras asignaturas", () => {
  const topics = Array.from({ length: 115 }, (_, i) => ({ folder: `P/${i}`, title: `Tema ${i}`, group: "python", targetWeek: 23, estMinutes: 150 }));
  const plan = { preconditions: { minutesPerDay: 420, studyDays: [1, 2, 3, 4, 5, 6, 7] }, subplans: [{ id: "backend", topics: [...topics, { folder: "ignored", group: "other", targetWeek: 1, estMinutes: 9999 }] }] } as unknown as MentorPlan;
  expect(scopePlanDiagnostics(plan, "backend", "python")).toEqual([expect.stringContaining("Semana 23: 115 temas suman 287.5 h estimadas frente a 49 h")]);
});

it("avisa si Python comienza por imports antes que variables y funciones, aun sin horas declaradas", () => {
  const topics = ["Project structure, virtual environments and imports", "Variables, primitive types and conversions", "Functions"].map((title, i) => ({ folder: `P/${i}`, title, group: "py", targetWeek: 1, estMinutes: 30 }));
  const plan = { subplans: [{ id: "backend", groups: [{ id: "py", title: "Lenguaje: Python" }], topics }] } as unknown as MentorPlan;
  const findings = scopePlanDiagnostics(plan, "backend", "py");
  expect(findings).toHaveLength(2);
  expect(findings.join(" ")).toContain("antes de variables");
});

it("avisa cuando las asignaturas juntas sobrecargan el calendario aunque cada una quepa por separado", () => {
  const topic = (folder: string) => ({ folder, title: folder, targetWeek: 2, estMinutes: 240 });
  const plan = { hoursPerWeek: 6, subplans: [{ id: "a", topics: [topic("a")] }, { id: "b", topics: [topic("b")] }] } as unknown as MentorPlan;
  expect(scopePlanDiagnostics(plan, "a").join(" ")).toContain("En todo el plan, la semana 2 reúne 2 temas y 8 h");
});

it("compara las estimaciones con la capacidad del periodo completo", () => {
  const plan = { start: "2026-11-23", end: "2026-11-29", preconditions: { minutesPerDay: 60, studyDays: [1, 2, 3, 4, 5], blockedDates: [] }, subplans: [{ id: "a", topics: [{ folder: "a", title: "a", targetWeek: 1, estMinutes: 360 }] }] } as unknown as MentorPlan;
  expect(scopePlanDiagnostics(plan, "a").join(" ")).toContain("6 h para 5 h nominales");
});
