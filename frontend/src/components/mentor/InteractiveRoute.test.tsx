// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { InteractiveRoute } from "./InteractiveRoute";
import type { BoardRow } from "./PlanBoard";
import { openTopic, openTopicCanvas, openTopicNote } from "./openTopic";
vi.mock("./openTopic", () => ({ openTopic: vi.fn(), openTopicCanvas: vi.fn(), openTopicNote: vi.fn() }));
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.clearAllMocks(); document.body.innerHTML = ""; });
const row = (folder: string, over: Partial<BoardRow> = {}): BoardRow => ({ folder, title: folder, week: 1, state: "sin_tratar", done: false, exercises: 0, ...over });
it("presenta el progreso real, permite elegir estaciones y abre teoría y práctica", async () => {
  const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host); const back = vi.fn();
  const rows = [row("Uno", { done: true }), row("Dos", { pct: 25 }), row("Tres", { unlockOn: "2026-12-01" })];
  await act(async () => { root.render(<InteractiveRoute area="Backend" rows={rows} onInformative={back} />); });
  expect(host.textContent).toContain("1 de 3 temas completados");
  expect([...host.querySelectorAll('[data-testid="route-node"]')].map((n) => n.getAttribute("data-state"))).toEqual(["done", "current", "locked"]);
  expect(host.querySelector('[data-testid="route-selected"]')!.textContent).toContain("Dos");
  const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(name))!;
  await act(async () => { button("Ver teoría").click(); button("Ver canvas explicativo").click(); button("Practicar").click(); });
  expect(openTopicNote).toHaveBeenCalledWith("Dos"); expect(openTopicCanvas).toHaveBeenCalledWith("Dos"); expect(openTopic).toHaveBeenCalledWith("Dos");
  await act(async () => { (host.querySelectorAll('[data-testid="route-node"] button')[2] as HTMLButtonElement).click(); });
  expect(button("Ver canvas explicativo").disabled).toBe(true);
  expect(button("Practicar").disabled).toBe(true);
  await act(async () => { button("Ruta informativa").click(); }); expect(back).toHaveBeenCalledOnce();
  act(() => root.unmount()); host.remove();
});
it("explica cómo comenzar cuando no hay temas", async () => {
  const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
  await act(async () => { root.render(<InteractiveRoute area="Backend" rows={[]} onInformative={() => {}} />); });
  expect(host.textContent).toContain("todavía no tiene temas");
  act(() => root.unmount()); host.remove();
});

it("muestra las rutas de varias áreas y permite volver a Hoy", async () => {
  const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host); const back = vi.fn();
  const bases = [row("Concepto", { done: true })];
  const backend = [row("API")];
  const frontend = [row("HTML")];
  await act(async () => { root.render(<InteractiveRoute area="Todas las áreas" rows={[...bases, ...backend, ...frontend]} routes={[{ area: "Bases", rows: bases }, { area: "Backend", rows: backend }, { area: "Frontend", rows: frontend }]} returnLabel="Volver a Hoy" onInformative={back} />); });
  expect(host.textContent).toContain("1 de 3 temas completados");
  for (const area of ["Bases", "Backend", "Frontend"]) expect(host.querySelector(`[aria-label="Ruta de ${area}"]`)).not.toBeNull();
  await act(async () => { [...host.querySelectorAll("button")].find((b) => b.textContent === "Volver a Hoy")!.click(); });
  expect(back).toHaveBeenCalledOnce();
  act(() => root.unmount()); host.remove();
});

it("desplaza el lienzo arrastrando con el puntero sin requerir la barra espaciadora", async () => {
  const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
  const rows = [row("Uno", { done: true }), row("Dos")];
  await act(async () => { root.render(<InteractiveRoute area="Backend" rows={rows} onInformative={() => {}} />); });
  const rail = host.querySelector('[data-testid="route-rail"]') as HTMLDivElement;
  expect(rail).toBeTruthy();
  expect(rail.className).toContain("cursor-grab");

  // Pointer down sin presionar espacio
  await act(async () => {
    rail.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 200, clientY: 100, button: 0 }));
  });
  expect(rail.className).toContain("cursor-grabbing");

  // Pointer move
  await act(async () => {
    rail.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 150, clientY: 80 }));
  });
  expect(rail.scrollLeft).toBe(50);
  expect(rail.scrollTop).toBe(20);

  // Pointer up
  await act(async () => {
    rail.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  });
  expect(rail.className).toContain("cursor-grab");

  act(() => root.unmount()); host.remove();
});

it("el modo editor permite revisar un tema bloqueado sin cambiar su estado y vuelve a bloquearlo al desactivarse", async () => {
  const { useRouteReview } = await import("../../store/routeReview");
  const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
  const rows = [row("Uno"), row("Dos", { unlockOn: "2026-12-01" }), row("No creado", { unlockOn: "2026-12-01", found: false })];
  await act(async () => { useRouteReview.getState().setEnabled(false); root.render(<InteractiveRoute area="Backend" rows={rows} onInformative={() => {}} />); });
  const nodes = () => host.querySelectorAll('[data-testid="route-node"] button');
  const practice = () => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Practicar"))!;
  await act(async () => { (nodes()[1] as HTMLButtonElement).click(); });
  expect(practice().disabled).toBe(true);
  await act(async () => { useRouteReview.getState().setEnabled(true); });
  expect(practice().disabled).toBe(false);
  expect(host.querySelectorAll('[data-testid="route-node"]')[1]!.getAttribute("data-state")).toBe("locked");
  expect(host.textContent).toContain("Modo editor: acceso de revisión");
  await act(async () => { practice().click(); });
  expect(openTopic).toHaveBeenCalledWith("Dos");
  await act(async () => { (nodes()[2] as HTMLButtonElement).click(); });
  expect(practice().disabled).toBe(false);
  await act(async () => { (nodes()[1] as HTMLButtonElement).click(); useRouteReview.getState().setEnabled(false); });
  expect(practice().disabled).toBe(true);
  act(() => root.unmount()); host.remove();
});

it("distingue visualmente temas «Solo teoría» (sin .practica) de temas realmente «No creado todavía»", async () => {
  const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
  const rows = [
    row("Con teoría solamente", { found: true, hasTheory: true, hasPractice: false }),
    row("Sin archivos", { found: false, hasTheory: false, hasPractice: false }),
    row("Solo práctica", { found: true, hasTheory: false, hasPractice: true }),
  ];
  await act(async () => { root.render(<InteractiveRoute area="Backend" rows={rows} onInformative={() => {}} />); });
  const nodes = [...host.querySelectorAll('[data-testid="route-node"]')];
  expect(nodes.map((n) => n.getAttribute("data-content"))).toEqual(["theory-only", "missing", "practice-only"]);
  expect(nodes[0]!.textContent).toContain("Solo teoría");
  expect(nodes[0]!.textContent).toContain("Falta práctica");
  expect(nodes[0]!.textContent).not.toContain("No creado todavía");
  expect(nodes[1]!.textContent).toContain("No creado todavía");
  expect(nodes[1]!.textContent).toContain("Sin archivos en la bóveda");
  expect(nodes[2]!.textContent).toContain("Sin nota de teoría");

  const summary = host.querySelector('[data-testid="route-health-summary"]')!.textContent!;
  expect(summary).toContain("1 sin crear");
  expect(summary).toContain("1 solo teoría");

  const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(name)) as HTMLButtonElement;
  // Estación 1 seleccionada inicialmente (Solo teoría): puede abrir teoría y canvas, pero Practicar está desactivado
  expect(button("Ver teoría").disabled).toBe(false);
  expect(button("Ver canvas explicativo").disabled).toBe(false);
  expect(button("Practicar").disabled).toBe(true);
  await act(async () => { button("Ver teoría").click(); button("Ver canvas explicativo").click(); });
  expect(openTopicNote).toHaveBeenCalledWith("Con teoría solamente");
  expect(openTopicCanvas).toHaveBeenCalledWith("Con teoría solamente");

  // Estación 2 (Sin archivos): todos desactivados
  await act(async () => { (nodes[1]!.querySelector("button") as HTMLButtonElement).click(); });
  expect(button("Ver teoría").disabled).toBe(true);
  expect(button("Ver canvas explicativo").disabled).toBe(true);
  expect(button("Practicar").disabled).toBe(true);

  // Estación 3 (Solo práctica): puede practicar y abrir canvas, Ver teoría desactivado
  await act(async () => { (nodes[2]!.querySelector("button") as HTMLButtonElement).click(); });
  expect(button("Ver teoría").disabled).toBe(true);
  expect(button("Ver canvas explicativo").disabled).toBe(false);
  expect(button("Practicar").disabled).toBe(false);

  act(() => root.unmount()); host.remove();
});
