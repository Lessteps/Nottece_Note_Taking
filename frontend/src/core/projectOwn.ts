/** Changes that go through several tasks of a project: its own types, and what is changed or deleted at once. */

import type { Issue, ProjectManager } from "./projectManager";
import { T_GOAL, T_SUBTASK, T_TASK } from "./projectManager";
import { tidyRules } from "./projectRules";
import type { OwnType } from "../lib/types";

/** `was` tells the name a type had. The tasks of a type that is gone become ordinary ones. */
export function saveTypes(pm: ProjectManager, pid: string, types: Array<OwnType & { was?: string }>): void {
  const project = pm.get(pid)!;
  const names = new Map(types.filter((t) => t.was).map((t) => [t.was!, t.name]));
  const old = new Set(project.types.map((t) => t.name));
  const kept = new Set(types.map((t) => t.name));
  pm.update(pid, { extra: { types: types.length ? types.map(({ name, icon, colour }) => ({ name, icon, colour })) : null } });
  for (const i of [...pm.issues(pid)]) {
    if (!old.has(i.type)) continue;
    const type = names.get(i.type) ?? (kept.has(i.type) ? i.type : T_TASK);
    if (type !== i.type) pm.updateIssue(pid, i.id, { type });
  }
  tidyRules(pm, pid, { types: Object.fromEntries(names) });
}

/** What of a change is for a task: a subtask goes where its task does, an epic is not planned, and nothing goes inside itself. */
function forTask(pm: ProjectManager, issue: Issue, fields: Record<string, any>): Record<string, any> {
  const own = { ...fields };
  if (issue.card !== issue) delete own.cycle;
  if (issue.type === T_GOAL || issue.type === T_SUBTASK) {
    delete own.version;
    delete own.points;
  }
  if (own.parent && (own.parent === issue.id || pm.descendants(issue).some((d) => d.id === own.parent))) delete own.parent;
  // An epic among the chosen ones is what groups them, not one more to be moved.
  if (issue.type === T_SUBTASK || (issue.type === T_GOAL && own.parent)) delete own.parent;
  return own;
}

/** `labels` are the ones to add and to take away; everything else is put as it is. */
export function changeMany(pm: ProjectManager, pid: string, ids: string[], fields: Record<string, any>, labels: { add: string[]; remove: string[] }): { changed: number; skipped: number } {
  let changed = 0;
  for (const id of ids) {
    const issue = pm.getIssue(pid, id)!;
    const { status, parent, ...rest } = forTask(pm, issue, fields);
    if (labels.add.length || labels.remove.length) rest.labels = [...new Set([...issue.labels.filter((l) => !labels.remove.includes(l)), ...labels.add])];
    if (status === undefined && parent === undefined && !Object.keys(rest).length) continue;
    if (Object.keys(rest).length) pm.updateIssue(pid, id, rest);
    if (parent !== undefined && parent !== issue.parent) pm.reparent(pid, id, parent || null);
    // To the end of its column, as when it is chosen in the list.
    if (status !== undefined && status !== issue.status) pm.move(pid, id, status, 10 ** 6);
    changed++;
  }
  return { changed, skipped: ids.length - changed };
}
