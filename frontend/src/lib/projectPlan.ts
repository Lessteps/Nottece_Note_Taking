// What of a project is in each cycle and what is still in the backlog. Pure.

import type { Issue, ProjectCycle, ProjectDetail } from "./types";

/** What the board shows when the project works by cycles. */
export type CycleView = "actual" | "próximo" | "backlog" | "todas";

const byWeight = (a: Issue, b: Issue): number => Number(a.done) - Number(b.done) || b.priority - a.priority || a.order - b.order || a.number - b.number;

const openIds = (cycles: ProjectCycle[]): Set<string> => new Set(cycles.filter((c) => c.state !== "cerrado").map((c) => c.id));

export function planOf({ issues, cycles }: Pick<ProjectDetail, "issues" | "cycles">) {
  const open = openIds(cycles);
  const cards = issues.filter((i) => i.card).sort(byWeight);
  return {
    // A cycle that has not arrived yet from another device leaves its tasks here, never out of sight.
    backlog: cards.filter((i) => !i.done && !open.has(i.cycle)),
    open: cycles.filter((c) => open.has(c.id)).map((cycle) => ({ cycle, tasks: cards.filter((i) => i.cycle === cycle.id) })),
    closed: cycles.filter((c) => !open.has(c.id)).reverse(),
  };
}

export function inCycle(view: CycleView, cycles: ProjectCycle[]): (i: Issue) => boolean {
  if (view === "todas" || !cycles.length) return () => true;
  if (view === "backlog") {
    const known = new Set(cycles.map((c) => c.id));
    return (i) => !known.has(i.cycle);
  }
  const ids = new Set(cycles.filter((c) => c.state === view).map((c) => c.id));
  return (i) => ids.has(i.cycle);
}

/** Place in the whole column of a card dropped at `at` among the visible ones. Neither list has the card itself. */
export function columnIndex(column: string[], visible: string[], at: number): number {
  if (at < visible.length) return column.indexOf(visible[at]!);
  return visible.length ? column.indexOf(visible.at(-1)!) + 1 : column.length;
}
