import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commentsOf, removeComment, saveComment } from "./projectComments";
import { historyOf } from "./projectHistory";
import { ProjectManager, ProjectStats } from "./projectManager";
import { startCycles, rollCycles } from "./projectCycles";
import { me, peopleOf, removePerson, saveMe, savePerson } from "./projectPeople";
import { workOf } from "./projectWork";

let root: string;
let pm: ProjectManager;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "nv-team-"));
  pm = new ProjectManager(root, "laptop");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const day = (n: number): Date => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); };
/** The same vault as another device sees it. */
const other = (): ProjectManager => new ProjectManager(root, "tower");

describe("people of a project", () => {
  it("one file each, and me with the same id in every project", () => {
    const [a, b] = [pm.create("Web"), pm.create("Casa")];
    expect(me(pm)).toBeNull();
    const mine = saveMe(pm, "Dylan");
    expect(saveMe(pm, "Dylan O.")).toEqual({ id: mine.id, name: "Dylan O." });
    savePerson(pm, a.id, { id: mine.id, name: "Dylan" });
    savePerson(pm, b.id, { id: mine.id, name: "Dylan" });
    const ana = savePerson(other(), a.id, { name: "Ana" });
    expect(peopleOf(pm, a.id).map((p) => p.name)).toEqual(["Ana", "Dylan"]);
    expect(peopleOf(pm, b.id).map((p) => p.id)).toEqual([mine.id]);
    expect(ana.colour).toMatch(/^#/);
    expect(fs.readdirSync(path.join(root, ".notevault/proyectos", a.id, "personas"))).toHaveLength(2);
  });

  it("who leaves the project leaves its tasks without a person", () => {
    const p = pm.create("Web");
    const ana = savePerson(pm, p.id, { name: "Ana" });
    const task = pm.createIssue(p.id, "Portada", { assignee: ana.id })!;
    expect(other().getIssue(p.id, task.id)!.assignee).toBe(ana.id);
    removePerson(pm, p.id, ana.id);
    expect(pm.getIssue(p.id, task.id)!.assignee).toBe("");
    expect(peopleOf(pm, p.id)).toEqual([]);
  });
});

describe("tasks that wait for others", () => {
  it("are blocked until what they wait for is finished", () => {
    const p = pm.create("Web");
    const [a, b] = [pm.createIssue(p.id, "Diseño")!, pm.createIssue(p.id, "Código")!];
    pm.updateIssue(p.id, b.id, { blocked_by: [a.id, "gone"] });
    const read = () => other().getIssue(p.id, b.id)!;
    expect(read().blockers.map((i) => i.id)).toEqual([a.id]);
    expect(read().is_blocked).toBe(true);
    pm.setIssueStatus(p.id, a.id, p.done_column);
    expect(read().is_blocked).toBe(false);
    expect(read().blocked_by).toEqual([a.id, "gone"]);
  });

  it("never wait for themselves, not even through others", () => {
    const p = pm.create("Web");
    const [a, b, c] = ["a", "b", "c"].map((t) => pm.createIssue(p.id, t)!);
    pm.updateIssue(p.id, b!.id, { blocked_by: [a!.id] });
    pm.updateIssue(p.id, c!.id, { blocked_by: [b!.id] });
    expect(pm.waitsFor(p.id, a!.id, a!.id)).toBe(true);
    expect(pm.waitsFor(p.id, c!.id, a!.id)).toBe(true);
    expect(pm.waitsFor(p.id, a!.id, c!.id)).toBe(false);
  });
});

describe("history of a task", () => {
  it("records each field changed, by whom, and nothing when nothing changes", () => {
    const p = pm.create("Web");
    const mine = saveMe(pm, "Dylan");
    const ana = savePerson(pm, p.id, { name: "Ana" });
    const a = pm.createIssue(p.id, "Diseño")!;
    const b = pm.createIssue(p.id, "Código")!;
    pm.updateIssue(p.id, b.id, { priority: 4, assignee: ana.id, blocked_by: [a.id] });
    pm.updateIssue(p.id, b.id, { priority: 4 });
    pm.move(p.id, b.id, "En curso", 0);
    pm.move(p.id, b.id, "En curso", 0);
    const seen = historyOf(other(), p.id, b.id).map(({ field, from, to }) => [field, from, to]);
    expect(seen).toEqual([
      ["created", "", ""],
      ["priority", "2", "4"], ["blocked_by", "", a.key], ["assignee", "", "Ana"],
      ["status", "Por hacer", "En curso"],
    ]);
    expect(historyOf(pm, p.id, b.id).every((e) => e.by === mine.id && e.name === "Dylan" && !e.auto)).toBe(true);
  });

  it("a long text is told as changed, without copying it", () => {
    const p = pm.create("Web");
    const a = pm.createIssue(p.id, "Diseño")!;
    pm.updateIssue(p.id, a.id, { description: "secreto" });
    expect(historyOf(pm, p.id, a.id).at(-1)).toMatchObject({ field: "description", from: "", to: "" });
  });

  it("two devices write in two files, and what the cycle moves by itself is not mine", () => {
    const p = pm.create("Web");
    saveMe(pm, "Dylan");
    startCycles(pm, p.id, 1, day(-8), day(-8));
    const [now] = fs.readdirSync(path.join(root, ".notevault/proyectos", p.id, "ciclos"));
    const a = pm.createIssue(p.id, "Diseño", { cycle: now!.replace(".md", "") })!;
    const tower = other();
    rollCycles(tower, p.id);
    expect(fs.readdirSync(path.join(root, ".notevault/proyectos", p.id, "historial"))).toHaveLength(2);
    expect(historyOf(pm, p.id, a.id).at(-1)).toMatchObject({ field: "cycle", from: "Ciclo 1", auto: true, by: "" });
  });
});

describe("comments of a task", () => {
  it("written in the same instant, they keep their order", () => {
    vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00Z") });
    try {
      const p = pm.create("Web");
      const a = pm.createIssue(p.id, "Diseño")!;
      const said = Array.from({ length: 8 }, (_, n) => `n${n}`);
      for (const text of said) saveComment(pm, p.id, a.id, { text });
      expect(commentsOf(pm, p.id, a.id).map((c) => c.text)).toEqual(said);
    } finally {
      vi.useRealTimers();
    }
  });

  it("one file each, oldest first, and they go to the trash with the task", () => {
    const p = pm.create("Web");
    const mine = saveMe(pm, "Dylan");
    const a = pm.createIssue(p.id, "Diseño")!;
    const first = saveComment(pm, p.id, a.id, { text: "¿Lo vemos hoy?" });
    const second = saveComment(other(), p.id, a.id, { text: "Sí\n\n---\n\n**a las 5**" });
    expect(commentsOf(pm, p.id, a.id).map((c) => [c.text, c.name, c.by])).toEqual([["¿Lo vemos hoy?", "Dylan", mine.id], ["Sí\n\n---\n\n**a las 5**", "Dylan", mine.id]]);
    saveComment(pm, p.id, a.id, { id: first.id, text: "¿Lo vemos mañana?" });
    expect(commentsOf(pm, p.id, a.id)[0]).toMatchObject({ text: "¿Lo vemos mañana?", at: first.at, edited: expect.stringMatching(/Z$/) });
    removeComment(pm, p.id, a.id, second.id);
    expect(commentsOf(pm, p.id, a.id)).toHaveLength(1);
    pm.deleteIssue(p.id, a.id);
    expect(commentsOf(pm, p.id, a.id)).toEqual([]);
    expect(fs.readdirSync(path.join(root, ".notevault/.papelera/proyectos", p.id)).sort()).toEqual([`${a.id}.md`, second.id + ".md", a.id].sort());
  });
});

describe("my work", () => {
  it("what is late, for today, blocked, started and in the cycle, once each, from every project", () => {
    const [web, home, old] = [pm.create("Web"), pm.create("Casa"), pm.create("Vieja", { status: "Pausado" })];
    const wait = pm.createIssue(home.id, "Comprar pintura")!;
    pm.createIssue(web.id, "Tarde", { due: day(-2), status: "En curso" });
    pm.createIssue(web.id, "Para hoy", { due: day(0) });
    pm.createIssue(web.id, "Empezada", { status: "En curso", due: day(5) });
    pm.createIssue(web.id, "Terminada", { status: "Hecho", due: day(-1) });
    pm.createIssue(home.id, "Pintar", { blocked_by: [wait.id] });
    pm.createIssue(old.id, "En pausa", { due: day(-9) });
    startCycles(pm, web.id, 1, day(0));
    const cycle = fs.readdirSync(path.join(root, ".notevault/proyectos", web.id, "ciclos"))[0]!.replace(".md", "");
    pm.createIssue(web.id, "Planeada", { cycle });
    const seen = (all = false) => workOf(pm, all).map(([g, rows]) => [g, rows.map(([, i]) => i.title)]);
    expect(seen()).toEqual([["Vencidas", ["Tarde"]], ["Para hoy", ["Para hoy"]], ["Bloqueadas", ["Pintar"]], ["En curso", ["Empezada"]], ["En este ciclo", ["Planeada"]]]);

    // With people, what others do is theirs; what nobody has is still seen.
    const mine = saveMe(pm, "Dylan");
    savePerson(pm, web.id, mine);
    const ana = savePerson(pm, web.id, { name: "Ana" });
    const late = pm.issues(web.id).find((i) => i.title === "Tarde")!;
    pm.updateIssue(web.id, late.id, { assignee: ana.id });
    expect(seen()[0]).toEqual(["Para hoy", ["Para hoy"]]);
    expect(seen(true)[0]).toEqual(["Vencidas", ["Tarde"]]);
  });
});

describe("what is late", () => {
  it("is late the day after, not during the day it is due", () => {
    const p = pm.create("Web", { deadline: day(0) });
    const now = new Date();
    now.setHours(23, 30);
    const today = pm.createIssue(p.id, "Hoy", { due: day(0) })!;
    const yesterday = pm.createIssue(p.id, "Ayer", { due: day(-1) })!;
    expect([today.is_overdue(now), yesterday.is_overdue(now), p.is_overdue(now), p.days_left(now)]).toEqual([false, true, false, 0]);
    expect(new ProjectStats(pm, p, now).summary().overdue).toBe(1);
  });
});
