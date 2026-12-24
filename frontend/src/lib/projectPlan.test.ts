import { describe, expect, it } from "vitest";
import type { Issue, ProjectCycle } from "./types";
import { columnIndex, inCycle, planOf } from "./projectPlan";

const cycle = (id: string, state: ProjectCycle["state"]): ProjectCycle => ({
  id, number: 1, goal: "", start: "2026-12-01", end: "2026-12-07", state, total: 0, finished: 0, points: 0, points_done: 0, estimate_min: 0, days_left: 0, retro: { well: "", wrong: "", change: "" },
});
const task = (o: Partial<Issue>): Issue => ({ id: "x", number: 1, order: 0, priority: 2, cycle: "", card: true, done: false, ...o }) as Issue;

describe("the plan of a project", () => {
  const cycles = [cycle("old", "cerrado"), cycle("now", "actual"), cycle("next", "próximo")];

  it("puts each task in its cycle and the rest in the backlog, the most important first", () => {
    const plan = planOf({ cycles, issues: [
      task({ id: "low", priority: 1 }), task({ id: "top", priority: 4 }), task({ id: "finished", done: true }),
      task({ id: "sub", card: false, cycle: "now" }), task({ id: "done-now", cycle: "now", done: true, priority: 4 }), task({ id: "open-now", cycle: "now" }),
      task({ id: "later", cycle: "next" }), task({ id: "past", cycle: "old", done: true }), task({ id: "lost", cycle: "gone" }),
    ] });
    expect(plan.backlog.map((i) => i.id)).toEqual(["top", "lost", "low"]);
    expect(plan.open.map(({ cycle: c, tasks }) => [c.id, tasks.map((i) => i.id)])).toEqual([["now", ["open-now", "done-now"]], ["next", ["later"]]]);
    expect(plan.closed.map((c) => c.id)).toEqual(["old"]);
  });

  it("the board shows one cycle, the backlog or everything", () => {
    const issues = [task({ id: "a", cycle: "now" }), task({ id: "b", cycle: "next" }), task({ id: "c" })];
    const shown = (view: Parameters<typeof inCycle>[0]) => issues.filter(inCycle(view, cycles)).map((i) => i.id);
    expect([shown("actual"), shown("próximo"), shown("backlog"), shown("todas")]).toEqual([["a"], ["b"], ["c"], ["a", "b", "c"]]);
    expect(issues.filter(inCycle("actual", []))).toHaveLength(3);
  });

  it("a card dropped among the visible ones lands beside them, not beside the hidden ones", () => {
    const column = ["h1", "a", "h2", "b", "h3"];
    expect(columnIndex(column, ["a", "b"], 0)).toBe(1);
    expect(columnIndex(column, ["a", "b"], 1)).toBe(3);
    expect(columnIndex(column, ["a", "b"], 2)).toBe(4);
    expect(columnIndex(column, [], 0)).toBe(5);
    expect(columnIndex(column, column, 2)).toBe(2);
  });
});
