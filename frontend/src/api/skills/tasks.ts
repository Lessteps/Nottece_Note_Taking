import {
  block, dayOf, inPeriod, lines, listed, numberOf, objectOf, periodOf, pick, REPEAT_GUIDE, repeatLabel, repeatOf, requiredText, says, textOf, timeOf,
  unknownAction, type AssistantSkill, type Proposal,
} from "../../core/assistantSkill.js";
import { ApiError } from "../../core/errors.js";
import { LAYOUT } from "../../core/vaultFormat.js";
import type { AppState } from "../appState.js";
import { tasksApi } from "../modules/tasks.js";

const SHOWN = 40;
const PRIORITY = ["", "Baja", "Media", "Alta"];

export function tasksSkill(app: AppState): AssistantSkill {
  const api = tasksApi(app);
  const all = () => api.tasks_list() as Array<Record<string, any> & { id: string; name: string }>;
  const when = (day: string, time: string): string => [day, time].filter(Boolean).join(" ");

  const fieldsOf = (p: Proposal): Record<string, unknown> => {
    const due = dayOf(p.due);
    const time = timeOf(p.due_time);
    const priority = numberOf(p.priority, "La prioridad", { min: 1, max: 3 });
    const status = textOf(p.status, 40);
    const repeat = repeatOf(p.repeat);
    return {
      ...(textOf(p.name) ? { name: textOf(p.name) } : {}),
      ...(due ? { due } : {}),
      ...(time ? { due_time: time } : {}),
      ...(priority ? { priority } : {}),
      ...(textOf(p.subject) ? { subject: textOf(p.subject, 80) } : {}),
      ...(status ? { status } : {}),
      ...(repeat ? { repeat } : {}),
    };
  };
  const shown = (f: Record<string, unknown>) => lines(
    f.name ? ["Tarea", f.name] : null,
    f.due || f.due_time ? ["Vence", when(textOf(f.due), textOf(f.due_time))] : null,
    f.priority ? ["Prioridad", PRIORITY[Number(f.priority)]] : null,
    f.subject ? ["Materia", f.subject] : null,
    f.status ? ["Estado", f.status] : null,
    f.repeat ? ["Se repite", repeatLabel(String(f.repeat))] : null,
  );

  return {
    id: "tareas",
    name: "Tareas",
    fence: "tareas-action",
    writes: [LAYOUT.tasks_dir],
    context() {
      const open = all().filter((t) => !t.done).sort((a, b) => String(a.due ?? "9").localeCompare(String(b.due ?? "9")));
      if (!open.length) return "No hay tareas pendientes.";
      const rows = open.slice(0, SHOWN).map((t) =>
        `- [${t.id}] ${t.name}${t.due ? ` · vence ${when(t.due, t.due_time ?? "")}${t.overdue ? " (atrasada)" : ""}` : ""}${t.subject ? ` · ${t.subject}` : ""}${t.status === "Sin empezar" ? "" : ` · ${t.status}`}${t.repeat ? ` · ${t.repeat_label}` : ""}`);
      return `${open.length} pendientes${open.length > SHOWN ? ` (se muestran ${SHOWN})` : ""}:\n${rows.join("\n")}`;
    },
    asks: [
      "Buscar entre todas las tareas, también las hechas. \"status\": \"hechas\" o \"pendientes\"; las fechas son las de vencimiento:",
      block("tareas-consulta", { text: "luz", status: "hechas", from: "2026-01-01", to: "2026-03-31" }),
    ].join("\n"),
    ask(q) {
      const period = periodOf(q);
      const status = textOf(q.status).toLowerCase();
      const found = all().filter((t) => (!period || inPeriod(t.due, period)) && says(q.text, t.name, t.body, t.subject)
        && (/^(hecha|completad)/.test(status) ? t.done : /^pendiente/.test(status) ? !t.done : !status || String(t.status).toLowerCase() === status))
        .sort((a, b) => String(b.due ?? b.created ?? "").localeCompare(String(a.due ?? a.created ?? "")));
      return listed("Tareas", found.map((t) =>
        `[${t.id}] ${t.name} · ${t.status}${t.due ? ` · vence ${when(t.due, t.due_time ?? "")}` : ""}${t.created ? ` · creada ${t.created}` : ""}${t.subject ? ` · ${t.subject}` : ""}${textOf(t.body) ? ` · ${textOf(t.body, found.length > 20 ? 100 : 600)}` : ""}`), 100) || "No hay tareas así.";
    },
    guide: [
      "Crear una tarea (algo por hacer, con o sin fecha). \"priority\" va de 1 (baja) a 3 (alta):",
      block("tareas-action", { action: "create_task", name: "Pagar la luz", due: "2026-01-30", due_time: "18:00", priority: 2, notes: "Texto opcional", subtasks: ["Paso opcional"] }),
      REPEAT_GUIDE,
      "Marcarla hecha (con \"done\": false vuelve a estar pendiente):",
      block("tareas-action", { action: "complete_task", task: "id o nombre exacto", done: true }),
      "Cambiarla, solo con los campos que cambian (\"status\": \"Sin empezar\", \"En progreso\", \"Completado\" o \"Bloqueado\"):",
      block("tareas-action", { action: "update_task", task: "id o nombre exacto", changes: { due: "2026-02-01" } }),
      "Borrarla, solo si lo pide:",
      block("tareas-action", { action: "delete_task", task: "id o nombre exacto" }),
    ].join("\n"),
    prepare(p) {
      switch (p.action) {
        case "create_task": {
          const t = objectOf(p.task, p);
          const fields = { ...fieldsOf(t), name: requiredText(t.name, "La tarea necesita un nombre.") };
          const steps = Array.isArray(t.subtasks) ? t.subtasks.map((s) => textOf(s)).filter(Boolean).slice(0, 50) : [];
          const notes = String(t.notes ?? "").trim().slice(0, 20_000);
          const body = [notes, steps.map((s) => `- [ ] ${s}`).join("\n")].filter(Boolean).join("\n\n");
          return {
            title: "Nueva tarea",
            lines: [...shown(fields), ...lines(["Pasos", steps.join(", ")], ["Notas", notes])],
            run: () => void api.tasks_create({ ...fields, ...(body ? { body } : {}) }),
          };
        }
        case "complete_task": {
          const task = pick(p.done === false ? all() : all().filter((t) => !t.done), p.task, "tarea");
          const done = p.done !== false;
          return {
            title: done ? "Tarea hecha" : "Tarea pendiente otra vez",
            lines: shown({ name: task.name, due: task.due }),
            run: () => void api.tasks_update(task.id, { status: done ? "Completado" : "Sin empezar" }),
          };
        }
        case "update_task": {
          const task = pick(all(), p.task, "tarea");
          const changes = fieldsOf(objectOf(p.changes));
          if (!Object.keys(changes).length) throw new ApiError("La propuesta no dice qué cambiar.");
          return {
            title: "Cambiar tarea",
            lines: [["Tarea", task.name], ...shown({ ...changes, name: undefined }), ...lines(changes.name ? ["Nuevo nombre", changes.name] : null)],
            run: () => void api.tasks_update(task.id, changes),
          };
        }
        case "delete_task": {
          const task = pick(all(), p.task, "tarea");
          return { title: "Borrar tarea", danger: true, lines: shown({ name: task.name, due: task.due }), run: () => void api.tasks_delete(task.id) };
        }
        default: return unknownAction(p.action);
      }
    },
  };
}
