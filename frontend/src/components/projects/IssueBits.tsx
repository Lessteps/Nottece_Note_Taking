import type { Issue } from "../../lib/types";
import { shortDate } from "../../lib/tasks";
import { Chip, PRIORITY_COLOURS, PRIORITY_GLYPHS, PRIORITY_NAMES } from "../common/forms";
import { ink } from "../../lib/ink";
import { useProjects } from "../../store/projects";

export function PriorityMark({ p }: { p: number }) {
  return <span title={PRIORITY_NAMES[p]} className="font-mono text-[12px]" style={{ color: ink(PRIORITY_COLOURS[p]) }}>{PRIORITY_GLYPHS[p]}</span>;
}

export function DueChip({ issue }: { issue: Issue }) {
  if (!issue.due) return null;
  return <Chip colour={issue.overdue ? "var(--nv-danger)" : "var(--nv-dim)"}>⏰ {shortDate(issue.due)}{issue.due_time ? ` ${issue.due_time}` : ""}{issue.repeat ? " ↻" : ""}</Chip>;
}

/** Tells what a task waits for: by the keys, or by the task itself when its project is open. */
export function WaitsChip({ task, keys }: { task?: Issue; keys?: string[] }) {
  const issues = useProjects((s) => s.detail?.issues);
  const waits = keys ?? (task?.blocked ? (issues ?? []).filter((i) => task.blocked_by.includes(i.id) && !i.done).map((i) => i.key) : []);
  if (!waits.length) return null;
  return <span className="flex-none" title={`No puede avanzar hasta que se termine ${waits.join(", ")}`}><Chip colour="var(--nv-danger)">🔒 {waits[0]}{waits.length > 1 ? ` +${waits.length - 1}` : ""}</Chip></span>;
}
