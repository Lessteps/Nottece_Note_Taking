// What a software project plans and measures: versions, cycles, times and road map. Pure.

import { addDays, daysBetween } from "./habits";
import { epicsOf, pointsText } from "./projectSoftware";
import type { Issue, ProjectCycle, ProjectVersion, TaskTime } from "./types";

const GOAL = "Submeta";
const sum = (list: Issue[]): number => list.reduce((n, i) => n + (i.points ?? 0), 0);
const tasksText = (n: number): string => `${n} ${n === 1 ? "tarea" : "tareas"}`;

/** Its tasks, with what is left first. */
export function versionProgress(issues: Issue[], id: string) {
  const tasks = issues.filter((i) => i.version === id).sort((a, b) => Number(a.done) - Number(b.done) || a.number - b.number);
  const done = tasks.filter((i) => i.done);
  return { tasks, total: tasks.length, done: done.length, points: sum(tasks), pointsDone: sum(done), progress: tasks.length ? done.length / tasks.length : 0 };
}

const NOTES: Array<[string, (type: string) => boolean]> = [
  ["Novedades", (t) => t === "Historia"], ["Mejoras", (t) => t === "Mejora"], ["Errores corregidos", (t) => t === "Error"],
  ["Otros cambios", (t) => !["Historia", "Mejora", "Error"].includes(t)],
];

/** In Markdown, with only what is finished. */
export function versionNotes(version: ProjectVersion, issues: Issue[]): string {
  const done = versionProgress(issues, version.id).tasks.filter((i) => i.done);
  const parts = NOTES.map(([title, is]) => [title, done.filter((i) => is(i.type))] as const).filter(([, list]) => list.length)
    .map(([title, list]) => `## ${title}\n\n${list.map((i) => `- ${i.title} (${i.key})`).join("\n")}`);
  return `${[`# ${version.name}`, version.released ?? version.date ?? "", version.description, ...parts].filter(Boolean).join("\n\n")}\n`;
}

/** What was left at the end of each day; null for the days to come. */
export function cycleBurndown(cycle: ProjectCycle, issues: Issue[], today: string) {
  const tasks = issues.filter((i) => i.cycle === cycle.id && i.card);
  if (!tasks.length) return null;
  const byPoints = cycle.points > 0;
  const size = (i: Issue): number => (byPoints ? i.points ?? 0 : 1);
  const total = tasks.reduce((n, i) => n + size(i), 0);
  const days = daysBetween(cycle.start, cycle.end);
  return {
    unit: byPoints ? "puntos" as const : "tareas" as const, days,
    left: days.map((d) => (d > today ? null : tasks.filter((i) => !(i.done && (!i.done_at || i.done_at <= d))).reduce((n, i) => n + size(i), 0))),
    ideal: days.map((_, k) => Math.round(total * (1 - k / Math.max(1, days.length - 1)) * 100) / 100),
  };
}

/** What each of the last closed cycles finished: in points as soon as one had them. */
export function velocity(cycles: ProjectCycle[], last = 8) {
  const closed = cycles.filter((c) => c.state === "cerrado" && c.total > 0);
  const sized = closed.filter((c) => c.points > 0);
  return {
    unit: sized.length ? "puntos" as const : "tareas" as const,
    rows: (sized.length ? sized : closed).slice(-last).map((c) => ({ number: c.number, value: sized.length ? c.points_done : c.finished })),
  };
}

/** Empty when what is planned fits in what is usually finished. */
export function capacityNotice(cycle: ProjectCycle, pace: number | null, pacePoints: number | null): string {
  const byPoints = cycle.points > 0 && Boolean(pacePoints);
  const [usual, planned] = byPoints ? [pacePoints!, cycle.points] : [pace ?? 0, cycle.total];
  if (!usual || planned <= usual) return "";
  return `Sueles terminar ${byPoints ? pointsText(usual) : tasksText(usual)} por ciclo y aquí hay ${planned}. Deja en el backlog lo que pueda esperar.`;
}

const SPANS: Array<[string, number]> = [["1 día o menos", 1], ["2 a 3 días", 3], ["4 a 7 días", 7], ["1 a 2 semanas", 14], ["Más", Infinity]];

/** How many tasks took each span, and the days in which half of them were finished. */
export function spread(times: TaskTime[]) {
  if (!times.length) return null;
  const days = times.map((t) => t.days).sort((a, b) => a - b);
  return {
    half: days[Math.ceil(days.length / 2) - 1]!,
    rows: SPANS.map(([label, top], n) => ({ label, value: days.filter((d) => d <= top && d > (SPANS[n - 1]?.[1] ?? -1)).length })),
  };
}

export function limitOf(limits: Record<string, number>, column: string, count: number): { limit: number; over: boolean } | null {
  const limit = limits[column];
  return limit ? { limit, over: count > limit } : null;
}

const daysFrom = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const monthOf = (iso: string): string => `${iso.slice(0, 7)}-01`;

/** The epics in time. The ones without dates take the ones of their tasks, or of the cycles these are in. */
export function roadMap(issues: Issue[], cycles: ProjectCycle[], today: string) {
  const epicOf = epicsOf(issues);
  const cycleOf = new Map(cycles.map((c) => [c.id, c]));
  const undated: Issue[] = [];
  const dated: Array<{ epic: Issue; start: string; end: string; guessed: boolean }> = [];
  for (const epic of issues) {
    if (epic.type !== GOAL) continue;
    const own = [epic.start, epic.due].filter((d): d is string => Boolean(d));
    const dates = own.length ? own : issues.filter((i) => epicOf.get(i.id) === epic)
      .flatMap((i) => (i.start || i.due ? [i.start, i.due] : [cycleOf.get(i.cycle)?.start, cycleOf.get(i.cycle)?.end])).filter((d): d is string => Boolean(d));
    dates.sort();
    if (dates.length) dated.push({ epic, start: dates[0]!, end: dates.at(-1)!, guessed: !own.length });
    else undated.push(epic);
  }
  dated.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.epic.number - b.epic.number);
  const from = monthOf([today, ...dated.map((r) => r.start)].sort()[0]!);
  const next = (month: string): string => monthOf(addDays(month, 31));
  // What comes next is always in sight: this month and two more, at least.
  const to = addDays(next([next(next(monthOf(today))), ...dated.map((r) => monthOf(r.end))].sort().at(-1)!), -1);
  const total = daysFrom(from, to) + 1;
  const place = (iso: string): number => daysFrom(from, iso) / total;
  const months: Array<{ start: string; left: number; width: number }> = [];
  for (let m = from; m <= to; m = next(m)) months.push({ start: m, left: place(m), width: daysFrom(m, next(m)) / total });
  return {
    from, to, months, undated, today: place(today),
    rows: dated.map((r) => ({ ...r, left: place(r.start), width: (daysFrom(r.start, r.end) + 1) / total })),
  };
}
