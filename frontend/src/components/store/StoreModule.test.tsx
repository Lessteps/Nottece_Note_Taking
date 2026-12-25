// @vitest-environment jsdom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";
import * as fs from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CommunityList, CommunityModule } from "../../lib/community";
import { DOWNLOAD_CANCELLED, STORE_MODULES, type ModuleDataSummary } from "../../lib/moduleCatalog";
import { DICTATION_VOICES, type DictationVoices } from "../../lib/dictationVoices";
import { MODULE_DETAILS } from "../../lib/moduleDetails";
import { useApp } from "../../store/app";
import { StoreModule } from "./StoreModule";

type Status = "missing" | "active" | "outdated" | "damaged";
let statuses: Record<string, Status>;
let modular: boolean;
let failure: string;
let started: string;
let availability: (id: string, active: boolean) => void;
let progress: (id: string, percent: number | null) => void;
let meetingTitle: string;
let stored: ModuleDataSummary | null;
let community: CommunityList;
let moved: "trashed" | "failed";
const meeting = () => ({ id: "acta-reunion", name: "Acta de reunión", description: "", fileName: "a.nvmodule", byteLength: 400, status: "active", title: meetingTitle });
let voices: DictationVoices;
const invoke = vi.fn(async (method: string, args: unknown[] = []): Promise<unknown> => {
  const id = args[0] as string;
  if (method.startsWith("dictation_voice")) {
    if (failure) throw new Error(`Error invoking remote method 'nv': ApiError: ${failure}`);
    if (method !== "dictation_voices") voices = { ...voices, voices: voices.voices.map((v) => {
      const mine = v.id === id;
      if (method === "dictation_voice_remove") return mine ? { ...v, status: "missing" as const, inUse: false } : { ...v, inUse: true };
      return { ...v, inUse: mine, ...(mine && { status: "active" as const }) };
    }) };
    statuses.dictado = voices.voices.some((v) => v.status === "active") ? "active" : "missing";
    return voices;
  }
  const model = () => (modular || id === "dictado" ? { status: statuses[id], ...(id !== "dictado" && { fileName: `${id}.nvmodule` }), byteLength: 30_621_408, progress: id === started ? 12 : null } : null);
  if (method === "optional_module_status" && meetingTitle) return meeting();
  if (method === "optional_module_configure") {
    meetingTitle = id.trim();
    return meeting();
  }
  if (method === "optional_module_status") return { id: "acta-reunion", name: "Acta de reunión", description: "", fileName: "a.nvmodule", byteLength: 400, status: "missing" };
  if (method === "official_package_download") {
    if (failure) throw new Error(`Error invoking remote method 'nv': ApiError: ${failure}`);
    statuses[id] = "active";
  }
  if (method === "community_install") community = { ...community, modules: community.modules.map((m) => ({ ...m, status: "active", canOpen: true, newPermissions: [] })) };
  if (method.startsWith("community_")) return community;
  if (method === "official_package_data") return stored;
  if (method === "official_package_uninstall") {
    statuses[id] = "missing";
    if (args.length === 2) return { ...model(), data: moved };
  }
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
  statuses = { ejercicio: "missing", finanzas: "active", alimentacion: "outdated", proyectos: "damaged", metas: "missing", habits: "missing", notas: "missing", tareas: "missing", mentor: "missing", player: "missing", web: "missing", dictado: "missing" };
  voices = { downloading: null, voices: DICTATION_VOICES.map((v) => ({ id: v.id, status: "missing", byteLength: 132_000_000, inUse: false })) };
  modular = true;
  community = { modules: [], offline: false };
  failure = "";
  started = "";
  meetingTitle = "";
  stored = null;
  moved = "trashed";
  useApp.setState({ toasts: [] });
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
const type = (selector: string, text: string) => act(async () => {
  const box = container.querySelector<HTMLInputElement>(selector)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, text);
  box.dispatchEvent(new Event("input", { bubbles: true }));
});
const search = (text: string) => type('input[type="search"]', text);

it("shows every module with its state, size and publisher", () => {
  expect(cards()).toEqual(["Ejercicio", "Finanzas", "Alimentación", "Proyectos", "Metas", "Hábitos", "Notas", "Tareas", "Mentor", "Reproductor de inglés", "Acta de reunión", "Navegador Web", "Dictado por voz"]);
  expect(card("Ejercicio").textContent).toMatch(/Oficial.*30,6 MB/);
  expect(["Ejercicio", "Finanzas", "Alimentación", "Proyectos"].map((n) => card(n).querySelector('[role="status"]')!.textContent))
    .toEqual(["No instalado", "Activo", "Actualización pendiente", "Paquete dañado"]);
});

it("filters by installed and available, and searches without accents", async () => {
  await click(button(container, "Instalados 3"));
  expect(cards()).toEqual(["Finanzas", "Alimentación", "Proyectos"]);
  await click(button(container, "Disponibles 10"));
  expect(cards()).toEqual(["Ejercicio", "Metas", "Hábitos", "Notas", "Tareas", "Mentor", "Reproductor de inglés", "Acta de reunión", "Navegador Web", "Dictado por voz"]);
  await click(button(container, "Todos 13"));
  await search("alimentacion");
  expect(cards()).toEqual(["Alimentación"]);
  await search("KANBAN"); // in the description
  expect(cards()).toEqual(["Proyectos"]);
  await search("zzz");
  expect(cards()).toEqual([]);
  expect(container.textContent).toContain("Ningún módulo coincide");
});

it("add-ons have their own section, which is there only when it has something to show", async () => {
  const addons = () => container.querySelector('section[aria-label="Complementos"]');
  expect([...addons()!.querySelectorAll("article")].map((a) => a.getAttribute("aria-label"))).toEqual(["Navegador Web", "Dictado por voz"]);
  await search("marcadores");
  expect(cards()).toEqual(["Navegador Web"]);
  await search("kanban");
  expect(addons()).toBeNull();
});

it("the voice dictation is downloaded and removed like the rest, but there is no file to import nor a screen to open", async () => {
  const names = () => [...card("Dictado por voz").querySelectorAll("button")].map((b) => b.textContent!.trim());
  expect(names()).toEqual(["Instalar", "Ver ficha"]);
  await click(button(card("Dictado por voz"), "Instalar"));
  expect(names()).toEqual(["Desinstalar", "Ver ficha"]);
  await click(button(card("Dictado por voz"), "Desinstalar"));
  expect(names()).toEqual(["Instalar", "Ver ficha"]);
});

it("the page of the voice dictation offers its voices: one is downloaded, used, changed and deleted", async () => {
  await click(button(card("Dictado por voz"), "Ver ficha"));
  const rows = () => [...container.querySelectorAll('section[aria-label="Modelos de voz"] li')].map((li) =>
    [li.getAttribute("aria-label"), li.querySelector('[role="status"]')?.textContent ?? "", ...[...li.querySelectorAll("button")].map((b) => b.textContent)]);
  const press = (label: string) => click(container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!);
  expect(rows()).toEqual([["Preciso", "", "Descargar"], ["Ligero en español", "", "Descargar"], ["Ligero en inglés", "", "Descargar"]]);
  await press("Descargar Ligero en español");
  // The only one there is cannot be deleted by itself: that is uninstalling the add-on.
  expect(rows()).toEqual([["Preciso", "", "Descargar"], ["Ligero en español", "En uso"], ["Ligero en inglés", "", "Descargar"]]);
  expect(button(card("Dictado por voz"), "Desinstalar")).toBeTruthy();
  await press("Descargar Preciso");
  expect(rows()[0]).toEqual(["Preciso", "En uso", "Eliminar"]);
  await press("Usar Ligero en español");
  expect(rows().slice(0, 2)).toEqual([["Preciso", "", "Usar", "Eliminar"], ["Ligero en español", "En uso", "Eliminar"]]);
  await press("Eliminar Preciso");
  expect(rows().slice(0, 2)).toEqual([["Preciso", "", "Descargar"], ["Ligero en español", "En uso"]]);
  failure = "No queda espacio en el disco para el dictado.";
  await press("Descargar Ligero en inglés");
  expect(container.querySelector('section[aria-label="Modelos de voz"] [role="alert"]')!.textContent).toBe(failure);
  // While something is downloading, everything waits.
  voices = { ...voices, downloading: "moonshine-en" };
  failure = "";
  await act(async () => progress("dictado", 40));
  expect(container.querySelector('li[aria-label="Ligero en inglés"]')!.textContent).toContain("Descargando… 40%");
  expect(container.querySelector<HTMLButtonElement>('button[aria-label="Descargar Preciso"]')!.disabled).toBe(true);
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

it("forgets the error of a failed update once the module updates on its own", async () => {
  failure = "No se pudo descargar.";
  await click(button(card("Alimentación"), "Actualizar"));
  expect(card("Alimentación").querySelector('[role="alert"]')!.textContent).toBe("No se pudo descargar.");
  statuses.alimentacion = "active";
  await act(async () => { availability("alimentacion", true); });
  expect(card("Alimentación").textContent).toContain("Activo");
  expect(card("Alimentación").querySelector('[role="alert"]')).toBeNull();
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

it("opens the page of a module, installs from it and goes back to the same card", async () => {
  await search("ejercicio");
  await click(container.querySelector<HTMLElement>('[aria-label="Ver ficha de Ejercicio"]')!);
  expect(cards()).toEqual(["Ejercicio"]);
  expect(container.querySelector("h1")!.textContent).toBe("Ejercicio");
  expect([...container.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Qué hace", "Qué datos guarda"]);
  expect(container.textContent).toContain(".notevault/ejercicio");
  expect(container.querySelectorAll("img[alt]")).toHaveLength(2);
  expect(document.activeElement!.textContent).toContain("Volver a la Tienda");
  await click(button(container, "Instalar"));
  expect(card("Ejercicio").textContent).toContain("Activo");
  await click(button(container, "Volver a la Tienda"));
  expect(container.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe("ejercicio");
  expect(document.activeElement!.getAttribute("aria-label")).toBe("Ver ficha de Ejercicio");
});

it("every module has a page, and its screenshots exist", () => {
  expect(Object.keys(MODULE_DETAILS)).toEqual(STORE_MODULES.map((m) => m.id));
  for (const { file, alt } of Object.values(MODULE_DETAILS).flatMap((d) => d.screenshots)) {
    expect(alt).not.toBe("");
    expect(fs.existsSync(`public/store/${file}.webp`)).toBe(true);
  }
});

it("the title of the meeting template shows what was saved, and a note can be created right after", async () => {
  act(() => root.unmount());
  container.remove();
  meetingTitle = "Acta";
  await mount();
  await type('article[aria-label="Acta de reunión"] input', "Semanal ");
  await click(button(card("Acta de reunión"), "Guardar título"));
  expect(card("Acta de reunión").querySelector("input")!.value).toBe("Semanal");
  expect(button(card("Acta de reunión"), "Crear acta")!.disabled).toBe(false);
  expect(card("Acta de reunión").textContent).toContain("Título guardado");
});

it("going back to a list that no longer has the module leaves the focus in the search box", async () => {
  await click(button(container, "Disponibles 10"));
  await click(container.querySelector<HTMLElement>('[aria-label="Ver ficha de Ejercicio"]')!);
  expect(container.textContent).toContain("Archivo oficial: ejercicio.nvmodule");
  await click(button(container, "Instalar"));
  await click(button(container, "Volver a la Tienda"));
  expect(cards()).not.toContain("Ejercicio");
  expect(document.activeElement).toBe(container.querySelector('input[type="search"]'));
});

const VAULT = "/home/ana/Mi bóveda";
const dialog = () => container.querySelector<HTMLElement>('[role="dialog"]');
const uninstalls = () => invoke.mock.calls.filter(([m]) => m === "official_package_uninstall").map(([, args]) => args);
const askToUninstall = async () => {
  stored = { vault: VAULT, items: [{ path: ".notevault/finanzas", files: 1, bytes: 1200 }, { path: "Otra", files: 1240, bytes: 3_500_000 }] };
  await click(button(card("Finanzas"), "Desinstalar"));
};

it("a module without data is uninstalled without asking", async () => {
  await click(button(card("Finanzas"), "Desinstalar"));
  expect(dialog()).toBeNull();
  expect(uninstalls()).toEqual([["finanzas"]]);
});

it("with data it asks, and keeping it is the default", async () => {
  await askToUninstall();
  expect(uninstalls()).toEqual([]);
  expect(dialog()!.getAttribute("aria-label")).toBe("Desinstalar Finanzas");
  expect(dialog()!.querySelector<HTMLInputElement>("input:checked")!.closest("label")!.textContent).toContain("Conservar mis datos");
  await click(button(dialog()!, "Desinstalar"));
  expect(uninstalls()).toEqual([["finanzas"]]);
  expect(dialog()).toBeNull();
  expect(card("Finanzas").textContent).toContain("No instalado");
});

it("removing the data shows what goes and from which vault, and needs a second confirmation", async () => {
  await askToUninstall();
  await click(dialog()!.querySelectorAll<HTMLElement>('input[type="radio"]')[1]);
  await click(button(dialog()!, "Continuar"));
  expect(uninstalls()).toEqual([]);
  expect(dialog()!.contains(document.activeElement)).toBe(true);
  for (const text of [VAULT, ".notevault/finanzas", "1 archivo · 1,2 KB", "Otra", "1240 archivos · 3,5 MB", "papelera"]) expect(dialog()!.textContent).toContain(text);
  await click(button(dialog()!, "Desinstalar y mover los datos"));
  expect(uninstalls()).toEqual([["finanzas", { vault: VAULT, paths: [".notevault/finanzas", "Otra"] }]]);
  expect(useApp.getState().toasts.map((t) => [t.kind, t.text])).toEqual([["info", expect.stringContaining("Papelera")]]);
});

it("can go back or cancel at any step without uninstalling", async () => {
  await askToUninstall();
  await click(dialog()!.querySelectorAll<HTMLElement>('input[type="radio"]')[1]);
  await click(button(dialog()!, "Continuar"));
  await click(button(dialog()!, "Atrás"));
  expect(button(dialog()!, "Continuar")).toBeDefined();
  await click(button(dialog()!, "Cancelar"));
  expect(dialog()).toBeNull();
  expect(uninstalls()).toEqual([]);
  expect(card("Finanzas").textContent).toContain("Activo");
});

it("says so when the data could not be moved", async () => {
  moved = "failed";
  await askToUninstall();
  await click(dialog()!.querySelectorAll<HTMLElement>('input[type="radio"]')[1]);
  await click(button(dialog()!, "Continuar"));
  await click(button(dialog()!, "Desinstalar y mover los datos"));
  expect(useApp.getState().toasts.map((t) => [t.kind, t.text])).toEqual([["error", expect.stringContaining("siguen en la bóveda")]]);
});

const idea: CommunityModule = {
  id: "mis-ideas", name: "Mis ideas", description: "Apunta ideas.", author: "Ana", version: "1.0.0", permissions: ["notes:read"],
  file: "mis-ideas/mis-ideas-1.0.0.html", byteLength: 10, sha256: "a".repeat(64), status: "missing", newPermissions: [], canOpen: false,
};
const remount = async (module: Partial<CommunityModule>) => {
  act(() => root.unmount());
  container.remove();
  community = { modules: [{ ...idea, ...module }], offline: false };
  await mount();
};
const named = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name);
const ideaCard = () => document.querySelector('article[aria-label="Mis ideas"]')!;
const ideaButton = (name: string) => [...ideaCard().querySelectorAll("button")].find((b) => b.textContent === name);
const press = (button: HTMLElement | undefined) => act(async () => { button!.click(); });

it("a community module shows who made it and is installed only after accepting its permissions", async () => {
  await remount({});
  expect(ideaCard().textContent).toContain("de Ana");
  expect(ideaButton("Abrir")).toBeUndefined();
  await press(ideaButton("Instalar"));
  expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Leer todas tus notas");
  expect(invoke).not.toHaveBeenCalledWith("community_install", expect.anything());
  await press(named("Aceptar e instalar"));
  expect(invoke).toHaveBeenCalledWith("community_install", ["mis-ideas", idea.sha256]);
  await press(ideaButton("Abrir"));
  expect(document.querySelector("webview")!.getAttribute("src")).toBe("nvcommunity://mis-ideas/");
  await act(async () => { document.querySelector("webview")!.dispatchEvent(new Event("close")); });
  expect(document.querySelector("webview")).toBeNull();
  await press(named("Volver a abrir"));
  expect(document.querySelector("webview")).not.toBeNull();
  await press([...document.querySelectorAll("button")].find((b) => b.textContent!.includes("Volver a la Tienda")));
  expect(ideaCard()).not.toBeNull();
});

it("an update that asks for more shows only the new permissions, and a withdrawn module does not open", async () => {
  await remount({ status: "outdated", canOpen: true, permissions: ["notes:read", "notes:create"], newPermissions: ["notes:create"] });
  await press(ideaButton("Actualizar"));
  const text = document.querySelector('[role="dialog"]')!.textContent!;
  expect(text).toContain("Crear notas nuevas");
  expect(text).not.toContain("Leer todas tus notas");
  await press(named("Cancelar"));
  await remount({ status: "blocked", canOpen: false });
  expect(ideaCard().textContent).toContain("Se retiró esta versión");
  expect(ideaButton("Abrir")).toBeUndefined();
  expect(ideaButton("Desinstalar")).toBeDefined();
});
