// @vitest-environment jsdom
// What the window that creates a task sends for each type of a software project.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Issue, ProjectDetail } from "../../lib/types";

const issueCreate = vi.fn();
vi.mock("../../lib/bridge", async (load) => ({
  ...(await load<object>()),
  api: new Proxy({}, { get: (_, k) => (k === "issueCreate" ? issueCreate : () => Promise.resolve([])) }),
}));
const { useProjects } = await import("../../store/projects");
const { CreateIssueDialog } = await import("./ProjectDialogs");

const TYPES = ["Submeta", "Tarea", "Subtarea", "Error", "Mejora", "Historia"];
const epic = { id: "e", type: "Submeta", key: "WEB-1", title: "Pagos", icon: "", criteria: [], children: [] } as unknown as Issue;
const detail = (kind: string) => ({
  project: { id: "p1", key: "WEB", columns: ["Por hacer", "Hecho"], done_column: "Hecho", cycle_weeks: null, kind, types: [], fields: [] }, issues: [epic], cycles: [], people: [], me: null,
  versions: [{ id: "v1", name: "1.0", released: "2026-12-01" }, { id: "v2", name: "1.1", released: null }],
}) as unknown as ProjectDetail;

let host: HTMLDivElement;
let root: Root;
const field = (label: string) => [...document.querySelectorAll("label")].find((l) => l.textContent!.startsWith(label))?.querySelector<HTMLInputElement>("input, select, textarea") ?? null;
const write = (label: string, value: string) => act(async () => {
  const el = field(label)!;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
});
const create = () => act(async () => { [...document.querySelectorAll("button")].find((b) => b.textContent === "Crear")!.click(); });
const open = (kind: string, creating: object) => act(async () => useProjects.setState({ detail: detail(kind), creating: creating as never }));

beforeEach(async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  issueCreate.mockReset().mockResolvedValue({ id: "n" });
  useProjects.setState({ openId: "p1", reload: async () => undefined, meta: { types: TYPES, type_icons: {}, palette: ["#111111", "#222222"] } as never });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<CreateIssueDialog />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("writes a story with its form, points and criteria", async () => {
  await open("software", { parent: "e" });
  expect(field("Tipo")!.value).toBe("Historia");
  await write("Título", "Pagar con tarjeta");
  await write("Como", "clienta");
  await write("Quiero", "pagar con tarjeta");
  await write("Puntos", "5");
  // Only to a version that is not out yet.
  expect([...field("Versión")!.querySelectorAll("option")].map((o) => o.textContent)).toEqual(["Sin versión", "1.1"]);
  await write("Versión", "v2");
  await write("Criterios", "Acepta Visa\nAvisa si falla");
  // Something else changed meanwhile: what is written here stays.
  await act(async () => useProjects.setState({ detail: detail("software") }));
  await create();
  expect(issueCreate.mock.calls[0]![1]).toMatchObject({
    type: "Historia", parent: "e", points: 5, version: "v2", description: "**Como** clienta\n**quiero** pagar con tarjeta",
    criteria: [{ text: "Acepta Visa", done: false }, { text: "Avisa si falla", done: false }],
  });
});

it("writes a bug with its severity, and an epic with its colour and nothing else", async () => {
  await open("software", { type: "Error" });
  await write("Gravedad", "Alta");
  await write("Pasos", "Abrir\nPulsar");
  await write("Qué pasó", "Se cierra");
  await create();
  expect(issueCreate.mock.calls[0]![1]).toMatchObject({ severity: "Alta", description: "### Pasos para repetirlo\n1. Abrir\n2. Pulsar\n\n### Qué pasó\nSe cierra" });
  await open("software", { type: "Submeta" });
  await create();
  expect(issueCreate.mock.calls[1]![1]).toEqual({ title: "Nueva tarea", type: "Submeta", status: "Por hacer", parent: "", priority: 2, colour: "#222222" });
});

it("any other project asks and sends what it always did", async () => {
  await open("", { parent: "e" });
  expect([...field("Tipo")!.querySelectorAll("option")].map((o) => o.value)).toEqual(TYPES.slice(0, 5));
  expect([field("Puntos"), field("Criterios"), field("Como"), field("Versión")]).toEqual([null, null, null, null]);
  await create();
  expect(issueCreate.mock.calls[0]![1]).toEqual({ title: "Nueva tarea", type: "Tarea", status: "Por hacer", parent: "e", priority: 2 });
});
