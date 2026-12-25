// @vitest-environment jsdom
// El panel derecho es uno solo y está en todas partes.
//
// Esta es la regla que pidió el usuario: la tira de lanzadores (y la cara que
// abra) no pertenece a Notas, así que se ve igual en cualquier funcionalidad —
// por ejemplo en Ejercicio, o con un lienzo de Notas abierto.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

// La cara del esquema muscular pide el día de hoy por la API al montarse.
(window as unknown as { nv: unknown }).nv = {
  invoke: vi.fn(async (cmd: string) => (cmd === "study_space_subject" ? "" : [])),
};

import { RightPanel } from "./RightPanel";
import { usePracticeHistory } from "../../store/practiceHistory";
import { api } from "../../lib/bridge";
import { useApp } from "../../store/app";
import { useAssistant } from "../../store/assistant";
import { useWebPages } from "../../store/webPages";

let container: HTMLDivElement;
let root: Root;

async function flushLazy() {
  for (let i = 0; i < 3; i += 1) {
    await act(async () => {
      await vi.dynamicImportSettled();
      await Promise.resolve();
      await Promise.resolve();
    });
  }
}

async function mount(module: string) {
  act(() => {
    root.render(<RightPanel module={module} />);
  });
  await flushLazy();
}

const labels = () =>
  [...container.querySelectorAll("aside")].map((a) => a.getAttribute("aria-label"));

beforeEach(() => {
  useApp.setState({ info: {} as never, inspectorOpen: true, active: null, muscleOpen: false });
  usePracticeHistory.setState({ open: false, context: null });
  useAssistant.setState({ open: false });
  useWebPages.setState({ pages: [], activeId: null, open: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("RightPanel", () => {
  it("está en Ejercicio igual que en Notas: la tira de lanzadores", async () => {
    useWebPages.setState({ open: false });
    await mount("ejercicio");
    expect(labels()).toContain("Acceso panel lateral");
    // Seis puertas en Ejercicio: la suya (el esquema muscular) y las cinco de la app (Calendario, Asistente, Navegador, esquema de la nota y Tienda).
    const strip = container.querySelector('aside[aria-label="Acceso panel lateral"]')!;
    expect(strip.querySelectorAll("button")).toHaveLength(6);
  });

  it("el esquema muscular abre su cara en Ejercicio, y solo ahí", async () => {
    useWebPages.setState({ open: false });
    useApp.setState({ muscleOpen: true, inspectorOpen: false, active: null });
    await mount("ejercicio");
    expect(labels()).toContain("Esquema muscular");

    await mount("finanzas");
    expect(labels()).not.toContain("Esquema muscular");
    expect(labels()).toContain("Acceso panel lateral");
  });

  it("la lista de páginas no se pide hasta saber si el navegador está instalado", async () => {
    for (const info of [null, { web_available: false }]) {
      useApp.setState({ info: info as never });
      await mount("ejercicio");
      expect(labels()).not.toContain("Páginas del navegador");
    }
  });

  it("la lista de páginas se ve también fuera de Notas", async () => {
    await mount("ejercicio");
    expect(labels()).toContain("Páginas del navegador");
  });

  it("el asistente y el esquema de la nota ocupan el mismo panel en cualquier módulo", async () => {
    useWebPages.setState({ open: false });
    useAssistant.setState({ open: true });
    await mount("finanzas");
    expect(labels()).toContain("Asistente");

    useAssistant.setState({ open: false });
    useApp.setState({ active: "Matemáticas/nota.md" });
    await mount("finanzas");
    expect(labels()).toContain("Panel lateral");
  });

  it("abre el historial del ejercicio en el panel derecho", async () => {
    useWebPages.setState({ open: false });
    useApp.setState({ active: "ejercicio.md", inspectorOpen: false });
    usePracticeHistory.setState({ context: { path: "ejercicio.md", owner: "ejercicio.md" } });
    const subject = vi.spyOn(api, "studySpaceSubject").mockResolvedValue("programming");
    const load = vi.spyOn(api, "practiceHistory").mockResolvedValue({ title: "Ejercicio", rubric: [], attempts: [] });
    await mount("notas");
    const launcher = container.querySelector<HTMLButtonElement>('button[aria-label="Historial de intentos"]')!;
    expect(launcher).toBeTruthy();
    await act(async () => { launcher.click(); });
    await flushLazy();
    expect(labels()).toContain("Historial de intentos");
    expect(load).toHaveBeenCalledWith("ejercicio.md");
    load.mockRestore();
    subject.mockRestore();
  });

  it("sin nota no hay esquema: queda la tira", async () => {
    useWebPages.setState({ open: false });
    useApp.setState({ active: null, inspectorOpen: true });
    await mount("ejercicio");
    expect(labels()).toContain("Acceso panel lateral");
    expect(labels()).not.toContain("Panel lateral");
  });

  it("con un lienzo de Notas abierto el panel sigue ahí", async () => {
    useWebPages.setState({ open: false });
    await mount("notas");
    expect(labels()).toContain("Acceso panel lateral");
  });
});
