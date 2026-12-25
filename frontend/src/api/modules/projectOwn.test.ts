import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { historyOf } from "../../core/projectHistory";
import { ProjectManager } from "../../core/projectManager";
import { EMPTY_FILTER } from "../../lib/projectFilter";
import type { Issue, Project, ProjectDetail } from "../../lib/types";
import { AppState } from "../appState";
import { projectsApi } from "./projects";

describe("what a project adapts to its team", () => {
  let root: string;
  let api: ReturnType<typeof projectsApi>;
  let pid: string;
  const detail = () => api.projects_get(pid) as unknown as ProjectDetail;
  const project = (): Project => detail().project;
  const make = (fields: Record<string, unknown>, p = pid) => api.projects_issue_create(p, fields) as unknown as Issue;
  const at = (id: string) => detail().issues.find((i) => i.id === id)!;
  const file = () => fs.readFileSync(new ProjectManager(root).projectPath(pid), "utf8");

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-own-"));
    api = projectsApi(new AppState(root));
    pid = (api.projects_create({ name: "Agencia" }) as { id: string }).id;
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("a project without any of it is stored and read as before", () => {
    expect(project()).toMatchObject({ types: [], fields: [], filters: [] });
    api.projects_update(pid, { types: [], fields: [], filters: [] });
    expect(file()).not.toMatch(/types|fields|filters/);
    expect(at(make({ title: "A" }).id).fields).toEqual({});
  });

  it("has types of its own; a renamed one takes its tasks and a removed one leaves them as tasks", () => {
    api.projects_update(pid, { types: [{ name: "Diseño, web", icon: "🎨", colour: "#ff9632" }, { name: "Trámite" }] });
    expect(() => api.projects_update(pid, { types: [{ name: "A" }, { name: "a" }] })).toThrow("ya existe");
    expect(project().types).toEqual([{ name: "Diseño, web", icon: "🎨", colour: "#ff9632" }, { name: "Trámite", icon: "●", colour: "#8b8b96" }]);
    const [a, b] = [make({ title: "A", type: "Diseño, web" }), make({ title: "B", type: "Trámite" })];
    expect(at(a.id)).toMatchObject({ type: "Diseño, web", icon: "🎨", type_colour: "#ff9632", card: true });
    expect(detail().stats.by_type).toContainEqual(["Diseño, web", 1]);
    expect(() => make({ title: "C", type: "Otro" })).toThrow("Tipo inválido");
    expect(() => api.projects_update(pid, { types: [{ name: "Tarea" }] })).toThrow("ya existe");
    expect(() => api.projects_update(pid, { types: [{ name: "Épica" }] })).toThrow("ya existe");
    api.projects_update(pid, { types: [{ name: "Arte", icon: "🎨", was: "Diseño, web" }] });
    expect([at(a.id).type, at(b.id).type]).toEqual(["Arte", "Tarea"]);
    api.projects_update(pid, { name: "Otra" });
    expect(project().types.map((t) => t.name)).toEqual(["Arte"]);
  });

  it("has fields of its own, of each kind, and their changes are in the history", () => {
    api.projects_update(pid, { fields: [
      { name: "Cliente", kind: "text", card: true }, { name: "Horas", kind: "number" }, { name: "Entrega", kind: "date" },
      { name: "Canal", kind: "list", options: ["Web", " Web ", "Radio, TV", ""] }, { name: "Pagado", kind: "check" },
    ] });
    const [client, hours, day, channel, paid] = project().fields.map((f) => f.id) as [string, string, string, string, string];
    expect(project().fields).toMatchObject([{ name: "Cliente", kind: "text", card: true }, { kind: "number", card: false }, { kind: "date" }, { options: ["Web", "Radio, TV"] }, { kind: "check" }]);
    const task = make({ title: "A", fields: { [client]: "  Ana, S.A. ", [hours]: "2,5", [day]: "2027-01-02", [channel]: "Web", [paid]: true, nada: "x" } });
    expect(at(task.id).fields).toEqual({ [client]: "Ana, S.A.", [hours]: 2.5, [day]: "2027-01-02", [channel]: "Web", [paid]: true });
    // Only what is sent changes.
    api.projects_issue_update(pid, task.id, { fields: { [client]: "Leo", [paid]: false } });
    expect(at(task.id).fields).toEqual({ [client]: "Leo", [hours]: 2.5, [day]: "2027-01-02", [channel]: "Web" });
    expect(historyOf(new ProjectManager(root), pid, task.id).slice(1).map((h) => [h.field, h.from, h.to])).toEqual([["own:Cliente", "Ana, S.A.", "Leo"], ["own:Pagado", "Sí", ""]]);
    for (const bad of [{ [hours]: "muchas" }, { [day]: "ayer" }, { [channel]: "Prensa" }]) expect(() => api.projects_issue_update(pid, task.id, { fields: bad })).toThrow();

    // The id stays with the field when it is renamed or moved.
    api.projects_update(pid, { fields: [{ id: hours, name: "Horas reales", kind: "number" }, { id: client, name: "Cliente", kind: "text" }] });
    expect(project().fields.map((f) => [f.id, f.name])).toEqual([[hours, "Horas reales"], [client, "Cliente"]]);
    expect(at(task.id).fields[hours]).toBe(2.5);
    for (const bad of [[{ name: "", kind: "text" }], [{ name: "A", kind: "text" }, { name: "a", kind: "text" }], [{ name: "A", kind: "raro" }], [{ name: "A", kind: "list", options: [] }]]) {
      expect(() => api.projects_update(pid, { fields: bad })).toThrow();
    }
  });

  it("keeps filters with a name", () => {
    api.projects_update(pid, { filters: [{ name: "Lo urgente", filter: { ...EMPTY_FILTER, priority: 4, overdue: true, raro: 1 } }] });
    const [saved] = project().filters;
    expect(saved).toEqual({ id: saved!.id, name: "Lo urgente", filter: { ...EMPTY_FILTER, priority: 4, overdue: true } });
    // What is not used is not written.
    expect(file()).not.toContain("person");
    expect(() => api.projects_update(pid, { filters: [{ name: " ", filter: {} }] })).toThrow("nombre");
  });

  describe("changes in several tasks at once", () => {
    const change = (ids: string[], fields: Record<string, unknown>) => api.projects_issues_update(pid, ids, fields);

    it("changes all of them, and only what is asked", () => {
      const ids = ["A", "B"].map((title) => make({ title, labels: ["viejo"] }).id);
      expect(change([...ids, ids[0]!], { status: "Hecho", priority: 4, add_labels: ["nuevo", "viejo"] })).toEqual({ changed: 2, skipped: 0 });
      for (const id of ids) expect(at(id)).toMatchObject({ status: "Hecho", done: true, priority: 4, labels: ["viejo", "nuevo"] });
      change(ids, { remove_labels: ["viejo"] });
      expect(at(ids[1]!)).toMatchObject({ labels: ["nuevo"], priority: 4 });
    });

    it("changes none when something is wrong", () => {
      const a = make({ title: "A" });
      expect(() => change([a.id, "x0"], { priority: 4 })).toThrow();
      expect(() => change([a.id], { priority: 4, status: "Nada" })).toThrow();
      expect(() => change([], { priority: 4 })).toThrow();
      expect(() => change([a.id], { title: "Todas iguales" })).toThrow();
      expect(at(a.id).priority).toBe(2);
    });

    it("leaves out the ones a change is not for", () => {
      pid = (api.projects_create({ name: "Web", template: "software", cycle_weeks: 1 }) as { id: string }).id;
      const epic = make({ title: "Épica", type: "Submeta" });
      const task = make({ title: "A", parent: epic.id });
      const sub = make({ title: "Sub", type: "Subtarea", parent: task.id });
      const [cycle] = detail().cycles;
      const version = api.projects_version_save(pid, "", { name: "1.0" }) as { id: string };
      expect(change([epic.id, task.id, sub.id], { cycle: cycle!.id })).toEqual({ changed: 1, skipped: 2 });
      expect(change([epic.id, task.id, sub.id], { version: version.id })).toEqual({ changed: 1, skipped: 2 });
      expect([at(epic.id).version, at(task.id).version, at(sub.id).version]).toEqual(["", version.id, ""]);
      // Nothing goes inside itself, nor inside what hangs from it.
      expect(change([epic.id, task.id], { parent: task.id })).toEqual({ changed: 0, skipped: 2 });
      expect(at(epic.id).parent).toBe("");
      const other = make({ title: "Otra épica", type: "Submeta" });
      expect(change([task.id, epic.id], { parent: other.id })).toEqual({ changed: 1, skipped: 1 });
      expect([at(task.id).parent, at(epic.id).parent]).toEqual([other.id, ""]);
    });

    it("deletes them with what hangs from them, to the trash", () => {
      const a = make({ title: "A" });
      const sub = make({ title: "Sub", type: "Subtarea", parent: a.id });
      const b = make({ title: "B" });
      expect(api.projects_issues_delete(pid, [a.id, sub.id])).toEqual({ changed: 2 });
      expect(detail().issues.map((i) => i.id)).toEqual([b.id]);
      expect(fs.readdirSync(path.join(root, ".notevault", ".papelera"), { recursive: true }).join()).toContain(a.id);
    });
  });
});
