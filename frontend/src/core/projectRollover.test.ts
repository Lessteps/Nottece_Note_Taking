import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { projectsApi } from "../api/modules/projects";
import { AppState } from "../api/appState";
import { inCycle, planOf } from "../lib/projectPlan";
import type { ProjectDetail } from "../lib/types";
import { addDays } from "./dates";
import { currentCycle, cyclesOf, saveCycle, startCycles, stopCycles } from "./projectCycles";
import { historyOf } from "./projectHistory";
import { ProjectManager } from "./projectManager";

const TODAY = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
const LAST_WEEK = addDays(TODAY, -7);

describe("a cycle that ends loses nothing", () => {
  let root: string;
  let pid: string;
  let api: ReturnType<typeof projectsApi>;
  const pm = () => new ProjectManager(root);
  const file = (xid: string) => pm().issuePath(pid, xid);
  const detail = () => api.projects_get(pid) as unknown as ProjectDetail;
  /** A cycle that started a week ago and is over by today. */
  const overCycle = () => {
    startCycles(pm(), pid, 1, LAST_WEEK, LAST_WEEK);
    return currentCycle(pm(), pid, LAST_WEEK)!.id;
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-roll-"));
    api = projectsApi(new AppState(root));
    pid = (api.projects_create({ name: "Web" }) as { id: string }).id;
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("what is left of a finished task passes to the next cycle by itself, and can be planned", () => {
    const cycle = overCycle();
    const card = pm().createIssue(pid, "Tarea", { cycle })!;
    const sub = pm().createIssue(pid, "Subtarea", { parent: card.id, type: "Subtarea" })!;
    const inner = pm().createIssue(pid, "Detalle", { parent: sub.id, type: "Subtarea" })!;
    pm().updateIssue(pid, card.id, { status: "Hecho" });

    const d = detail();
    const now = d.cycles.find((c) => c.state === "actual")!;
    const find = (id: string) => d.issues.find((i) => i.id === id)!;
    expect(d.issues.filter(inCycle("actual", d.cycles)).map((i) => i.id).sort()).toEqual([sub.id, inner.id].sort());
    expect(planOf(d).open[0]!.tasks.map((i) => i.id)).toEqual([sub.id]);
    expect([find(card.id).cycle, find(sub.id).card, find(inner.id).card]).toEqual([cycle, true, false]);
    api.projects_issue_update(pid, sub.id, { cycle: "" });
    expect(planOf(detail()).backlog.map((i) => i.id)).toEqual([sub.id]);
    // Finished later, it stays in the cycle where that happened.
    api.projects_issue_update(pid, sub.id, { status: "Hecho" });
    expect(detail().issues.find((i) => i.id === sub.id)).toMatchObject({ card: true, cycle: now.id });
    // With the task open again, it goes with it.
    api.projects_issue_update(pid, card.id, { status: "En curso" });
    expect(detail().issues.find((i) => i.id === sub.id)!.card).toBe(false);
  });

  it("does not erase the parent of a task whose submeta has not arrived yet", () => {
    const cycle = overCycle();
    const goal = pm().createIssue(pid, "Meta", { type: "Submeta" })!;
    const task = pm().createIssue(pid, "Tarea", { parent: goal.id, cycle })!;
    const late = fs.readFileSync(file(goal.id));
    fs.rmSync(file(goal.id));

    api.projects_get(pid);
    fs.writeFileSync(file(goal.id), late);
    expect(pm().getIssue(pid, task.id)!.parent).toBe(goal.id);
  });

  it("does not rewrite a status it does not know yet", () => {
    const task = pm().createIssue(pid, "Tarea", { cycle: overCycle() })!;
    fs.writeFileSync(file(task.id), fs.readFileSync(file(task.id), "utf8").replace('status: "Por hacer"', 'status: "QA"'));

    api.projects_get(pid);
    const text = fs.readFileSync(file(task.id), "utf8");
    expect(text).toContain('status: "QA"');
    expect(text).toContain("carried: 1");
  });

  it("keeps the goal and what was finished when cycles are stopped and started again the same day", () => {
    startCycles(pm(), pid, 1, TODAY, TODAY);
    const first = currentCycle(pm(), pid)!;
    api.projects_cycle_update(pid, first.id, { goal: "Lanzar" });
    const done = pm().createIssue(pid, "Tarea", { cycle: first.id })!;
    const open = pm().createIssue(pid, "Otra", { cycle: first.id })!;
    pm().updateIssue(pid, done.id, { status: "Hecho" });
    stopCycles(pm(), pid);
    // The person did it, not the app.
    expect(historyOf(pm(), pid, open.id).at(-1)).toMatchObject({ field: "cycle", to: "" });
    expect(historyOf(pm(), pid, open.id).at(-1)!.auto).toBeUndefined();
    startCycles(pm(), pid, 1, TODAY, TODAY);

    expect(detail().cycles[0]).toMatchObject({ id: first.id, goal: "Lanzar", state: "actual", finished: 1, total: 1 });
    expect(cyclesOf(pm(), pid).map((c) => c.number)).toEqual([1, 2]);
  });

  it("never passes a task to a closed cycle, even if the clock went back", () => {
    startCycles(pm(), pid, 1, TODAY, TODAY);
    const [now, next] = cyclesOf(pm(), pid);
    saveCycle(pm(), pid, { ...now!, closed: TODAY, total: 0, finished: 0 });
    saveCycle(pm(), pid, { ...next!, closed: TODAY, total: 0, finished: 0 });
    const task = pm().createIssue(pid, "Tarea", { cycle: now!.id })!;
    for (let n = 0; n < 4; n++) api.projects_get(pid);
    expect(pm().getIssue(pid, task.id)!.carried ?? 0).toBeLessThan(2);
  });

  it("tells in the history the notes that were linked, and each time a repeated task was done", () => {
    const day = (n: number) => { const d = addDays(TODAY, n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    const a = api.projects_issue_create(pid, { title: "Regar", due: day(0), repeat: "daily" }) as { id: string };
    api.projects_issue_update(pid, a.id, { linked_notes: ["Plantas.md"], linked_folder: "Casa" });
    api.projects_issue_move(pid, a.id, "Hecho", 0);
    const told = historyOf(pm(), pid, a.id).map((h) => [h.field, h.from, h.to]);
    expect(told).toEqual([["created", "", ""], ["linked_folder", "", "Casa"], ["linked_notes", "", "Plantas.md"], ["due", day(0), day(1)], ["repeated", "", day(0)]]);
  });
});
