import { expect, it } from "vitest";
import type { MentorPlan } from "./types";
import { buildPlanReviewBatches, reviewBatchPrompt, reviewCallCount, reviewCombinePrompt, reviewSynthesisPrompt } from "./reviewPlanBatches";

it("incluye cada tema y los excluidos sin recortar, también en planes grandes", () => {
  const topics = Array.from({ length: 1500 }, (_, i) => ({ folder: `Programación/Python/TEMA_${i}_FIN`, title: `Tema ${i}`, targetWeek: 1, ...(i === 1499 ? { route: "skipped" } : {}) }));
  const plan = { id: "p", start: "2026-01-01", end: "2026-12-31", subplans: [{ area: "Backend", topics }] } as unknown as MentorPlan;
  const batches = buildPlanReviewBatches(plan);
  expect(batches.length).toBeGreaterThan(1);
  expect(batches.every((b) => b.length <= 12_000)).toBe(true);
  for (let i = 0; i < topics.length; i++) expect(batches.filter((b) => b.includes(`/TEMA_${i}_FIN`))).toHaveLength(1);
  expect(batches.at(-1)).toContain("excluido");
  expect(reviewBatchPrompt(batches[0]!, 0, batches.length, "Python")).toContain("no tienes acceso a notas");
  expect(() => reviewSynthesisPrompt("Python", "x".repeat(61_000), [], [])).toThrow(/sin recortar/);
});

it("calcula las etapas de integración para planes grandes", () => {
  expect(reviewCallCount(1)).toBe(2);
  expect(reviewCallCount(9)).toBe(12);
  expect(reviewCallCount(65)).toBe(77);
  expect(reviewCombinePrompt(["Bloque A", "Bloque B"])).toContain("Bloque B");
});
