// @vitest-environment jsdom
// The window of a task saves only what is changed in it, and never takes for saved what failed.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Issue, ProjectDetail } from "../../lib/types";

const issueUpdate = vi.fn();
vi.mock("../../lib/bridge", async (load) => ({
  ...(await load<object>()),
  api: new Proxy({}, { get: (_, k) => (k === "issueUpdate" ? issueUpdate : () => Promise.resolve({ comments: [], history: [] })) }),
}));
const { useProjects } = await import("../../store/projects");
const { useApp } = await import("../../store/app");
const { IssuePeek } = await import("./IssuePeek");

const issue = {
  id: "x1", project: "p1", number: 1, key: "WEB-1", type: "Tarea", icon: "", type_colour: "#888888", parent: "", title: "Portada", status: "Por hacer",
  priority: 2, order: 1, estimate_min: 30, labels: [], created: null, start: null, due: null, due_time: "", repeat: "", repeat_until: null, in_calendar: false,
  reminder: null, done_at: null, attachments: [], updated: null, description: "Texto", children: [], done: false, overdue: false, linked_folder: "", linked_notes: [],
  cycle: "", carried: 0, card: true, assignee: "", blocked_by: [], blocked: false, points: null, severity: "", colour: "", criteria: [], fields: {},
} as unknown as Issue;

let host: HTMLDivElement;
let root: Root;
const title = () => document.querySelector<HTMLTextAreaElement>('[aria-label="Título de la tarea"]')!;
const description = () => document.querySelector<HTMLTextAreaElement>('[aria-label="Descripción"]')!;
const type = (el: HTMLTextAreaElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
const save = () => act(async () => { [...document.querySelectorAll("button")].find((b) => b.textContent === "Guardar")!.click(); });

beforeEach(async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  issueUpdate.mockReset().mockImplementation(async (_p: string, _x: string, fields: object) => ({ ...issue, ...fields }));
  useProjects.setState({
    openId: "p1", issueId: "x1", reload: async () => undefined,
    detail: { project: { id: "p1", key: "WEB", columns: ["Por hacer", "Hecho"], done_column: "Hecho", cycle_weeks: null, types: [], fields: [] }, issues: [issue], cycles: [], people: [], versions: [], me: null } as unknown as ProjectDetail,
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<IssuePeek />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("sends only what was changed, also when it is emptied, and nothing when nothing was", async () => {
  await save();
  expect(issueUpdate).not.toHaveBeenCalled();
  await type(description(), "");
  await save();
  expect(issueUpdate.mock.calls).toEqual([["p1", "x1", { description: "" }]]);
  await save();
  expect(issueUpdate).toHaveBeenCalledTimes(1);
});

const show = (kind: string, task: Partial<Issue>) => act(async () => {
  const detail = useProjects.getState().detail!;
  useProjects.setState({ detail: { ...detail, project: { ...detail.project, kind }, issues: [{ ...issue, ...task }] } });
});

it("a software project has points, criteria and the form of its types; the others do not", async () => {
  const has = (label: string) => document.querySelector(`[aria-label="${label}"]`) !== null;
  expect(["Puntos", "Gravedad", "Añadir criterio"].map(has)).toEqual([false, false, false]);
  await show("software", { id: "x2", type: "Error", description: "" });
  await act(async () => useProjects.setState({ issueId: "x2" }));
  expect(["Puntos", "Gravedad", "Añadir criterio"].map(has)).toEqual([true, true, true]);
  await act(async () => { [...document.querySelectorAll("button")].find((b) => b.textContent === "Usar la plantilla de error")!.click(); });
  expect(description().value).toContain("### Qué se esperaba");
  await show("software", { id: "x3", type: "Submeta" });
  await act(async () => useProjects.setState({ issueId: "x3" }));
  expect(["Puntos", "Gravedad", "Añadir criterio", "Añadir historia"].map(has)).toEqual([false, false, false, true]);
});

it("finishing with criteria left says so, and saves it", async () => {
  const notes: string[] = [];
  useApp.setState({ toast: (_kind: string, text: string) => { notes.push(text); } } as never);
  const criteria = [{ text: "Funciona", done: false }];
  await show("software", { id: "x4", criteria });
  await act(async () => useProjects.setState({ issueId: "x4" }));
  issueUpdate.mockImplementation(async (_p: string, _x: string, fields: object) => ({ ...issue, criteria, ...fields, status: "Hecho", done: true }));
  await type(title(), "Portada lista");
  await save();
  expect(notes).toEqual(["WEB-1 se terminó con 1 criterio sin marcar."]);
});

it("sends again what could not be saved", async () => {
  issueUpdate.mockRejectedValueOnce(new Error("disco lleno"));
  await type(title(), "Portada nueva");
  await save();
  expect(document.body.textContent).toContain("disco lleno");
  await save();
  expect(issueUpdate.mock.calls.map((c) => c[2])).toEqual([{ title: "Portada nueva" }, { title: "Portada nueva" }]);
});
