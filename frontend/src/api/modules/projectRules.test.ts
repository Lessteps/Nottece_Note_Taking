import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { historyOf } from "../../core/projectHistory";
import { ProjectManager } from "../../core/projectManager";
import type { Issue, Project, ProjectDetail, ProjectRule } from "../../lib/types";
import { AppState } from "../appState";
import { projectsApi } from "./projects";

describe("the rules of a project", () => {
  let root: string;
  let api: ReturnType<typeof projectsApi>;
  let pid: string;
  const detail = () => api.projects_get(pid) as unknown as ProjectDetail;
  const project = (): Project => detail().project;
  const make = (title: string, fields: Record<string, unknown> = {}) => api.projects_issue_create(pid, { title, ...fields }) as unknown as Issue;
  const at = (id: string) => detail().issues.find((i) => i.id === id)!;
  const rules = (...list: Array<Partial<ProjectRule>>) => api.projects_update(pid, { rules: list });
  const move = (id: string, status: string) => api.projects_issue_move(pid, id, status, 0);
  const file = () => fs.readFileSync(new ProjectManager(root).projectPath(pid), "utf8");

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 24, 10) });
    root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-rules-"));
    api = projectsApi(new AppState(root));
    pid = (api.projects_create({ name: "Web", kind: "software", columns: ["Por hacer", "En curso", "En revisión", "Hecho"], done_column: "Hecho" }) as { id: string }).id;
  });
  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("has none until they are made, and nothing is stored for that", () => {
    expect(project().rules).toEqual([]);
    rules();
    expect(file()).not.toContain("rules");
    const epic = make("Pagos", { type: "Submeta" });
    move(make("A", { type: "Historia", parent: epic.id }).id, "Hecho");
    expect(at(epic.id).done).toBe(false);
  });

  it("closes the epic when the last of its stories is finished, and the history says the app did it", () => {
    rules({ when: "group", then: "status", to: "Hecho" });
    const epic = make("Pagos", { type: "Submeta" });
    const [a, b] = [make("A", { type: "Historia", parent: epic.id }), make("B", { type: "Historia", parent: epic.id })];
    move(a.id, "Hecho");
    expect(at(epic.id).done).toBe(false);
    api.projects_issue_update(pid, b.id, { status: "Hecho" });
    expect(at(epic.id)).toMatchObject({ status: "Hecho", done: true, done_at: "2026-12-24" });
    expect(historyOf(new ProjectManager(root), pid, epic.id).at(-1)).toMatchObject({ field: "status", to: "Hecho", auto: true });
    // It is only told once: opened again by hand, it stays open.
    move(epic.id, "En curso");
    expect(at(epic.id).done).toBe(false);
  });

  it("goes up: the last subtask finishes its story, and that one its epic", () => {
    rules({ when: "subtasks", then: "status", to: "Hecho" }, { when: "group", then: "status", to: "Hecho" });
    const epic = make("Pagos", { type: "Submeta" });
    const story = make("A", { type: "Historia", parent: epic.id });
    const sub = make("Paso", { type: "Subtarea", parent: story.id });
    move(sub.id, "Hecho");
    expect([at(story.id).done, at(epic.id).done]).toEqual([true, true]);
  });

  it("raises the priority once each time a task is overdue, also of the ones that already were", () => {
    const late = make("Tarde", { due: "2026-12-20", priority: 2 });
    const ok = make("A tiempo", { due: "2026-12-24", priority: 2 });
    rules({ when: "overdue", then: "priority", to: "+1" });
    expect(at(late.id).priority).toBe(3);
    detail();
    api.projects_list();
    expect(at(late.id).priority).toBe(3);
    expect(at(ok.id).priority).toBe(2);
    vi.setSystemTime(new Date(2026, 11, 25, 9));
    expect(at(ok.id).priority).toBe(3);
    // Another date that is missed is another time.
    api.projects_issue_update(pid, late.id, { due: "2026-12-26" });
    vi.setSystemTime(new Date(2026, 11, 27, 9));
    expect(at(late.id).priority).toBe(4);
    api.projects_update(pid, { status: "Pausado" });
    vi.setSystemTime(new Date(2026, 11, 28, 9));
    const other = make("Otra", { due: "2026-12-01" });
    expect(at(other.id).priority).toBe(2);
  });

  it("acts on what enters a column, on what is made and on what stops waiting", () => {
    const ana = api.projects_person_save(pid, { name: "Ana" }) as { id: string };
    rules(
      { when: "enters", of: "En revisión", then: "assignee", to: ana.id },
      { when: "created", of: "Error", then: "priority", to: "4" },
      { when: "created", of: "", then: "label", to: "nueva" },
      { when: "unblocked", then: "status", to: "En curso" },
    );
    const bug = make("Falla", { type: "Error" });
    const task = make("Otra");
    expect([at(bug.id).priority, at(bug.id).labels, at(task.id).priority, at(task.id).labels]).toEqual([4, ["nueva"], 2, ["nueva"]]);
    move(task.id, "En revisión");
    expect(at(task.id).assignee).toBe(ana.id);
    const waits = make("Espera");
    api.projects_issue_update(pid, waits.id, { blocked_by: [bug.id, task.id] });
    move(bug.id, "Hecho");
    expect(at(waits.id).status).toBe("Por hacer");
    move(task.id, "Hecho");
    expect(at(waits.id).status).toBe("En curso");
    // Without the person there is no one to give it to.
    api.projects_person_remove(pid, ana.id);
    expect(project().rules.map((r) => r.when)).toEqual(["created", "created", "unblocked"]);
  });

  it("two rules that contradict each other do not go round forever", () => {
    rules({ when: "enters", of: "En curso", then: "status", to: "En revisión" }, { when: "enters", of: "En revisión", then: "status", to: "En curso" });
    const t = make("A");
    move(t.id, "En curso");
    expect(["En curso", "En revisión"]).toContain(at(t.id).status);
  });

  it("follows a column and a type that are renamed, and goes away with them", () => {
    api.projects_update(pid, { types: [{ name: "Diseño, web" }] });
    rules({ when: "enters", of: "En revisión", then: "label", to: "mirar" }, { when: "created", of: "Diseño, web", then: "status", to: "En curso" });
    api.projects_update(pid, { columns: ["Por hacer", "Haciendo", "Revisar", "Hecho"], done_column: "Hecho", renames: { "En curso": "Haciendo", "En revisión": "Revisar" }, types: [{ name: "Arte", was: "Diseño, web" }] });
    expect(project().rules.map(({ when, of, to }) => [when, of, to])).toEqual([["enters", "Revisar", "mirar"], ["created", "Arte", "Haciendo"]]);
    api.projects_update(pid, { columns: ["Por hacer", "Haciendo", "Hecho"], done_column: "Hecho", types: [] });
    expect(project().rules).toEqual([]);
  });

  it("says what is wrong and leaves everything as it was", () => {
    rules({ when: "group", then: "status", to: "Hecho" });
    const before = file();
    expect(() => api.projects_update(pid, { name: "Otro", rules: [{ when: "enters", of: "Nada", then: "label", to: "x" }] })).toThrow("La regla 1");
    expect(() => rules({ when: "group", then: "assignee", to: "u1" })).toThrow("La regla 1");
    expect(() => rules({ when: "group", then: "label", to: " " })).toThrow("La regla 1");
    expect(() => rules({ when: "nunca" as never, then: "label", to: "x" })).toThrow("La regla 1");
    expect(file()).toBe(before);
  });
});
