/** A project made with the tasks of another app. What is written is decided in `lib/projectImport`. */

import type { ImportPlan } from "../lib/projectImport";
import { MAX_OWN, NO_COLOUR, NO_ICON } from "../lib/projectOwn";
import { SOFTWARE } from "../lib/projectSoftware";
import { parseIsoDate } from "./dates";
import { Issue, type Project, ProjectManager, T_TASK } from "./projectManager";
import { savePerson } from "./projectPeople";
import { saveVersion } from "./projectVersions";
import { newId } from "./store";

export function importProject(pm: ProjectManager, name: string, plan: ImportPlan): Project {
  const types = plan.types.slice(0, MAX_OWN);
  const taken = pm.projects().some((p) => p.key === plan.key);
  const p = pm.create(name, {
    columns: plan.columns, done_column: plan.done, ...(plan.key && !taken && { key: plan.key }), ...(plan.software && { kind: SOFTWARE }),
    ...(types.length && { extra: { types: types.map((t) => ({ name: t, icon: NO_ICON, colour: NO_COLOUR })) } }),
  });
  const people = new Map(plan.people.map((x) => [x, savePerson(pm, p.id, { name: x }).id]));
  const versions = new Map((plan.software ? plan.versions : []).map((v) => [v, saveVersion(pm, p.id, { name: v, date: null, released: null, description: "" }).id]));
  const ids = plan.tasks.map(() => newId("x"));
  const now = new Date();
  plan.tasks.forEach((t, i) => {
    const issue = new Issue({
      id: ids[i], project: p.id, number: t.number || i + 1, type: types.includes(t.type) || !plan.types.includes(t.type) ? t.type : T_TASK, title: t.title, status: t.status,
      priority: t.priority, order: i + 1, created: parseIsoDate(t.created) ?? now, updated: now,
    });
    issue.done_column = p.done_column;
    issue.key_prefix = p.key;
    ProjectManager._applyIssue(issue, {
      parent: ids[t.parent] ?? "", assignee: people.get(t.assignee) ?? "", version: versions.get(t.version) ?? "", labels: t.labels,
      points: t.points, start: t.start, due: t.due, description: t.description,
    });
    ProjectManager._stampDone(issue, p.done_column, parseIsoDate(t.done_at) ?? issue.created);
    pm.saveIssue(issue);
  });
  return p;
}
