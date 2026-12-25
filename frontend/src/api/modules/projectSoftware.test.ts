import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays } from "../../core/dates";
import { cyclesOf, rollCycles, startCycles } from "../../core/projectCycles";
import { historyOf } from "../../core/projectHistory";
import { ProjectManager } from "../../core/projectManager";
import type { Issue, ProjectDetail } from "../../lib/types";
import { AppState } from "../appState";
import { projectsApi } from "./projects";

const TODAY = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());

describe("software projects", () => {
  let root: string;
  let api: ReturnType<typeof projectsApi>;
  let pid: string;
  const pm = () => new ProjectManager(root);
  const detail = (id = pid) => api.projects_get(id) as unknown as ProjectDetail;
  const make = (fields: Record<string, unknown>, id = pid) => api.projects_issue_create(id, fields) as unknown as Issue;
  const change = (xid: string, fields: Record<string, unknown>) => api.projects_issue_update(pid, xid, fields) as unknown as Issue;
  const file = (xid: string) => fs.readFileSync(pm().issuePath(pid, xid), "utf8");
  const told = (xid: string) => historyOf(pm(), pid, xid).slice(1).map((h) => [h.field, h.from, h.to]);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-soft-"));
    api = projectsApi(new AppState(root));
    pid = (api.projects_create({ name: "Web", template: "software" }) as { id: string }).id;
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("is one from its template, or later from its settings", () => {
    expect(detail().project.kind).toBe("software");
    const other = (api.projects_create({ name: "Boda", template: "evento" }) as { id: string }).id;
    expect(detail(other).project.kind).toBe("");
    expect(fs.readFileSync(pm().projectPath(other), "utf8")).not.toContain("kind");
    expect(() => make({ title: "x", type: "Historia" }, other)).toThrow("software");
    api.projects_update(other, { kind: "software" });
    expect(make({ title: "x", type: "Historia" }, other).type).toBe("Historia");
    api.projects_update(other, { name: "Boda de Ana" });
    expect(detail(other).project.kind).toBe("software");
    api.projects_update(other, { kind: "" });
    expect(detail(other).issues[0]!.type).toBe("Historia");
    expect(() => api.projects_update(other, { kind: "nada" })).toThrow();
  });

  it("starts with an epic that holds its first stories", () => {
    const made = (api.projects_create({ name: "Tienda", template: "software", with_tasks: true }) as { id: string }).id;
    const issues = detail(made).issues;
    const epic = issues.find((i) => i.type === "Submeta")!;
    const stories = issues.filter((i) => i.type === "Historia");
    expect(stories.length).toBeGreaterThan(1);
    expect(stories.every((i) => i.parent === epic.id)).toBe(true);
  });

  it("keeps points, severity, colour and criteria, and tells them in the history", () => {
    const x = make({ title: "Pagar", type: "Historia", points: 5, criteria: [{ text: "Acepta Visa, y Mastercard", done: false }, { text: "Avisa si falla", done: false }] });
    expect(x).toMatchObject({ points: 5, severity: "", colour: "", criteria: [{ text: "Acepta Visa, y Mastercard", done: false }, { text: "Avisa si falla", done: false }] });
    change(x.id, { criteria: [{ text: "Acepta Visa, y Mastercard", done: true }, { text: "Avisa si falla", done: false }] });
    change(x.id, { points: 8, severity: "Crítica", colour: "#ff9632" });
    // From the file, not from memory.
    expect(pm().getIssue(pid, x.id)).toMatchObject({ points: 8, severity: "Crítica", colour: "#ff9632" });
    expect(file(x.id)).toContain('"[x] Acepta Visa, y Mastercard"');
    expect(told(x.id)).toEqual([["criteria", "0/2", "1/2"], ["points", "5", "8"], ["severity", "", "Crítica"], ["colour", "", "#ff9632"]]);
    expect(change(x.id, { points: null, severity: "", colour: "", criteria: [] })).toMatchObject({ points: null, severity: "", colour: "", criteria: [] });
    expect(file(x.id)).not.toMatch(/^(points|severity|colour|criteria):/m);
    for (const bad of [{ points: "muchos" }, { points: -1 }, { severity: "Enorme" }, { colour: "rojo" }, { criteria: "uno" }]) expect(() => change(x.id, bad), JSON.stringify(bad)).toThrow();
  });

  it("does not touch the notes linked to a task when its criteria change, nor the other way round", () => {
    const x = make({ title: "Pagar", linked_notes: ["Pagos.md"] });
    change(x.id, { criteria: [{ text: "Funciona", done: true }] });
    expect(change(x.id, { linked_folder: "Casa" })).toMatchObject({ linked_notes: ["Pagos.md"], linked_folder: "Casa", criteria: [{ text: "Funciona", done: true }] });
  });

  it("an epic is not a card of the board or of a cycle, even without stories", () => {
    startCycles(pm(), pid, 1, TODAY, TODAY);
    const epic = make({ title: "Pagos", type: "Submeta", status: "En curso" });
    expect(detail().issues.find((i) => i.id === epic.id)).toMatchObject({ card: false, cycle: "" });
    const story = make({ title: "Con tarjeta", type: "Historia", parent: epic.id });
    expect(story.card).toBe(true);
    // In the other projects it is as before.
    api.projects_update(pid, { kind: "" });
    change(story.id, { parent: "" });
    expect(detail().issues.find((i) => i.id === epic.id)!.card).toBe(true);
  });

  it("an epic without stories is not work to do", () => {
    const today = new Date().toLocaleDateString("sv");
    make({ title: "Pagos", type: "Submeta", status: "En curso", due: today });
    const work = () => (api.projects_my_work() as { groups: Array<{ tasks: unknown[] }> }).groups.flatMap((g) => g.tasks);
    expect(detail().stats.summary.total).toBe(0);
    expect(work()).toEqual([]);
    api.projects_update(pid, { kind: "" });
    expect(detail().stats.summary.total).toBe(1);
    expect(work()).toHaveLength(1);
  });

  it("a cycle adds up its points, and keeps them when it closes", () => {
    startCycles(pm(), pid, 1, TODAY, TODAY);
    const cycle = cyclesOf(pm(), pid)[0]!;
    const done = make({ title: "A", points: 3, cycle: cycle.id });
    make({ title: "B", points: 5, cycle: cycle.id });
    make({ title: "Sin estimar", cycle: cycle.id });
    make({ title: "C", points: 13 });
    api.projects_issue_move(pid, done.id, "Hecho", 0);
    expect(detail().cycles[0]).toMatchObject({ points: 8, points_done: 3 });
    rollCycles(pm(), pid, addDays(TODAY, 8));
    const [closed, next] = cyclesOf(pm(), pid);
    expect(closed).toMatchObject({ points: 8, points_done: 3, total: 3, finished: 1 });
    expect(detail().cycles[0]).toMatchObject({ points: 8, points_done: 3 });
    expect(next!.points).toBeNull();
  });

  it("a task that repeats starts again with its criteria not marked", () => {
    const due = `${TODAY.getFullYear()}-${String(TODAY.getMonth() + 1).padStart(2, "0")}-${String(TODAY.getDate()).padStart(2, "0")}`;
    const x = make({ title: "Copia", due, repeat: "daily", criteria: [{ text: "Se puede abrir", done: true }] });
    api.projects_issue_move(pid, x.id, "Hecho", 0);
    expect(detail().issues.find((i) => i.id === x.id)).toMatchObject({ done: false, criteria: [{ text: "Se puede abrir", done: false }] });
  });
});
