// @vitest-environment jsdom
// Settings as the control center: its sections, the search, and what each control really calls.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const calls: Array<[string, ...unknown[]]> = [];
const answers: Record<string, unknown> = {};
(window as unknown as { nv: unknown }).nv = { invoke: async (method: string, args: unknown[]) => {
  calls.push([method, ...args]);
  const answer = answers[method];
  if (answer instanceof Error) throw answer;
  return typeof answer === "function" ? (answer as (...a: unknown[]) => unknown)(...args) : answer ?? {};
} };

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useApp } from "../../store/app";
import { useSettingsDialog, useVaultDialog, type SettingsSection } from "../../store/panelToggles";
import { SECTIONS, SettingsDialog } from "./SettingsDialog";

let root: Root;
const notes = { daily_folder: "Diario", templates_folder: "Plantillas", daily_template: "", templates: [{ name: "Día.md", title: "Día" }] };
const ai = { provider: "openai", base_url: "http://x", model: "m", has_key: false, temperature: 0.3, max_tokens: 800, include_note: true };
const settle = () => act(async () => { await new Promise((ok) => setTimeout(ok, 20)); });
const show = async (section: SettingsSection) => { await act(async () => { useSettingsDialog.getState().show(section); }); await settle(); };
const dialog = () => document.querySelector('[role="dialog"]')!;
const heading = () => dialog().querySelector("h2")!.textContent;
const nav = () => [...dialog().querySelectorAll("nav button")].map((b) => b.textContent);
const button = (name: string) => [...dialog().querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent)!.trim() === name)!;
const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); await settle(); };
const type = async (el: HTMLInputElement | HTMLSelectElement, value: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
};
const field = <T extends HTMLElement = HTMLInputElement>(label: string) => dialog().querySelector<T>(`[aria-label="${label}"]:not(section)`)!;
const sent = (method: string) => calls.filter(([m]) => m === method).map(([, ...args]) => args);

beforeEach(async () => {
  Element.prototype.scrollIntoView = () => undefined;
  for (const k of Object.keys(answers)) delete answers[k];
  Object.assign(answers, {
    chat_skills: { skills: [{ id: "tareas", name: "Tareas", allowed: true }, { id: "notas", name: "Notas", allowed: "see" }, { id: "metas", name: "Metas", allowed: null }], local: false, provider: "OpenAI" },
    chat_skills_save: { ok: true }, chat_browse_alone: (next = true) => next,
    note_settings: notes, note_settings_set: (patch: object) => ({ ...notes, ...patch }), stats: { notes: 3 },
    ai_settings: { config: ai, providers: [{ key: "openai", label: "OpenAI", hint: "", bridge: false, default_url: "", default_model: "", default_models: [] }], models: [] },
    ai_settings_save: (patch: object) => ({ ...ai, ...patch }), ai_detect: [],
    study_review_settings: { enabled: true, hour: 9 }, study_review_settings_set: (next: object) => next,
    get_rendering: { mode: "auto", angle: "default", liteEffects: false, reduceMotion: false }, set_rendering: {},
    gpu_status: { features: {}, active: [], angle: "" }, zoom_percent: 100, zoom_set: 110,
    skills_list: { maxPast: 3, subjects: [{ subject: "Mate", skills: [{ subject: "Mate", kind: "theory", file: "f", version: "a", reads: 9, words: 1, updatedAt: null, past: [] }] }] },
    web_search_engine: (next = "google") => next, skills_get: { text: "x" }, skills_custom_list: [],
    app_about: { version: "0.2.0", updates: true }, app_update_check: "latest",
  });
  useApp.setState({ info: { vault_name: "Mi vault", vault_path: "/v", mentor_available: true } as never, toasts: [] });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => { root.render(<SettingsDialog />); useSettingsDialog.getState().set(true); });
  await settle();
  calls.length = 0;
});
afterEach(async () => {
  await act(async () => { useSettingsDialog.getState().set(false); useVaultDialog.getState().set(false); root.unmount(); });
  document.body.innerHTML = "";
});

describe("the window", () => {
  it("opens on the vault, with the technical sections last", () => {
    expect(heading()).toBe("General");
    expect(dialog().textContent).toContain("Mi vault");
    expect(nav()).toEqual(["General", "Apariencia", "Inteligencia artificial", "Avisos", "Atajos de teclado", "Módulos", "Mentor", "Rendimiento", "Acerca de"]);
  });

  it("moves between sections, and tells which one is open", async () => {
    await click(button("Apariencia"));
    expect(heading()).toBe("Apariencia");
    expect(dialog().querySelector('nav [aria-current="page"]')!.textContent).toBe("Apariencia");
  });

  it("unfolds what is inside the AI section, and folds it again", async () => {
    const ai = () => button("Inteligencia artificial");
    expect(ai().getAttribute("aria-expanded")).toBe("false");
    await click(ai());
    expect(heading()).toBe("Inteligencia artificial");
    expect(ai().getAttribute("aria-expanded")).toBe("true");
    expect(nav().slice(2, 5)).toEqual(["Inteligencia artificial", "Permisos", "Instrucciones"]);
    // From one of the parts it goes back to the section, without folding it.
    await click(button("Permisos"));
    expect(heading()).toBe("Permisos");
    await click(ai());
    expect(heading()).toBe("Inteligencia artificial");
    expect(nav()).toContain("Permisos");
    await click(ai());
    expect(nav()).not.toContain("Permisos");
    expect(button("General").hasAttribute("aria-expanded")).toBe(false);
  });

  it("is unfolded when it opens on one of the parts, also from the search", async () => {
    await show("instructions");
    expect(dialog().querySelector('nav [aria-current="page"]')!.textContent).toBe("Instrucciones");
    await click(button("Inteligencia artificial"));
    await click(button("Inteligencia artificial"));
    expect(nav()).not.toContain("Permisos");
    await type(field("Buscar en la configuración"), "navegar solo");
    await click(dialog().querySelector<HTMLElement>('[data-testid="settings-result"]')!);
    expect(dialog().querySelector('nav [aria-current="page"]')!.textContent).toBe("Permisos");
  });

  it("opens straight on the section it is asked for, and on the first one the next time", async () => {
    await show("ai");
    expect(heading()).toBe("Inteligencia artificial");
    await act(async () => { useSettingsDialog.getState().set(false); });
    await act(async () => { useSettingsDialog.getState().set(true); });
    await settle();
    expect(heading()).toBe("General");
  });

  it("has no Mentor section without the module, not even when asked for it", async () => {
    await act(async () => { useApp.setState({ info: { vault_name: "v", mentor_available: false } as never }); });
    await show("mentor");
    expect(nav()).not.toContain("Mentor");
    expect(heading()).toBe("General");
  });
});

describe("the search", () => {
  const results = () => [...dialog().querySelectorAll('[data-testid="settings-result"]')].map((b) => b.textContent);

  it("finds a setting without accents or capitals, and takes you to it", async () => {
    await type(field("Buscar en la configuración"), "TAMANO DE");
    expect(results()).toEqual(["Tamaño de la interfazApariencia"]);
    await click(dialog().querySelector<HTMLElement>('[data-testid="settings-result"]')!);
    expect(heading()).toBe("Apariencia");
    expect(field("Buscar en la configuración").value).toBe("");
    expect(dialog().querySelector("[data-found]")!.textContent).toContain("Tamaño de la interfaz");
  });

  it("says so when there is nothing, and does not offer what belongs to a missing module", async () => {
    await type(field("Buscar en la configuración"), "modo testing");
    expect(results()).toHaveLength(1);
    await act(async () => { useApp.setState({ info: { vault_name: "v", mentor_available: false } as never }); });
    expect(results()).toEqual([]);
    expect(dialog().textContent).toContain("Nada coincide");
  });

  it("the settings of the browser are there only while it is installed", async () => {
    const settings = ["Buscador", "Navegar solo"];
    for (const [i, id] of (["general", "permissions"] as const).entries()) {
      await act(async () => { useApp.setState({ info: { vault_name: "v" } as never }); });
      await show(id);
      expect(dialog().querySelector(`[data-setting="${settings[i]}"]`)).not.toBeNull();
      await act(async () => { useApp.setState({ info: { vault_name: "v", web_available: false } as never }); });
      expect(dialog().querySelector(`[data-setting="${settings[i]}"]`)).toBeNull();
      await type(field("Buscar en la configuración"), settings[i]!);
      expect(results()).toEqual([]);
    }
  });

  it.each(SECTIONS.map((s) => [s.id, s] as const))("only lists settings that are in %s", async (id, section) => {
    await show(id);
    for (const setting of section.settings) expect(dialog().querySelector(`[data-setting="${setting}"]`), setting).not.toBeNull();
  });
});

describe("what the chat may do", () => {
  const chosen = (group: string) => field<HTMLElement>(group).querySelector('[aria-pressed="true"]')!.textContent;
  const pick = (group: string, option: string) => click([...field<HTMLElement>(group).querySelectorAll("button")].find((b) => b.textContent === option)!);

  it("shows the three levels, where the data goes, and saves the one that is chosen", async () => {
    await show("permissions");
    expect([chosen("Tareas"), chosen("Notas"), chosen("Metas")]).toEqual(["Ver y proponer", "Solo ver", "Nada"]);
    expect(dialog().textContent).toContain("se envía a OpenAI");
    await pick("Tareas", "Solo ver");
    await pick("Metas", "Ver y proponer");
    await pick("Notas", "Nada");
    expect(sent("chat_skills_save")).toEqual([[{ tareas: "see" }], [{ metas: true }], [{ notas: false }]]);
  });

  it("never lets it browse alone without asking: each task, or not at all", async () => {
    await show("permissions");
    expect([...field<HTMLElement>("Navegar solo").querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Preguntar en cada tarea", "Nunca"]);
    await pick("Navegar solo", "Nunca");
    expect(sent("chat_browse_alone").at(-1)).toEqual([false]);
    expect(chosen("Navegar solo")).toBe("Nunca");
  });

  it("keeps the open note to itself, and saving the connection does not bring it back", async () => {
    await show("ai");
    await show("permissions");
    await click(field("Enviar la nota abierta"));
    expect(sent("ai_settings_save")).toEqual([[{ include_note: false }]]);
    await show("ai");
    await click(button("Guardar"));
    expect(sent("ai_settings_save").at(-1)![0]).not.toHaveProperty("include_note");
  });
});

describe("what the controls do", () => {
  it("saves the folder of the daily notes on Enter, once", async () => {
    const input = field("Carpeta de las notas diarias");
    await type(input, "Bitácora");
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    await settle();
    await act(async () => { input.focus(); input.blur(); });
    await settle();
    expect(sent("note_settings_set")).toEqual([[{ daily_folder: "Bitácora" }]]);
  });

  it("goes back to the saved folder when the new one is refused", async () => {
    answers.note_settings_set = new Error("Ruta inválida.");
    const input = field("Carpeta de las plantillas");
    await type(input, "../x");
    await act(async () => { input.focus(); input.blur(); });
    await settle();
    expect(input.value).toBe("Plantillas");
    expect(useApp.getState().toasts.at(-1)).toMatchObject({ kind: "error" });
  });

  it("chooses the template of the daily note", async () => {
    await type(field<HTMLSelectElement>("Plantilla de la nota diaria") as never, "Día.md");
    await settle();
    expect(sent("note_settings_set")).toEqual([[{ daily_template: "Día.md" }]]);
  });

  it("chooses where to search", async () => {
    const engine = () => field<HTMLSelectElement>("Buscador");
    expect(engine().value).toBe("google");
    await type(engine() as never, "duckduckgo");
    await settle();
    expect(sent("web_search_engine")).toEqual([["duckduckgo"]]);
    expect(engine().value).toBe("duckduckgo");
  });

  it("gives way to the window of the vaults", async () => {
    await click(button("Cambiar de vault"));
    expect(useSettingsDialog.getState().open).toBe(false);
    expect(useVaultDialog.getState().open).toBe(true);
  });

  it("changes the size, the theme and the animations", async () => {
    await show("appearance");
    await click(button("Agrandar"));
    expect(sent("zoom_set")).toEqual([["in"]]);
    expect(field("Tamaño actual").textContent).toBe("110 %");
    await click(button("Claro"));
    expect(useApp.getState().theme).toBe("light");
    await click(button("Reducir animaciones"));
    expect(sent("set_rendering")).toEqual([[{ reduceMotion: true }]]);
    expect(button("Reducir animaciones").getAttribute("aria-checked")).toBe("true");
  });

  it("keeps the AI settings, and what was being written while looking at another section", async () => {
    await show("ai");
    await type([...dialog().querySelectorAll("input")].find((i) => i.value === "m")!, "otro");
    await click(button("Apariencia"));
    await click(button("Inteligencia artificial"));
    await click(button("Guardar"));
    expect(sent("ai_settings_save")).toEqual([[expect.objectContaining({ model: "otro" })]]);
    expect(dialog().textContent).toContain("Guardado");
  });

  it("changes the review reminders", async () => {
    await show("reminders");
    await click(button("Repasos pendientes"));
    expect(sent("study_review_settings_set")).toEqual([[{ enabled: false, hour: 9 }]]);
    expect(field<HTMLSelectElement>("Avisar a partir de las").disabled).toBe(true);
  });

  it("asks to restart only when the change needs it", async () => {
    await show("performance");
    expect(dialog().textContent).not.toContain("Reiniciar ahora");
    await click(button("Procesador"));
    expect(dialog().textContent).toContain("Reiniciar ahora");
    await click(button("Automático"));
    expect(dialog().textContent).not.toContain("Reiniciar ahora");
  });

  it("tells the version, and looks for a new one", async () => {
    await show("about");
    expect(dialog().textContent).toContain("Versión 0.2.0");
    await click(button("Buscar ahora"));
    expect(dialog().textContent).toContain("Tienes la última versión.");
  });

  it("offers the download when this copy does not update itself", async () => {
    answers.app_about = { version: "0.2.0", updates: false };
    await show("about");
    expect(button("Buscar ahora")).toBeUndefined();
    await click(button("Ver la última versión"));
    expect(sent("open_external")).toEqual([[expect.stringContaining("/releases")]]);
  });
});
