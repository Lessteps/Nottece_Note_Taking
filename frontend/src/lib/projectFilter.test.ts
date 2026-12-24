import { expect, it } from "vitest";
import { EMPTY_FILTER, isEmptyFilter, matcher, parseFilters, sameFilter } from "./projectFilter";
import type { Issue, ProjectDetail } from "./types";

const issue = (o: Partial<Issue>) => ({ id: "x", key: "W-1", title: "Portada", description: "", type: "Tarea", parent: "", labels: [], priority: 2, assignee: "", version: "", due: null, done: false, overdue: false, fields: {}, children: [], ...o }) as Issue;
const list = [
  issue({ id: "e", key: "W-1", type: "Submeta", title: "Pagos", children: ["a"] }),
  issue({ id: "a", key: "W-2", title: "Tarjeta", parent: "e", priority: 4, labels: ["web"], assignee: "u1", version: "v1", children: ["s"], fields: { f1: "Radio", f2: true } }),
  issue({ id: "s", key: "W-3", type: "Subtarea", title: "Icono", parent: "a", overdue: true, due: "2026-12-01" }),
  issue({ id: "b", key: "W-4", type: "Error", title: "Caída", description: "Al pagar", due: "2026-12-27" }),
  issue({ id: "c", key: "W-5", done: true, due: "2026-12-26" }),
];
const detail = { issues: list, project: { fields: [{ id: "f1", name: "Canal", kind: "list", options: [] }, { id: "f2", name: "Pagado", kind: "check" }] } } as unknown as ProjectDetail;
const found = (f: object) => list.filter(matcher({ ...EMPTY_FILTER, ...f }, detail, "2026-12-24")).map((i) => i.id);

it("shows what passes every condition", () => {
  expect(found({})).toEqual(["e", "a", "s", "b", "c"]);
  expect(found({ q: "PAGA" })).toEqual(["b"]);
  expect(found({ q: "w-2" })).toEqual(["a"]);
  expect(found({ q: "web" })).toEqual(["a"]);
  expect(found({ type: "Error" })).toEqual(["b"]);
  expect(found({ priority: 4, person: "u1" })).toEqual(["a"]);
  expect(found({ person: "nadie", type: "Tarea" })).toEqual(["c"]);
  expect(found({ label: "web" })).toEqual(["a"]);
  expect(found({ version: "v1" })).toEqual(["a"]);
  // Everything that hangs from it, not only what is right under it.
  expect(found({ goal: "e" })).toEqual(["a", "s"]);
  expect(found({ overdue: true })).toEqual(["s"]);
  // Up to Sunday, and still to be done.
  expect(found({ week: true })).toEqual(["s", "b"]);
  expect(found({ own: { f1: "Radio" } })).toEqual(["a"]);
  expect(found({ own: { f2: "sí" } })).toEqual(["a"]);
  expect(found({ own: { f2: "no" } })).toEqual(["e", "s", "b", "c"]);
  // A field that is gone does not hide everything.
  expect(found({ own: { f9: "x" } })).toHaveLength(5);
  expect(found({ type: "Error", priority: 4 })).toEqual([]);
});

it("reads saved filters, whatever is in the file", () => {
  expect(parseFilters(null)).toEqual([]);
  expect(parseFilters([{ id: "f1", name: "Errores", filter: { type: "Error", priority: "x", own: { a: "1", b: 2 } } }, { id: "f2" }, 3])).toEqual([
    { id: "f1", name: "Errores", filter: { ...EMPTY_FILTER, type: "Error", own: { a: "1" } } },
  ]);
});

it("knows when a filter is empty or the same as another", () => {
  expect(isEmptyFilter({ ...EMPTY_FILTER, own: { a: "" } })).toBe(true);
  expect(isEmptyFilter({ ...EMPTY_FILTER, week: true })).toBe(false);
  expect(sameFilter({ ...EMPTY_FILTER, own: { a: "", b: "1" } }, { ...EMPTY_FILTER, own: { b: "1" } })).toBe(true);
  expect(sameFilter({ ...EMPTY_FILTER, q: "a" }, EMPTY_FILTER)).toBe(false);
});
