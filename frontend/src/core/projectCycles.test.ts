import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, todayIso } from "./dates";
import { cyclesOf, cyclePace, currentCycle, rollCycles, startCycles, stopCycles } from "./projectCycles";
import { type Project, ProjectManager } from "./projectManager";

const TODAY = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());

describe("cycles of a project", () => {
  let root: string;
  let pm: ProjectManager;
  let p: Project;
  const read = () => new ProjectManager(root);
  const issue = (id: string) => read().getIssue(p.id, id)!;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-cycles-"));
    pm = new ProjectManager(root);
    p = pm.create("Campaña");
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("starts with the cycle of today and the next one, named after their first day", () => {
    startCycles(pm, p.id, 2, TODAY, TODAY);
    const cycles = cyclesOf(read(), p.id);
    expect(cycles.map((c) => [c.id, c.number, todayIso(c.start), todayIso(c.end)])).toEqual([
      [`c${todayIso(TODAY).replace(/-/g, "")}`, 1, todayIso(TODAY), todayIso(addDays(TODAY, 13))],
      [`c${todayIso(addDays(TODAY, 14)).replace(/-/g, "")}`, 2, todayIso(addDays(TODAY, 14)), todayIso(addDays(TODAY, 27))],
    ]);
    expect(currentCycle(read(), p.id, TODAY)?.number).toBe(1);
  });

  it("passes what was not finished to the cycle that follows, and remembers how the closed one ended", () => {
    startCycles(pm, p.id, 1, TODAY, TODAY);
    const first = currentCycle(pm, p.id, TODAY)!;
    const done = pm.createIssue(p.id, "Hecha", { cycle: first.id })!;
    const open = pm.createIssue(p.id, "Pendiente", { cycle: first.id })!;
    const loose = pm.createIssue(p.id, "Sin planificar")!;
    pm.move(p.id, done.id, "Hecho", 0);

    const later = addDays(TODAY, 8);
    rollCycles(read(), p.id, later);
    const [closed, now, next] = cyclesOf(read(), p.id);
    expect([closed!.total, closed!.finished, todayIso(closed!.closed!)]).toEqual([2, 1, todayIso(addDays(TODAY, 6))]);
    expect(currentCycle(read(), p.id, later)!.id).toBe(now!.id);
    expect(next!.number).toBe(3);
    expect([issue(open.id).cycle, issue(open.id).carried]).toEqual([now!.id, 1]);
    expect(issue(done.id).cycle).toBe(first.id);
    expect(issue(loose.id).cycle).toBe("");

    rollCycles(read(), p.id, later);
    expect(issue(open.id).carried).toBe(1);
    expect(cyclesOf(read(), p.id)).toHaveLength(3);
  });

  it("after a long time away goes on from today, without a pile of empty cycles", () => {
    startCycles(pm, p.id, 1, TODAY, TODAY);
    const open = pm.createIssue(p.id, "Pendiente", { cycle: currentCycle(pm, p.id, TODAY)!.id })!;
    const later = addDays(TODAY, 100);
    rollCycles(read(), p.id, later);
    const now = currentCycle(read(), p.id, later)!;
    expect(cyclesOf(read(), p.id)).toHaveLength(4);
    expect((now.start.getTime() - TODAY.getTime()) / 86_400_000 % 7).toBeCloseTo(0, 0);
    expect([issue(open.id).cycle, issue(open.id).carried]).toEqual([now.id, 1]);
  });

  it("does not move on while the project is paused", () => {
    startCycles(pm, p.id, 1, TODAY, TODAY);
    pm.update(p.id, { status: "Pausado" });
    rollCycles(read(), p.id, addDays(TODAY, 30));
    expect(cyclesOf(read(), p.id).every((c) => !c.closed)).toBe(true);
  });

  it("takes into the current cycle what is started without a plan, and subtasks follow their task", () => {
    startCycles(pm, p.id, 1, TODAY, TODAY);
    const now = currentCycle(pm, p.id, TODAY)!;
    const task = pm.createIssue(p.id, "Imprevisto")!;
    const sub = pm.createIssue(p.id, "Parte", { type: "Subtarea", parent: task.id })!;
    pm.move(p.id, sub.id, "En curso", 0);
    expect(issue(sub.id).cycle).toBe("");
    pm.move(p.id, task.id, "En curso", 0);
    expect(issue(task.id).cycle).toBe(now.id);
    expect(issue(sub.id).card!.id).toBe(task.id);
  });

  it("sends a task that repeats back to the backlog when it is done", () => {
    startCycles(pm, p.id, 1, TODAY, TODAY);
    const task = pm.createIssue(p.id, "Informe", { cycle: currentCycle(pm, p.id, TODAY)!.id, due: todayIso(TODAY), repeat: "daily" })!;
    pm.move(p.id, task.id, "Hecho", 0);
    expect([issue(task.id).is_done, issue(task.id).cycle]).toEqual([false, ""]);
  });

  it("stops: what was open goes back to the backlog and what was done keeps its cycle", () => {
    startCycles(pm, p.id, 1, TODAY, TODAY);
    const now = currentCycle(pm, p.id, TODAY)!;
    const done = pm.createIssue(p.id, "Hecha", { cycle: now.id, status: "Hecho" })!;
    const open = pm.createIssue(p.id, "Pendiente", { cycle: now.id })!;
    stopCycles(pm, p.id, TODAY);
    expect(read().get(p.id)!.cycle_weeks).toBeNull();
    expect([issue(done.id).cycle, issue(open.id).cycle]).toEqual([now.id, ""]);
    expect(cyclesOf(read(), p.id).map((c) => [c.number, Boolean(c.closed)])).toEqual([[1, true]]);
  });

  it("says how many tasks are usually finished, from the last closed cycles", () => {
    expect(cyclePace([])).toBeNull();
    startCycles(pm, p.id, 1, TODAY, TODAY);
    for (const [week, n] of [[0, 2], [1, 4]] as const) {
      const day = addDays(TODAY, week * 7);
      rollCycles(pm, p.id, day);
      for (let i = 0; i < n; i++) pm.createIssue(p.id, `T${week}${i}`, { cycle: currentCycle(pm, p.id, day)!.id, status: "Hecho" });
    }
    rollCycles(pm, p.id, addDays(TODAY, 14));
    expect(cyclePace(cyclesOf(pm, p.id))).toBe(3);
  });

  it("a project without cycles writes nothing new", () => {
    const task = pm.createIssue(p.id, "Normal")!;
    pm.move(p.id, task.id, "En curso", 0);
    rollCycles(pm, p.id, addDays(TODAY, 90));
    expect(fs.existsSync(path.join(root, ".notevault/proyectos", p.id, "ciclos"))).toBe(false);
    const text = fs.readFileSync(pm.issuePath(p.id, task.id), "utf-8") + fs.readFileSync(pm.projectPath(p.id), "utf-8");
    expect(text).not.toMatch(/cycle|carried/);
  });
});
