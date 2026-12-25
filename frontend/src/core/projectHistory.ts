/**
 * What happened to each task, field by field. Only ever added to, in a file per
 * device and month: two devices never write the same one.
 *
 *     .notevault/proyectos/<project-id>/historial/<device>-AAAA-MM.jsonl
 *
 * Values are kept as they are read («Ana», «Ciclo 3», «WEB-2»): they still tell
 * what happened once that person, cycle or task is gone.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { formatIsoDatetime, todayIso } from "./dates";
import { criteriaDone, dumpCriteria, parseCriteria } from "../lib/projectSoftware";
import { parseFields, parseValues, valueText } from "../lib/projectOwn";
import { cyclesOf } from "./projectCycles";
import type { Issue, ProjectManager } from "./projectManager";
import { me, peopleOf } from "./projectPeople";
import { versionsOf } from "./projectVersions";
import { formatLayout, LAYOUT } from "./vaultFormat";

export interface HistoryEntry {
  /** ISO, in UTC. */
  at: string;
  by: string;
  name: string;
  /** The app did it by itself, as when a cycle ends. */
  auto?: boolean;
  field: string;
  from: string;
  to: string;
}

/** In the order they are told. */
const FIELDS = [
  "title", "type", "status", "priority", "blocked_by", "assignee", "cycle", "version", "parent", "start", "due", "due_time",
  "repeat", "repeat_until", "reminder", "estimate_min", "points", "severity", "criteria", "colour", "fields", "labels", "linked_folder", "linked_notes", "attachments", "in_calendar", "description", "inbox",
] as const;

export type Snapshot = Record<(typeof FIELDS)[number], string>;

const text = (v: unknown): string => {
  if (v instanceof Date) return todayIso(v);
  if (Array.isArray(v)) return v.join(", ");
  return v === null || v === undefined || v === false ? "" : String(v);
};

export function snapshot(issue: Issue): Snapshot {
  const out = Object.fromEntries(FIELDS.map((f) => [f, text(f === "linked_folder" || f === "linked_notes" ? issue.extra[f] : f === "criteria" || f === "fields" ? "" : issue[f])])) as Snapshot;
  // Whole, to notice any change; the history only tells how many are done.
  const criteria = parseCriteria(issue.extra.criteria);
  if (criteria.length) out.criteria = JSON.stringify(dumpCriteria(criteria));
  const own = parseValues(issue.extra.fields);
  if (Object.keys(own).length) out.fields = JSON.stringify(Object.fromEntries(Object.entries(own).sort()));
  if (issue.reminder) out.reminder = formatIsoDatetime(issue.reminder);
  return out;
}

const dirOf = (pm: ProjectManager, pid: string): string => path.join(pm.vaultRoot, formatLayout(LAYOUT.project_history_dir, { id: pid }));

/** As a person reads it. */
function shown(pm: ProjectManager, pid: string, field: string, value: string): string {
  if (!value) return "";
  if (field === "assignee") return peopleOf(pm, pid).find((p) => p.id === value)?.name ?? "";
  if (field === "cycle") {
    const cycle = cyclesOf(pm, pid).find((c) => c.id === value);
    return cycle ? `Ciclo ${cycle.number}` : "";
  }
  if (field === "version") return versionsOf(pm, pid).find((v) => v.id === value)?.name ?? "";
  if (field === "parent" || field === "blocked_by") {
    const issues = pm.issues(pid);
    return value.split(", ").map((id) => issues.find((i) => i.id === id)?.key).filter(Boolean).join(", ");
  }
  if (field === "criteria") return criteriaDone(parseCriteria(JSON.parse(value)));
  // The long text is not copied: what it says is in the task.
  return field === "description" ? "" : value;
}

/** Each field of the project is told by its name, as «own:Cliente». */
function ownChanges(pm: ProjectManager, pid: string, before: string, now: string): Array<[string, string, string]> {
  const [from, to] = [before, now].map((v) => parseValues(v ? JSON.parse(v) : null)) as [Record<string, never>, Record<string, never>];
  return parseFields(pm.get(pid)?.extra.fields).filter((f) => from[f.id] !== to[f.id]).map((f) => [`own:${f.name}`, valueText(from[f.id]), valueText(to[f.id])]);
}

/** Tells what changed since `before`, or that the task is new. A history that cannot be written never stops the work. */
export function record(pm: ProjectManager, issue: Issue, before: Snapshot | undefined, auto: boolean): void {
  const now = snapshot(issue);
  const changed: Array<[string, string, string]> = before
    ? FIELDS.filter((f) => now[f] !== before[f]).flatMap((f): Array<[string, string, string]> => (f === "fields" ? ownChanges(pm, issue.project, before[f], now[f])
      : [[f, shown(pm, issue.project, f, before[f]), shown(pm, issue.project, f, now[f])]]))
    : [["created", "", ""]];
  append(pm, issue, changed, auto);
}

/** A repeated task never stays finished: each time is told, with the day it was for. */
export function recordRepeat(pm: ProjectManager, issue: Issue, due: Date | null): void {
  append(pm, issue, [["repeated", "", text(due)]], false);
}

function append(pm: ProjectManager, issue: Issue, changed: Array<[string, string, string]>, auto: boolean): void {
  if (!changed.length) return;
  try {
    const who = auto ? null : me(pm);
    const at = new Date().toISOString();
    const lines = changed.map(([field, from, to]) => JSON.stringify({
      at, by: who?.id ?? "", name: who?.name ?? "", ...(auto && { auto }), issue: issue.id, field, from, to,
    }));
    const dir = dirOf(pm, issue.project);
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, `${pm.device}-${at.slice(0, 7)}.jsonl`), `${lines.join("\n")}\n`, "utf-8");
  } catch (e) {
    console.error("The history of a task could not be written:", (e as Error).message);
  }
}

/** The lines that hold `text`, oldest first. */
function read(pm: ProjectManager, pid: string, text: string): Array<HistoryEntry & { issue: string }> {
  const dir = dirOf(pm, pid);
  if (!fs.existsSync(dir)) return [];
  const out: Array<HistoryEntry & { issue: string }> = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".jsonl")) continue;
    for (const line of fs.readFileSync(path.join(dir, file), "utf-8").split("\n")) {
      if (!line.includes(text)) continue;
      try {
        out.push(JSON.parse(line));
      } catch { /* A line cut short when the device went off. */ }
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** Of one task, oldest first. */
export function historyOf(pm: ProjectManager, pid: string, xid: string): HistoryEntry[] {
  return read(pm, pid, xid).filter((h) => h.issue === xid).map(({ issue: _, ...entry }) => entry);
}

/** When each task first left the column where the work waits. */
export function startsOf(pm: ProjectManager, pid: string, firstColumn: string): Map<string, Date> {
  const out = new Map<string, Date>();
  for (const h of read(pm, pid, '"status"')) if (h.field === "status" && h.to !== firstColumn && !out.has(h.issue)) out.set(h.issue, new Date(h.at));
  return out;
}
