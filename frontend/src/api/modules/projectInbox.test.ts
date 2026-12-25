import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { historyOf } from "../../core/projectHistory";
import { ProjectManager } from "../../core/projectManager";
import type { InboxItem, Issue, MyWork, ProjectCard, ProjectDetail } from "../../lib/types";
import { AppState } from "../appState";
import { projectsApi } from "./projects";

describe("the inbox of a project", () => {
  let root: string;
  let api: ReturnType<typeof projectsApi>;
  let pid: string;
  const detail = () => api.projects_get(pid) as unknown as ProjectDetail;
  const card = () => (api.projects_list() as unknown as ProjectCard[])[0]!;
  const note = (title: string, description = "") => api.projects_inbox_add(pid, title, description) as unknown as InboxItem;
  const accept = (id: string, fields: Record<string, unknown> = {}) => api.projects_inbox_accept(pid, id, fields) as unknown as Issue;
  const file = (id: string) => fs.readFileSync(new ProjectManager(root).issuePath(pid, id), "utf8");

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-inbox-"));
    api = projectsApi(new AppState(root));
    pid = (api.projects_create({ name: "Web", key: "WEB" }) as { id: string }).id;
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("keeps what is written out of the board, the numbers and the work of the day until it is decided", () => {
    const task = api.projects_issue_create(pid, { title: "Tarea" }) as unknown as Issue;
    expect(file(task.id)).not.toContain("inbox");
    const a = note("  Cambiar el logo ", "Lo pidió Ana");
    const b = note("Otra");
    expect(a).toMatchObject({ key: "WEB-2", title: "Cambiar el logo", description: "Lo pidió Ana" });
    expect(detail().inbox.map((i) => i.id)).toEqual([a.id, b.id]);
    expect(detail().issues.map((i) => i.id)).toEqual([task.id]);
    expect(detail().stats.summary.total).toBe(1);
    expect(card()).toMatchObject({ inbox: 2, summary: { total: 1 } });
    expect((api.projects_my_work() as unknown as MyWork).groups).toEqual([]);
    expect(() => note("  ")).toThrow("Escribe");
    // The number is its own from the start: the next task does not take it.
    expect((api.projects_issue_create(pid, { title: "Más" }) as unknown as Issue).key).toBe("WEB-4");
    // The app closed and opened reads the same.
    expect((projectsApi(new AppState(root)).projects_get(pid) as unknown as ProjectDetail).inbox).toHaveLength(2);
  });

  it("accepts it to the backlog or to a cycle, with what is decided, and it is an ordinary task", () => {
    api.projects_cycles_start(pid, 1);
    const now = detail().cycles.find((c) => c.state === "actual")!;
    const [a, b] = [note("A"), note("B")];
    expect(accept(a.id)).toMatchObject({ id: a.id, title: "A", cycle: "", status: "Por hacer" });
    expect(accept(b.id, { title: "B mejor", type: "Error", priority: 4, cycle: now.id })).toMatchObject({ title: "B mejor", type: "Error", priority: 4, cycle: now.id });
    expect(detail()).toMatchObject({ inbox: [] });
    expect(detail().issues).toHaveLength(2);
    expect(file(a.id)).not.toContain("inbox");
    expect(historyOf(new ProjectManager(root), pid, a.id).map((h) => h.field)).toEqual(["created", "inbox"]);
    expect(() => accept(a.id)).toThrow("bandeja");
    expect(() => accept("nada")).toThrow("ya no existe");
  });

  it("nothing is accepted if what is decided is not valid", () => {
    const a = note("A");
    expect(() => accept(a.id, { cycle: "c1" })).toThrow("ciclo");
    expect(detail().inbox).toHaveLength(1);
  });

  it("discards it to the trash", () => {
    const a = note("A");
    api.projects_issue_delete(pid, a.id);
    expect(detail().inbox).toEqual([]);
    expect(fs.existsSync(new ProjectManager(root).issuePath(pid, a.id))).toBe(false);
  });

  it("the rules of what is created wait until it is accepted", () => {
    api.projects_update(pid, { rules: [{ when: "created", of: "Error", then: "priority", to: "4" }] });
    const a = note("Falla");
    expect(accept(a.id, { type: "Error" }).priority).toBe(4);
  });

  it("the board gives its place to what is accepted after what was already there, and a changed flow does not lose it", () => {
    const a = note("A");
    const later = api.projects_issue_create(pid, { title: "Antes en el tablero" }) as unknown as Issue;
    api.projects_update(pid, { columns: ["Ideas", "Haciendo", "Hecho"], done_column: "Hecho", renames: { "Por hacer": "Ideas" } });
    expect(detail().inbox).toHaveLength(1);
    const done = accept(a.id);
    expect(done.status).toBe("Ideas");
    expect(done.order).toBeGreaterThan(detail().issues.find((i) => i.id === later.id)!.order);
  });
});
