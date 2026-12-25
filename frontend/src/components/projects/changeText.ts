// A line of the history of a task, as a person reads it. Pure.

import { PRIORITY_NAMES } from "../common/forms";
import { pointsText, SOFTWARE, typeName } from "../../lib/projectSoftware";
import { shortDate } from "../../lib/tasks";
import type { TaskChange } from "../../lib/types";

const NAMES: Record<string, string> = {
  title: "el título", type: "el tipo", status: "el estado", priority: "la prioridad", blocked_by: "a qué espera", assignee: "el responsable",
  cycle: "el ciclo", version: "la versión", parent: "el padre", start: "el inicio", due: "el vencimiento", due_time: "la hora", repeat: "la repetición",
  repeat_until: "el fin de la repetición", reminder: "el recordatorio", estimate_min: "la estimación", labels: "las etiquetas", linked_folder: "la carpeta vinculada", linked_notes: "las notas vinculadas", attachments: "los adjuntos",
  points: "los puntos", severity: "la gravedad", criteria: "los criterios", colour: "el color",
};

function value(field: string, v: string): string {
  if (field === "priority") return PRIORITY_NAMES[Number(v)] ?? v;
  if (field === "estimate_min") return `${v} min`;
  if (field === "points") return pointsText(Number(v));
  if (field === "reminder") return v.replace("T", " ");
  return ["start", "due", "repeat_until"].includes(field) ? shortDate(v) : v;
}

/** What a rule did is told as such; passing to another cycle by itself has its own words. */
export function changeText(change: TaskChange, kind = ""): string {
  const text = plainText(change, kind);
  return change.auto && change.field !== "cycle" ? `${text} (por una regla)` : text;
}

function plainText({ field, from, to, auto }: TaskChange, kind: string): string {
  if (field === "type" && kind === SOFTWARE) return `cambió el tipo: ${typeName(from, { kind })} → ${typeName(to, { kind })}`;
  if (field === "criteria" && (from === to || !from || !to)) return to ? "cambió los criterios" : "quitó los criterios";
  if (field === "colour") return "cambió el color";
  if (field === "inbox") return "la aceptó de la bandeja";
  if (field === "created") return "creó la tarea";
  if (field === "repeated") return to ? `la terminó (era para el ${shortDate(to)})` : "la terminó";
  if (field === "description") return "cambió la descripción";
  if (field === "in_calendar") return to ? "la puso en el calendario" : "la quitó del calendario";
  if (field === "attachments" || field === "repeat") return `cambió ${NAMES[field]}`;
  if (field === "cycle" && auto) return !to ? "volvió al backlog" : from ? `pasó sin terminar al ${to}` : `quedó en el ${to}`;
  if (field === "cycle" && !to) return "la devolvió al backlog";
  // A field of the project, by its name.
  const what = field.startsWith("own:") ? `«${field.slice(4)}»` : NAMES[field] ?? field;
  if (from && to) return `cambió ${what}: ${value(field, from)} → ${value(field, to)}`;
  return to ? `puso ${what}: ${value(field, to)}` : from ? `quitó ${what} (${value(field, from)})` : `cambió ${what}`;
}
