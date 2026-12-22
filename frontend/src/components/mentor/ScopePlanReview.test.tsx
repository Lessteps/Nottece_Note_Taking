// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../../lib/bridge";
import { DialogHost } from "../ui";
import { ScopePlanReview } from "./ScopePlanReview";
import type { MentorPlan } from "../../lib/types";
import { buildPlanReviewBatches, reviewCallCount } from "../../lib/reviewPlanBatches";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("./openTopic", () => ({ openTopic: vi.fn(), openTopicNote: vi.fn(), openTopicCanvas: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

it("muestra los entregables y permite modificar la ruta", async () => {
  vi.spyOn(api, "mentorScopeReview").mockResolvedValue({} as never);
  const change = vi.fn().mockResolvedValue(undefined);
  const add = vi.fn();
  const host = document.createElement("div"); document.body.appendChild(host);
  const root = createRoot(host);
  const row = { folder: "Python/Tema", title: "Tema", week: 1, group: "py", completed: false, route: "core" as const, exists: true, theory: true, canvas: false, manifest: true, exercises: 2, incomplete: true };
  await act(async () => { root.render(<ScopePlanReview planId="p" subplanId="s" title="Python" objective="Aprender" topics={[row]} rows={[row]} times={new Map([[row.folder, { first: "", last: "", overflow: true }]])} plan={{ subplans: [] } as unknown as MentorPlan} onAddTopics={add} onSetRoute={change} />); });
  const dialogHost = document.createElement("div"); document.body.appendChild(dialogHost);
  const dialogRoot = createRoot(dialogHost);
  await act(async () => { dialogRoot.render(<DialogHost />); });
  const answer = async (current: string, next: string) => {
    const field = dialogHost.querySelector<HTMLInputElement>("[role=dialog] input")!;
    expect(field.value).toBe(current);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, next);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  };
  const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
  await act(async () => { button("Verificar plan").click(); });
  expect(document.querySelector('[aria-label="Teoría: creado"]')).not.toBeNull();
  expect(document.querySelector('[aria-label="Canvas: pendiente"]')?.hasAttribute("disabled")).toBe(true);
  expect(document.body.textContent).toContain("Ejercicios: 2");
  expect(document.querySelector('[data-time-status="overflow"]')?.textContent).toBe("No cabe en el periodo");
  await act(async () => { button("Modificar plan").click(); });
  const rename = vi.spyOn(api, "rename").mockResolvedValue({ path: "Python/Nuevo" });
  await act(async () => { button("Renombrar carpeta").click(); });
  await answer("Tema", "Nuevo");
  expect(rename).toHaveBeenCalledWith("Python/Tema", "Nuevo");
  const move = vi.spyOn(api, "move").mockResolvedValue({ path: "Backend/Tema" });
  await act(async () => { button("Mover carpeta").click(); });
  await answer("Python", "Backend");
  expect(move).toHaveBeenCalledWith("Python/Tema", "Backend");
  await act(async () => { button("Quitar de la ruta").click(); });
  expect(change).toHaveBeenCalledWith("Python/Tema", "skipped");
  await act(async () => { button("Añadir temas").click(); });
  expect(add).toHaveBeenCalled();
  await act(async () => { root.unmount(); dialogRoot.unmount(); }); host.remove(); dialogHost.remove();
});

it("revisa los bloques de todas las áreas y guarda la síntesis", async () => {
  const save = vi.spyOn(api, "mentorScopeReview").mockImplementation(async (opts) => ({ methodology: opts.methodology ?? "" }));
  const run = vi.spyOn(api, "mentorMethodologyReview").mockResolvedValueOnce({ aiConfigured: true, text: "Informe parcial" }).mockResolvedValueOnce({ aiConfigured: true, text: "Revisión integrada" });
  const host = document.createElement("div"); document.body.appendChild(host);
  const root = createRoot(host);
  const topic = { folder: "Python/Tema", title: "Tema", targetWeek: 1 };
  const plan = { id: "p", start: "2026-01-01", end: "2026-02-01", subplans: [{ id: "s", area: "Backend", topics: [topic] }, { id: "db", area: "Bases de datos", topics: [{ ...topic, folder: "Datos/SQL", title: "SQL" }] }] } as unknown as MentorPlan;
  await act(async () => { root.render(<ScopePlanReview planId="p" subplanId="s" title="Python" objective="Aprender" topics={[topic]} plan={plan} />); });
  const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
  await act(async () => { button("Verificar plan").click(); });
  await act(async () => { button("Verificación").click(); });
  await act(async () => { button("Revisar plan con IA").click(); });
  expect(run).toHaveBeenCalledTimes(2);
  expect(run.mock.calls[0]![0].prompt).toContain("Datos/SQL");
  expect(save).toHaveBeenLastCalledWith({ planId: "p", subplanId: "s", groupId: undefined, methodology: "Revisión integrada" });
  expect(document.querySelector("textarea")?.value).toBe("Revisión integrada");
  await act(async () => root.unmount()); host.remove();
});

it("no guarda una revisión vacía si no hay IA configurada", async () => {
  const save = vi.spyOn(api, "mentorScopeReview").mockResolvedValue({});
  const run = vi.spyOn(api, "mentorMethodologyReview").mockResolvedValue({ aiConfigured: false, text: "" });
  const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
  const topic = { folder: "Python/Tema", title: "Tema", targetWeek: 1 };
  const plan = { id: "p", start: "2026-01-01", end: "2026-02-01", subplans: [{ id: "s", area: "Backend", topics: [topic] }] } as unknown as MentorPlan;
  await act(async () => { root.render(<ScopePlanReview planId="p" subplanId="s" title="Python" objective="Aprender" topics={[topic]} plan={plan} />); });
  const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
  await act(async () => { button("Verificar plan").click(); });
  await act(async () => { button("Verificación").click(); });
  await act(async () => { button("Revisar plan con IA").click(); });
  expect(run).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledTimes(1); // Solo la lectura inicial.
  await act(async () => root.unmount()); host.remove();
});

it("integra planes con más de ocho bloques sin omitir ninguno", async () => {
  vi.spyOn(api, "mentorScopeReview").mockImplementation(async (opts) => ({ methodology: opts.methodology ?? "" }));
  const run = vi.spyOn(api, "mentorMethodologyReview").mockResolvedValue({ aiConfigured: true, text: "Hallazgos del bloque" });
  const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
  const topics = Array.from({ length: 1400 }, (_, i) => ({ folder: `Datos/Ruta-larga-para-revision-${i}`, title: `Tema ${i}`, targetWeek: 1 }));
  const plan = { id: "p", start: "2026-01-01", end: "2026-02-01", subplans: [{ id: "s", area: "Datos", topics }] } as unknown as MentorPlan;
  const batches = buildPlanReviewBatches(plan); expect(batches.length).toBeGreaterThan(8);
  await act(async () => { root.render(<ScopePlanReview planId="p" subplanId="s" title="Python" objective="Aprender" topics={[]} plan={plan} />); });
  const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
  await act(async () => { button("Verificar plan").click(); });
  await act(async () => { button("Verificación").click(); });
  await act(async () => { button("Revisar plan con IA").click(); });
  expect(run).toHaveBeenCalledTimes(reviewCallCount(batches.length));
  expect(run.mock.calls[batches.length - 1]![0].prompt).toContain("Datos/Ruta-larga-para-revision-1399");
  await act(async () => root.unmount()); host.remove();
});

it("al guardar el plan revisado pide aplicarlo automáticamente y notifica onPlanUpdated", async () => {
  const save = vi.spyOn(api, "mentorScopeReview").mockImplementation(async (opts) => ({
    planReview: opts.planReview ?? "",
    applied: opts.applyPlanReview ? { changed: true, reordered: 1, added: ["Python/Nuevo"], total: 2 } : undefined,
  }));
  const onPlanUpdated = vi.fn();
  const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
  const topic = { folder: "Python/Tema", title: "Tema", targetWeek: 1 };
  const plan = { id: "p", start: "2026-01-01", end: "2026-02-01", subplans: [{ id: "s", area: "Backend", topics: [topic] }] } as unknown as MentorPlan;
  await act(async () => { root.render(<ScopePlanReview planId="p" subplanId="s" title="Python" objective="Aprender" topics={[topic]} plan={plan} onPlanUpdated={onPlanUpdated} />); });
  const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
  await act(async () => { button("Verificar plan").click(); });
  await act(async () => { document.querySelector("details summary")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  const ta = document.querySelector("textarea")!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    setter.call(ta, "- **Tema** — `Python/Tema`\n- **Nuevo** — `Python/Nuevo`");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => { button("Guardar y aplicar plan").click(); });
  expect(save).toHaveBeenLastCalledWith({
    planId: "p",
    subplanId: "s",
    groupId: undefined,
    planReview: "- **Tema** — `Python/Tema`\n- **Nuevo** — `Python/Nuevo`",
    applyPlanReview: true,
  });
  expect(onPlanUpdated).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount()); host.remove();
});
