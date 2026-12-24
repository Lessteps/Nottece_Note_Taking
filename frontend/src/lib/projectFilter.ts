// What is shown of a project in the board and the list, and the filters kept with a name. Pure.

import { addDays, weekStart } from "./habits";
import { valueText } from "./projectOwn";
import type { Issue, ProjectDetail, SavedFilter, TaskFilter } from "./types";

/** In `person`, the tasks of nobody. */
export const NOBODY = "nadie";

export const EMPTY_FILTER: TaskFilter = { q: "", type: "", priority: 0, person: "", label: "", goal: "", version: "", overdue: false, week: false, own: {} };

/** Only what filters something. */
export function used(f: TaskFilter): Partial<TaskFilter> {
  const own = Object.fromEntries(Object.entries(f.own).filter(([, v]) => v));
  const rest = Object.fromEntries(Object.entries(f).filter(([k, v]) => k !== "own" && v));
  return { ...rest, ...(Object.keys(own).length && { own }) };
}

export const isEmptyFilter = (f: TaskFilter): boolean => !Object.keys(used(f)).length;

export function sameFilter(a: TaskFilter, b: TaskFilter): boolean {
  const flat = (f: TaskFilter): string => JSON.stringify(Object.entries({ ...EMPTY_FILTER, ...used(f) }).map(([k, v]) => [k, k === "own" ? Object.entries(v as object).sort() : v]).sort());
  return flat(a) === flat(b);
}

export function readFilter(raw: unknown): TaskFilter {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...EMPTY_FILTER, own: {} };
  for (const [k, empty] of Object.entries(EMPTY_FILTER)) if (k !== "own" && typeof r[k] === typeof empty) out[k] = r[k];
  if (r.own && typeof r.own === "object") out.own = Object.fromEntries(Object.entries(r.own).filter(([, v]) => typeof v === "string" && v));
  return out as unknown as TaskFilter;
}

export function parseFilters(raw: unknown): SavedFilter[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((f) => f && typeof f === "object" && typeof f.id === "string" && typeof f.name === "string" && f.name).map((f) => ({ id: f.id, name: f.name, filter: readFilter(f.filter) }));
}

/** Tells whether a task passes every condition of the filter. */
export function matcher(f: TaskFilter, { issues, project }: Pick<ProjectDetail, "issues" | "project">, today: string): (i: Issue) => boolean {
  const q = f.q.trim().toLowerCase();
  const sunday = addDays(weekStart(today), 6);
  const under = new Set<string>();
  if (f.goal) {
    const byId = new Map(issues.map((i) => [i.id, i]));
    const walk = (id: string): void => {
      for (const c of byId.get(id)?.children ?? []) if (!under.has(c)) { under.add(c); walk(c); }
    };
    walk(f.goal);
  }
  const own = project.fields.filter((x) => f.own[x.id]);
  return (i) => (!q || `${i.key} ${i.title} ${i.labels.join(" ")} ${i.description}`.toLowerCase().includes(q))
    && (!f.type || i.type === f.type) && (!f.priority || i.priority === f.priority) && (!f.label || i.labels.includes(f.label))
    && (!f.goal || under.has(i.id)) && (!f.version || i.version === f.version) && (!f.person || i.assignee === (f.person === NOBODY ? "" : f.person))
    && (!f.overdue || i.overdue) && (!f.week || Boolean(i.due && !i.done && i.due <= sunday))
    && own.every((x) => (x.kind === "check" ? (i.fields[x.id] === true) === (f.own[x.id] === "sí") : valueText(i.fields[x.id]) === f.own[x.id]));
}
