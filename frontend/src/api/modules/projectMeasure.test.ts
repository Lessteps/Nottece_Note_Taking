import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, todayIso } from "../../core/dates";
import { cyclesOf, rollCycles, saveCycle, startCycles } from "../../core/projectCycles";
import { historyOf } from "../../core/projectHistory";
import { ProjectManager } from "../../core/projectManager";
import type { Issue, ProjectDetail, ProjectVersion, TaskTime } from "../../lib/types";
import { AppState } from "../appState";
import { projectsApi } from "./projects";

const TODAY = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());

describe("planning and measuring a software project", () => {
  let root: string;
  let api: ReturnType<typeof projectsApi>;
  let pid: string;
  const pm = () => new ProjectManager(root);
  const detail = () => api.projects_get(pid) as unknown as ProjectDetail;
  const make = (fields: Record<string, unknown>) => api.projects_issue_create(pid, fields) as unknown as Issue;
  const version = (fields: Record<string, unknown>, id = "") => api.projects_version_save(pid, id, fields) as unknown as ProjectVersion;
  const at = (id: string) => detail().issues.find((i) => i.id === id)!;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-measure-"));
    api = projectsApi(new AppState(root));
    pid = (api.projects_create({ name: "Web", template: "software" }) as { id: string }).id;
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("a version gathers tasks, and publishing it takes what is left where it is told", () => {
    const one = version({ name: "1.1", date: "2027-01-15", description: "Pagos" });
    const two = version({ name: "1.2" });
    expect(detail().versions).toEqual([
      { id: one.id, name: "1.1", date: "2027-01-15", released: null, description: "Pagos" }, { id: two.id, name: "1.2", date: null, released: null, description: "" },
    ]);
    const done = make({ title: "A", version: one.id });
    const open = make({ title: "B", version: one.id });
    api.projects_issue_move(pid, done.id, "Hecho", 0);
    api.projects_version_release(pid, one.id, two.id);
    expect(detail().versions.find((v) => v.id === one.id)!.released).toBe(todayIso(TODAY));
    expect([at(done.id).version, at(open.id).version]).toEqual([one.id, two.id]);
    expect(historyOf(pm(), pid, open.id).at(-1)).toMatchObject({ field: "version", from: "1.1", to: "1.2" });
    // Nothing goes to one that is out, and it cannot go out twice.
    expect(() => api.projects_issue_update(pid, open.id, { version: one.id })).toThrow("publicada");
    expect(() => api.projects_version_release(pid, one.id, "")).toThrow("publicada");
    // The one it has can stay when something else changes.
    expect(() => api.projects_issue_update(pid, done.id, { title: "A2" })).not.toThrow();
    api.projects_version_release(pid, two.id, "");
    expect(at(open.id).version).toBe("");
  });

  it("a version can be changed and removed, and its tasks stay", () => {
    const one = version({ name: "1.1" });
    const task = make({ title: "A", version: one.id });
    version({ name: "1.1.0", date: "2027-02-01" }, one.id);
    expect(detail().versions).toMatchObject([{ id: one.id, name: "1.1.0", date: "2027-02-01" }]);
    expect(() => version({ name: "" })).toThrow();
    expect(() => version({ name: "1.1.0" })).toThrow("Ya hay");
    expect(() => version({ name: "x" }, "v0")).toThrow();
    api.projects_version_remove(pid, one.id);
    expect(detail().versions).toEqual([]);
    expect(at(task.id)).toMatchObject({ title: "A", version: "" });
    expect(fs.readdirSync(path.join(root, ".notevault", ".papelera"), { recursive: true }).join()).toContain(one.id);
  });

  it("a column has a limit, that follows it when it is renamed", () => {
    api.projects_update(pid, { limits: { "En curso": 3, "En revisión": 0, Nada: 4 } });
    expect(detail().project.limits).toEqual({ "En curso": 3 });
    api.projects_update(pid, { columns: ["Por hacer", "Haciendo", "En revisión", "Hecho"], done_column: "Hecho", renames: { "En curso": "Haciendo" } });
    expect(detail().project.limits).toEqual({ Haciendo: 3 });
    // The window sends both at once, with the new names.
    api.projects_update(pid, { columns: ["Por hacer", "En revisión", "Haciendo", "Hecho"], done_column: "Hecho", renames: { "En revisión": "Haciendo", Haciendo: "En revisión" }, limits: { Haciendo: 2 } });
    expect(detail().project.limits).toEqual({ Haciendo: 2 });
    api.projects_update(pid, { name: "Web 2" });
    expect(detail().project.limits).toEqual({ Haciendo: 2 });
    api.projects_update(pid, { limits: {} });
    expect(fs.readFileSync(pm().projectPath(pid), "utf8")).not.toContain("limits");
    expect(() => api.projects_update(pid, { limits: { Haciendo: -1 } })).toThrow();
  });

  it("the end of a cycle keeps what was learnt, and its goal is not lost", () => {
    startCycles(pm(), pid, 1, addDays(TODAY, -7), addDays(TODAY, -7));
    rollCycles(pm(), pid);
    const [closed] = cyclesOf(pm(), pid);
    api.projects_cycle_update(pid, closed!.id, { goal: "Lanzar" });
    api.projects_cycle_update(pid, closed!.id, { retro: { well: "Dos entregas\nsin fallos", wrong: "", change: "Probar antes" } });
    expect(detail().cycles[0]).toMatchObject({ goal: "Lanzar", state: "cerrado", retro: { well: "Dos entregas\nsin fallos", wrong: "", change: "Probar antes" } });
    api.projects_cycle_update(pid, closed!.id, { retro: { well: "", wrong: "", change: "" } });
    expect(detail().cycles[0]!.retro).toEqual({ well: "", wrong: "", change: "" });
  });

  it("the pace in points comes from the cycles that had them", () => {
    startCycles(pm(), pid, 1, TODAY, TODAY);
    const base = cyclesOf(pm(), pid)[0]!;
    expect(detail().pace_points).toBeNull();
    for (const [n, points_done] of [[4, 90], [3, 8], [2, null], [1, 5], [0.5, 11]] as const) {
      const start = addDays(TODAY, -n * 14);
      saveCycle(pm(), pid, { ...base, id: `c${todayIso(start).replace(/-/g, "")}`, start, end: addDays(start, 6), closed: addDays(start, 6), total: 4, finished: 2, points: points_done === null ? null : 100, points_done });
    }
    // The last three: 8, 5 and 11.
    expect(detail().pace_points).toBe(8);
  });

  it("tells how long each finished task took since it was started", () => {
    const task = make({ title: "A" });
    const never = make({ title: "Sin empezar" });
    api.projects_issue_move(pid, task.id, "En curso", 0);
    api.projects_issue_move(pid, task.id, "Hecho", 0);
    api.projects_issue_move(pid, never.id, "Hecho", 0);
    make({ title: "Abierta" });
    // It was started three days ago.
    const dir = path.join(root, ".notevault", "proyectos", pid, "historial");
    const day = (n: number) => { const d = addDays(TODAY, n); d.setHours(12); return d.toISOString(); };
    for (const f of fs.readdirSync(dir)) {
      const lines = fs.readFileSync(path.join(dir, f), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { field: string; to: string; at: string });
      fs.writeFileSync(path.join(dir, f), lines.map((l) => JSON.stringify(l.to === "En curso" ? { ...l, at: day(-3) } : l)).join("\n") + "\nroto{\n");
    }
    const times = api.projects_times(pid) as unknown as TaskTime[];
    expect(times.map((t) => [t.title, t.days])).toEqual([["A", 3], ["Sin empezar", 0]]);
  });
});
