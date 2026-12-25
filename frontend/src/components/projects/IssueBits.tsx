import { criteriaDone, epicColour, pointsText, SEVERITY_COLOURS } from "../../lib/projectSoftware";
import { valueText } from "../../lib/projectOwn";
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

/** What only the tasks of software projects have. Nothing is drawn for what a task does not have. */
export function SoftwareChips({ task, epic }: { task: Issue; epic?: Issue }) {
  return (
    <>
      {epic && <span className="max-w-36 truncate" title={`Épica: ${epic.title}`}><Chip colour={epicColour(epic)}>{epic.title}</Chip></span>}
      {task.type === "Error" && task.severity && <span title={`Gravedad: ${task.severity}`}><Chip colour={SEVERITY_COLOURS[task.severity]}>{task.severity}</Chip></span>}
      {task.criteria.length > 0 && <span className="font-mono text-[10.5px] text-faint" title="Criterios de aceptación cumplidos">☑ {criteriaDone(task.criteria)}</span>}
      {task.points !== null && <span className="grid h-[18px] min-w-[18px] flex-none place-items-center rounded-full bg-elevated px-1 font-mono text-[10.5px] text-dim" title={pointsText(task.points)}>{task.points}</span>}
    </>
  );
}

/** The fields of the project that are asked to be seen in the board. */
export function OwnChips({ task }: { task: Issue }) {
  const fields = useProjects((s) => s.detail?.project.fields);
  return fields?.filter((f) => f.card && task.fields[f.id] !== undefined).map((f) => {
    const text = f.kind === "check" ? f.name : f.kind === "date" ? shortDate(String(task.fields[f.id])) : valueText(task.fields[f.id]);
    return <span key={f.id} className="max-w-36 truncate" title={`${f.name}: ${valueText(task.fields[f.id])}`}><Chip>{text}</Chip></span>;
  });
}

/** Tells what a task waits for: by the keys, or by the task itself when its project is open. */
export function WaitsChip({ task, keys }: { task?: Issue; keys?: string[] }) {
  const issues = useProjects((s) => s.detail?.issues);
  const waits = keys ?? (task?.blocked ? (issues ?? []).filter((i) => task.blocked_by.includes(i.id) && !i.done).map((i) => i.key) : []);
  if (!waits.length) return null;
  return <span className="flex-none" title={`No puede avanzar hasta que se termine ${waits.join(", ")}`}><Chip colour="var(--nv-danger)">🔒 {waits[0]}{waits.length > 1 ? ` +${waits.length - 1}` : ""}</Chip></span>;
}
