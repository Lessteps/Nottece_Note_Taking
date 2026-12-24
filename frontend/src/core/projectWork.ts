/** What to work on, from every project at once. Each task is told once, in the first group it belongs to. */

import { currentCycle } from "./projectCycles";
import { type Issue, P_DONE, P_PAUSED, type Project, type ProjectManager, T_GOAL } from "./projectManager";
import { me, peopleOf } from "./projectPeople";

export type WorkGroup = "Vencidas" | "Para hoy" | "Bloqueadas" | "En curso" | "En este ciclo";

/** Mine is what I have and what nobody has; `all` is also what others do. Without people in a project, all of it is mine. */
export function workOf(pm: ProjectManager, all = false): Array<[WorkGroup, Array<[Project, Issue]>]> {
  const groups: Record<WorkGroup, Array<[Project, Issue]>> = { Vencidas: [], "Para hoy": [], Bloqueadas: [], "En curso": [], "En este ciclo": [] };
  const mine = me(pm)?.id;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (const p of pm.projects()) {
    if (p.status === P_DONE || p.status === P_PAUSED) continue;
    const people = new Set(peopleOf(pm, p.id).map((x) => x.id));
    const cycle = p.cycle_weeks ? currentCycle(pm, p.id)?.id : undefined;
    for (const i of pm.issues(p.id)) {
      if (i.is_done || (i.type === T_GOAL && i.children.length)) continue;
      if (!all && people.has(i.assignee) && i.assignee !== mine) continue;
      const group: WorkGroup | null = i.is_overdue(today) ? "Vencidas"
        : i.occursOn(today) ? "Para hoy"
          : i.is_blocked ? "Bloqueadas"
            : i.status !== p.columns[0] ? "En curso"
              : cycle && i.card === i && i.cycle === cycle ? "En este ciclo" : null;
      if (group) groups[group].push([p, i]);
    }
  }
  const time = (i: Issue): number => i.due?.getTime() ?? Infinity;
  const by = ([, a]: [Project, Issue], [, b]: [Project, Issue]): number => (time(a) === time(b) ? 0 : time(a) - time(b)) || b.priority - a.priority || a.order - b.order;
  return (Object.entries(groups) as Array<[WorkGroup, Array<[Project, Issue]>]>).filter(([, rows]) => rows.length).map(([g, rows]) => [g, rows.sort(by)]);
}
