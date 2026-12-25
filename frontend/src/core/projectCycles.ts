/**
 * Cycles of a project: stretches of 1, 2 or 4 weeks, one after another. What is
 * not finished when one ends passes by itself to the one that follows.
 *
 *     .notevault/proyectos/<project-id>/ciclos/<cycle-id>.md
 *
 * The id is the first day (c20261228): two devices that move on by themselves
 * write the same file, not two.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { addDays, formatDate, parseIsoDate } from "./dates";
import type { Issue, Project, ProjectManager } from "./projectManager";
import { dumpDoc, readDoc, toTrash, writeText } from "./store";
import { CYCLE_FIELDS, formatLayout, isSyncConflict, LAYOUT, PROJECT_STATUSES } from "./vaultFormat";

export const CYCLE_WEEKS = [1, 2, 4] as const;
const [, , PAUSED, DONE] = PROJECT_STATUSES;
/** How many closed cycles tell the usual pace. */
const PACE_CYCLES = 3;

export interface Cycle {
  id: string;
  number: number;
  name: string;
  start: Date;
  end: Date;
  closed: Date | null;
  /** How it ended; only once closed. */
  total: number | null;
  finished: number | null;
  /** The points it had and the ones that were done; only once closed, and if anything was estimated. */
  points: number | null;
  points_done: number | null;
  goal: string;
  extra: Record<string, unknown>;
}

const today0 = (): Date => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

const cycleId = (start: Date): string => `c${formatDate(start, "%Y%m%d")}`;
const cyclesDir = (pm: ProjectManager, pid: string): string => path.join(pm.vaultRoot, formatLayout(LAYOUT.project_cycles_dir, { id: pid }));
const cyclePath = (pm: ProjectManager, pid: string, cid: string): string => path.join(cyclesDir(pm, pid), `${cid}.md`);

/** Oldest first. */
export function cyclesOf(pm: ProjectManager, pid: string): Cycle[] {
  const dir = cyclesDir(pm, pid);
  if (!fs.existsSync(dir)) return [];
  const out: Cycle[] = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".md") || isSyncConflict(file)) continue;
    const doc = readDoc(path.join(dir, file), CYCLE_FIELDS);
    const start = parseIsoDate(doc?.[0].start);
    const end = parseIsoDate(doc?.[0].end);
    if (!doc || !start || !end) continue;
    const [v, extra, goal] = doc;
    const count = (n: unknown): number | null => (typeof n === "number" ? n : null);
    out.push({
      id: path.parse(file).name, number: count(v.number) ?? 0, name: String(v.name ?? ""), start, end,
      closed: parseIsoDate(v.closed), total: count(v.total), finished: count(v.finished),
      points: count(v.points), points_done: count(v.points_done), goal, extra,
    });
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

export function saveCycle(pm: ProjectManager, pid: string, c: Cycle): void {
  writeText(cyclePath(pm, pid, c.id), dumpDoc(CYCLE_FIELDS, { ...c }, c.extra, c.goal));
}

function newCycle(pm: ProjectManager, pid: string, start: Date, weeks: number, number: number): Cycle {
  const before = cyclesOf(pm, pid).find((c) => c.id === cycleId(start));
  const cycle: Cycle = {
    id: cycleId(start), number, name: "", start, end: addDays(start, weeks * 7 - 1),
    closed: null, total: null, finished: null, points: null, points_done: null, goal: "", extra: {},
    // Started again the same day: it goes on, with its goal.
    ...(before && { number: before.number, name: before.name, goal: before.goal, extra: before.extra }),
  };
  saveCycle(pm, pid, cycle);
  return cycle;
}

const covers = (c: Cycle, day: Date): boolean => !c.closed && c.start <= day && day <= c.end;

export function currentCycle(pm: ProjectManager, pid: string, day: Date = today0()): Cycle | null {
  return cyclesOf(pm, pid).find((c) => covers(c, day)) ?? null;
}

/** The tasks a cycle holds; their subtasks go with them. */
export const cardsOf = (issues: Issue[], cid: string): Issue[] => issues.filter((i) => i.card === i && i.cycle === cid);

export const pointsOf = (issues: Issue[]): number => issues.reduce((n, i) => n + (i.points ?? 0), 0);

function close(pm: ProjectManager, pid: string, cycle: Cycle, day: Date): void {
  const cards = cardsOf(pm.issues(pid), cycle.id);
  const points = pointsOf(cards);
  saveCycle(pm, pid, {
    ...cycle, closed: day, total: cards.length, finished: cards.filter((i) => i.is_done).length,
    points: points || null, points_done: points ? pointsOf(cards.filter((i) => i.is_done)) : null,
  });
}

/** Tasks that are open inside a cycle that is over go to `to` («» is the backlog). */
function carry(pm: ProjectManager, pid: string, to: string, auto = true): void {
  const over = new Set(cyclesOf(pm, pid).filter((c) => c.closed).map((c) => c.id));
  for (const i of pm.issues(pid)) {
    if (i.card !== i || i.is_done || !over.has(i.cycle)) continue;
    pm.savePlan(i, to, to ? (i.carried ?? 0) + 1 : null, auto);
  }
}

const moves = (p: Project | null): p is Project & { cycle_weeks: number } => Boolean(p?.cycle_weeks) && p!.status !== PAUSED && p!.status !== DONE;

/** Closes the cycles that ended, opens the ones that follow and passes on what was left. Safe to repeat. */
export function rollCycles(pm: ProjectManager, pid: string, day: Date = today0()): void {
  const p = pm.get(pid);
  if (!moves(p)) return;
  for (const c of cyclesOf(pm, pid)) if (!c.closed && c.end < day) close(pm, pid, c, c.end);

  let last = cyclesOf(pm, pid).at(-1);
  if (!last) return;
  if (last.end < day) {
    // After some time away: the same rhythm, without the empty cycles in between.
    let start = addDays(last.end, 1);
    while (addDays(start, p.cycle_weeks * 7 - 1) < day) start = addDays(start, p.cycle_weeks * 7);
    last = newCycle(pm, pid, start, p.cycle_weeks, last.number + 1);
  }
  if (last.start <= day) newCycle(pm, pid, addDays(last.end, 1), p.cycle_weeks, last.number + 1);
  const cycles = cyclesOf(pm, pid);
  const to = cycles.find((c) => covers(c, day)) ?? cycles.find((c) => !c.closed && c.start > day);
  if (to) carry(pm, pid, to.id);
}

export function startCycles(pm: ProjectManager, pid: string, weeks: number, start: Date, day: Date = today0()): void {
  const p = pm.get(pid);
  if (!p) return;
  pm.update(pid, { cycle_weeks: weeks });
  const before = cyclesOf(pm, pid);
  const open = before.filter((c) => !c.closed);
  if (open.length) {
    // Only the rhythm changes: the current one ends when it said it would.
    const next = open.find((c) => c.start > day);
    if (next) saveCycle(pm, pid, { ...next, end: addDays(next.start, weeks * 7 - 1) });
  } else {
    newCycle(pm, pid, start, weeks, (before.at(-1)?.number ?? 0) + 1);
  }
  rollCycles(pm, pid, day);
}

export function stopCycles(pm: ProjectManager, pid: string, day: Date = today0()): void {
  if (!pm.get(pid)) return;
  for (const c of cyclesOf(pm, pid)) {
    if (c.closed) continue;
    close(pm, pid, { ...c, end: c.end < day ? c.end : day }, day);
  }
  carry(pm, pid, "", false);
  // One that never had anything done tells nothing.
  const issues = pm.issues(pid);
  for (const c of cyclesOf(pm, pid)) if (c.start >= day && !cardsOf(issues, c.id).length) toTrash(pm.vaultRoot, cyclePath(pm, pid, c.id), `proyectos/${pid}`);
  pm.update(pid, { cycle_weeks: null });
}

/** What is started or finished without a plan belongs to the current cycle. */
export function joinCurrent(pm: ProjectManager, p: Project, issue: Issue): void {
  if (!p.cycle_weeks || issue.card !== issue || issue.status === p.columns[0]) return;
  const cycles = cyclesOf(pm, p.id);
  const day = today0();
  const own = cycles.find((c) => c.id === issue.cycle);
  const now = cycles.find((c) => covers(c, day));
  if (now && (!own || own.start > day)) issue.cycle = now.id;
}

const average = (list: number[]): number | null => (list.length ? Math.round(list.reduce((n, v) => n + v, 0) / list.length) : null);

/** Points finished per cycle lately, of the ones that were estimated. */
export const pointsPace = (cycles: Cycle[]): number | null =>
  average(cycles.filter((c) => c.closed && c.points).slice(-PACE_CYCLES).map((c) => c.points_done ?? 0));

/** Tasks finished per cycle lately, to know when too much is planned. */
export function cyclePace(cycles: Cycle[]): number | null {
  return average(cycles.filter((c) => c.closed && c.total).slice(-PACE_CYCLES).map((c) => c.finished ?? 0));
}
