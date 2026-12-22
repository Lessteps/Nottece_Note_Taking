// @vitest-environment jsdom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DOWNLOAD_CANCELLED } from "../../lib/moduleCatalog";
import { useApp } from "../../store/app";
import { StoreModule } from "./StoreModule";

type Status = "missing" | "active" | "outdated" | "damaged";
let statuses: Record<string, Status>;
let modular: boolean;
let failure: string;
let started: string;
let availability: (id: string, active: boolean) => void;
let progress: (id: string, percent: number | null) => void;
const invoke = vi.fn(async (method: string, args: unknown[] = []): Promise<unknown> => {
  const id = args[0] as string;
  const model = () => (modular ? { status: statuses[id], fileName: `${id}.nvmodule`, byteLength: 30_621_408, progress: id === started ? 12 : null } : null);
  if (method === "optional_module_status") return { id: "acta-reunion", name: "Acta de reunión", description: "", fileName: "a.nvmodule", byteLength: 400, status: "missing" };
  if (method === "official_package_download") {
    if (failure) throw new Error(`Error invoking remote method 'nv': ApiError: ${failure}`);
    statuses[id] = "active";
  }
  if (method === "official_package_uninstall") statuses[id] = "missing";
  return model();
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const mount = async () => {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => { root.render(<StoreModule />); });
};
beforeEach(async () => {
  statuses = { ejercicio: "missing", finanzas: "active", alimentacion: "outdated", proyectos: "damaged", player: "missing" };
  modular = true;
  failure = "";
  started = "";
  invoke.mockClear();
  (window as unknown as { nv: unknown }).nv = {
    invoke,
    onModuleAvailability: (cb: typeof availability) => { availability = cb; return () => undefined; },
    onModuleProgress: (cb: typeof progress) => { progress = cb; return () => undefined; },
  };
  await mount();
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const cards = () => [...container.querySelectorAll("article")].map((a) => a.getAttribute("aria-label"));
const card = (name: string) => container.querySelector<HTMLElement>(`article[aria-label="${name}"]`)!;
const button = (el: HTMLElement, name: string) => [...el.querySelectorAll("button")].find((b) => b.textContent!.trim() === name);
const click = (el?: HTMLElement) => act(async () => { el!.click(); });
const search = (text: string) => act(async () => {
  const box = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, text);
  box.dispatchEvent(new Event("input", { bubbles: true }));
});

it("shows every module with its state, size and publisher", () => {
  expect(cards()).toEqual(["Ejercicio", "Finanzas", "Alimentación", "Proyectos", "Reproductor de inglés", "Acta de reunión"]);
  expect(card("Ejercicio").textContent).toMatch(/Oficial.*30,6 MB/);
  expect(["Ejercicio", "Finanzas", "Alimentación", "Proyectos"].map((n) => card(n).querySelector('[role="status"]')!.textContent))
    .toEqual(["No instalado", "Activo", "Actualización pendiente", "Paquete dañado"]);
});

it("filters by installed and available, and searches without accents", async () => {
  await click(button(container, "Instalados 3"));
  expect(cards()).toEqual(["Finanzas", "Alimentación", "Proyectos"]);
  await click(button(container, "Disponibles 3"));
  expect(cards()).toEqual(["Ejercicio", "Reproductor de inglés", "Acta de reunión"]);
  await click(button(container, "Todos 6"));
  await search("alimentacion");
  expect(cards()).toEqual(["Alimentación"]);
  await search("KANBAN"); // in the description
  expect(cards()).toEqual(["Proyectos"]);
  await search("zzz");
  expect(cards()).toEqual([]);
  expect(container.textContent).toContain("Ningún módulo coincide");
});

it("installs, opens and uninstalls", async () => {
  const setModule = vi.fn();
  useApp.setState({ setModule });
  await click(button(card("Ejercicio"), "Instalar"));
  expect(card("Ejercicio").textContent).toContain("Activo");
  await click(button(card("Ejercicio"), "Abrir"));
  expect(setModule).toHaveBeenCalledWith("ejercicio");
  await click(button(card("Ejercicio"), "Desinstalar"));
  expect(card("Ejercicio").textContent).toContain("No instalado");
});

it("shows the progress of any download, also one it did not start, and can cancel it", async () => {
  await act(async () => { progress("alimentacion", 40); });
  const bar = card("Alimentación").querySelector('[role="progressbar"]')!;
  expect([bar.getAttribute("aria-valuenow"), bar.getAttribute("aria-label")]).toEqual(["40", "Descargando Alimentación"]);
  expect(button(card("Alimentación"), "Actualizar")).toBeUndefined();
  await click(button(card("Alimentación"), "Cancelar"));
  expect(invoke).toHaveBeenCalledWith("official_package_cancel", ["alimentacion"]);
  statuses.alimentacion = "active";
  await act(async () => { progress("alimentacion", null); availability("alimentacion", true); });
  expect(card("Alimentación").querySelector('[role="progressbar"]')).toBeNull();
  expect(card("Alimentación").textContent).toContain("Activo");
});

it("shows a download that was already running when the store opened", async () => {
  act(() => root.unmount());
  container.remove();
  started = "ejercicio";
  await mount();
  expect(card("Ejercicio").querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("12");
});

it("shows why it failed, but cancelling is not a failure", async () => {
  failure = "No se pudo descargar.";
  await click(button(card("Ejercicio"), "Instalar"));
  expect(card("Ejercicio").querySelector('[role="alert"]')!.textContent).toBe("No se pudo descargar.");
  failure = DOWNLOAD_CANCELLED;
  await click(button(card("Ejercicio"), "Instalar"));
  expect(card("Ejercicio").querySelector('[role="alert"]')).toBeNull();
});

it("in a build with every module inside, there is nothing to install or remove", async () => {
  act(() => root.unmount());
  container.remove();
  modular = false;
  await mount();
  expect(card("Finanzas").textContent).toContain("Incluido en la app");
  expect(button(card("Finanzas"), "Desinstalar")).toBeUndefined();
  expect(button(card("Finanzas"), "Abrir")).toBeDefined();
});
