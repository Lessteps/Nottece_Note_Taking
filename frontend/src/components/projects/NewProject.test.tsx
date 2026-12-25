// @vitest-environment jsdom
// What the window of a new project shows of each template, and what it sends.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PROJECT_KINDS } from "../../lib/projectKinds";

const projectsCreate = vi.fn();
vi.mock("../../lib/bridge", async (load) => ({
  ...(await load<object>()),
  api: new Proxy({}, { get: (_, k) => (k === "projectsCreate" ? projectsCreate : () => Promise.resolve([])) }),
}));
const { useProjects } = await import("../../store/projects");
const { NewProjectWizard } = await import("./NewProject");

let host: HTMLDivElement;
let root: Root;
const buttons = () => [...document.querySelectorAll("button")];
const click = (name: string | RegExp) => act(async () => { buttons().find((b) => (typeof name === "string" ? b.textContent!.trim() === name : name.test(b.textContent!)))!.click(); });
const field = (label: string) => [...document.querySelectorAll("label")].find((l) => l.textContent!.startsWith(label))!.querySelector<HTMLInputElement>("input, select, textarea")!;
const write = (el: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
});
const preview = () => document.querySelector("[aria-label='Así va a quedar']")!;
const sent = () => projectsCreate.mock.calls[0]![0] as Record<string, any>;

beforeEach(async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  projectsCreate.mockReset().mockResolvedValue({ id: "n" });
  useProjects.setState({
    editing: "", startKind: "", cards: [], areas: [], loadAll: async () => undefined, open: async () => undefined,
    meta: { statuses: ["Planeado", "En curso"], palette: ["#2383e2", "#4ade80"], types: [], type_icons: { Tarea: "▣", Historia: "📗" }, default_columns: [] } as never,
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<NewProjectWizard />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("asks first what is going to be started, with everything there is", () => {
  for (const k of PROJECT_KINDS) expect(document.body.textContent, k.id).toContain(k.name);
  expect(buttons().some((b) => b.textContent === "Crear proyecto")).toBe(false);
});

it("shows the project as it is going to be, and creates that one", async () => {
  await click(/^.*Marketing/);
  await write(field("Nombre"), "Verano");
  await write(field("¿Qué quieres lograr?"), "Mil personas");
  expect(preview().textContent).toContain("Verano");
  expect(preview().textContent).toContain("En producción");
  expect(preview().textContent).toContain("Escribir el mensaje principal");
  await click("Crear proyecto");
  expect(sent()).toMatchObject({ name: "Verano", description: "Mil personas", template: "marketing", with_tasks: true, cycle_weeks: 1, icon: "📣", colour: "#fb7185", kind: "" });
  expect(sent().types.map((t: any) => t.name)).toEqual(["Publicación", "Diseño"]);
  expect(sent().fields.map((f: any) => f.name)).toEqual(["Canal", "Público"]);
  expect(sent().rules).toHaveLength(3);
});

it("brings only what is wanted: a rule about a type that is not there goes too", async () => {
  await click(/^.*Evento/);
  await act(async () => { field("Empezar con").click(); });
  await act(async () => { field("Tipos y campos").click(); });
  expect(preview().textContent).not.toContain("Enviar las invitaciones");
  await click("Crear proyecto");
  expect(sent()).toMatchObject({ with_tasks: false, types: [], fields: [] });
  expect(sent().rules.map((r: any) => r.when)).toEqual(["overdue"]);
});

it("the rules follow a column that takes another name", async () => {
  await click(/^.*Software/);
  await write([...document.querySelectorAll<HTMLInputElement>("input")].find((i) => i.value === "En revisión")!, "QA");
  await click("Crear proyecto");
  expect(sent().columns).toEqual(["Por hacer", "En curso", "QA", "Hecho"]);
  expect(sent().rules.find((r: any) => r.when === "subtasks").to).toBe("QA");
  expect(sent()).toMatchObject({ kind: "software", cycle_weeks: 2 });
});

it("a change of template keeps what was written and not what the other one brought", async () => {
  await click(/^.*Software/);
  await write(field("Nombre"), "Casa");
  await click("Cambiar plantilla");
  await click(/^.*En blanco/);
  expect(field("Nombre").value).toBe("Casa");
  await click("Crear proyecto");
  expect(sent()).toMatchObject({ name: "Casa", template: "blanco", icon: "", kind: "", cycle_weeks: 0, types: [], fields: [], rules: [] });
});

it("opens straight in the template it was asked with", async () => {
  await act(async () => useProjects.getState().setEditing(null));
  await act(async () => useProjects.getState().setEditing("", "clases"));
  expect(preview().textContent).toContain("Por entregar");
});
