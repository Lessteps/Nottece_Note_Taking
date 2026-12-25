/**
 * Follows the rules of a project. They act when something happens to a task in this device; the ones of what is
 * overdue, when the project is read. What a rule does can set off another one, but each acts once per task and change.
 */

import { ISSUE_TYPES, PROJECT_STATUSES } from "./vaultFormat";
import { formatDate } from "./dates";
import type { Issue, ProjectManager } from "./projectManager";
import { peopleOf } from "./projectPeople";
import { parseRules, RAISE, renameRules, ruleProblem, type RuleWorld } from "../lib/projectRules";
import type { ProjectRule } from "../lib/types";

const GROUP = "Submeta";
const [, , PAUSED, DONE] = PROJECT_STATUSES;

/** What has already acted in the change under way, by the vault it is made in. */
const acting = new WeakMap<ProjectManager, Set<string>>();

export function worldOf(pm: ProjectManager, pid: string): RuleWorld {
  const p = pm.get(pid)!;
  return { columns: p.columns, types: [...ISSUE_TYPES, ...p.types.map((t) => t.name)], people: peopleOf(pm, pid).map((x) => x.id) };
}

/** The ones that can work: a rule may name what another device has not sent yet. */
function rulesOf(pm: ProjectManager, pid: string): ProjectRule[] {
  const rules = parseRules(pm.get(pid)?.extra.rules);
  if (!rules.length) return rules;
  const world = worldOf(pm, pid);
  return rules.filter((r) => !ruleProblem(r, world));
}

export function saveRules(pm: ProjectManager, pid: string, rules: ProjectRule[]): void {
  pm.update(pid, { extra: { rules: rules.length ? rules.map(({ id, when, of, then, to }) => ({ id, when, ...(of && { of }), then, to })) : null } });
}

/** After columns, types or people change: the rules take the new names, and the ones that name what is gone go away. */
export function tidyRules(pm: ProjectManager, pid: string, names: Parameters<typeof renameRules>[1] = {}): void {
  const old = parseRules(pm.get(pid)?.extra.rules);
  if (!old.length) return;
  const world = worldOf(pm, pid);
  saveRules(pm, pid, renameRules(old, names).filter((r) => !ruleProblem(r, world)));
}

function act(pm: ProjectManager, rule: ProjectRule, issue: Issue): void {
  const done = acting.get(pm)!;
  const once = `${rule.id} ${issue.id}`;
  if (done.has(once)) return;
  done.add(once);
  const [pid, id] = [issue.project, issue.id];
  if (rule.then === "status") {
    if (issue.status !== rule.to) pm.move(pid, id, rule.to, 10 ** 6, true);
  } else if (rule.then === "priority") {
    const priority = rule.to === RAISE ? Math.min(4, issue.priority + 1) : Number(rule.to);
    if (priority !== issue.priority) pm.updateIssue(pid, id, { priority }, true);
  } else if (rule.then === "assignee") {
    if (issue.assignee !== rule.to) pm.updateIssue(pid, id, { assignee: rule.to }, true);
  } else if (!issue.labels.includes(rule.to)) {
    pm.updateIssue(pid, id, { labels: [...issue.labels, rule.to] }, true);
  }
}

function follow(pm: ProjectManager, work: () => void): void {
  if (acting.has(pm)) return work();
  acting.set(pm, new Set());
  try {
    work();
  } finally {
    acting.delete(pm);
  }
}

/** `was`: how the task was before the change; null when it is new. */
export function followRules(pm: ProjectManager, pid: string, xid: string, was: { status: string; is_done: boolean } | null): void {
  const rules = rulesOf(pm, pid);
  const issue = rules.length ? pm.getIssue(pid, xid) : null;
  if (!issue || (was && was.status === issue.status)) return;
  follow(pm, () => {
    // Each one is read again: the rule before may have changed it.
    const run = (when: ProjectRule["when"], id: string, fits: (r: ProjectRule) => boolean = () => true): void => {
      for (const r of rules) {
        const now = r.when === when && fits(r) ? pm.getIssue(pid, id) : null;
        if (now) act(pm, r, now);
      }
    };
    if (!was) return run("created", xid, (r) => !r.of || r.of === issue.type);
    run("enters", xid, (r) => r.of === issue.status);
    if (!issue.is_done || was.is_done) return;
    const all = pm.issues(pid);
    const parent = all.find((i) => i.id === issue.parent);
    if (parent && !parent.is_done && parent.children.every((c) => c.is_done)) run(parent.type === GROUP ? "group" : "subtasks", parent.id);
    for (const i of all) if (!i.is_done && i.blocked_by.includes(xid) && !i.is_blocked) run("unblocked", i.id);
  });
}

/** What is overdue by `day`. Each task keeps the date a rule already acted for. Safe to repeat. */
export function followOverdue(pm: ProjectManager, pid: string, day: Date): void {
  const p = pm.get(pid);
  if (!p || p.status === PAUSED || p.status === DONE) return;
  const rules = rulesOf(pm, pid).filter((r) => r.when === "overdue");
  if (!rules.length) return;
  for (const { id } of pm.issues(pid).filter((i) => i.is_overdue(day))) {
    for (const rule of rules) {
      const issue = pm.getIssue(pid, id)!;
      const due = formatDate(issue.due!, "%Y-%m-%d");
      const told = (issue.extra.ruled ?? {}) as Record<string, string>;
      if (issue.is_done || told[rule.id] === due) continue;
      const ruled = Object.fromEntries([...rules.filter((r) => told[r.id]).map((r) => [r.id, told[r.id]]), [rule.id, due]]);
      pm.updateIssue(pid, id, { extra: { ruled } }, true);
      follow(pm, () => act(pm, rule, pm.getIssue(pid, id)!));
    }
  }
}
