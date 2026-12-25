// What a click on a calendar block does: open the editor for events,
// routines and tasks; a small menu (tick / open the module) for the rest.
// Integrated blocks open their composite events & subject topic navigator.
// Right-click provides context menus to add, hide, or delete events.

import {
  Check,
  CheckSquare,
  Clock,
  ExternalLink,
  EyeOff,
  Layers,
  MapPin,
  Pencil,
  Plus,
  Repeat,
  Trash2,
  Undo2,
} from "lucide-react";
import { api } from "../../lib/bridge";
import type { Occurrence } from "../../lib/types";
import { isModuleAvailable, useApp, type ModuleId } from "../../store/app";
import { useCalendar } from "../../store/calendar";
import { openMenu, type MenuItem } from "../ui";

const MODULE_OF: Record<string, [ModuleId, string]> = {
  metas: ["metas", "Metas"],
  proyectos: ["proyectos", "Proyectos"],
  finanzas: ["finanzas", "Finanzas"],
  habit: ["habits", "Hábitos"],
  exercise: ["ejercicio", "Ejercicio"],
  project: ["proyectos", "Proyectos"],
  mentor: ["mentor", "Mentor"],
  mentor_study: ["mentor", "Mentor"],
  integrated_block: ["mentor", "Mentor"],
};

/** A study block of the plan. Without the Mentor module there is no plan to open: it is an event like any other. */
export function isIntegratedBlock(occ: Occurrence): boolean {
  if (!isModuleAvailable("mentor", useApp.getState().info)) return false;
  if (occ.kind === "integrated_block") return true;
  if (occ.id.startsWith("mentor:block:") || occ.id.startsWith("integrated:")) return true;
  if (occ.id.startsWith("rt_area_") || occ.id === "rt_practica_sdd" || occ.id === "rt_skill_gym") return true;
  if (occ.links?.some((l) => l.type === "integrated_block" || l.type === "mentor_day")) return true;
  const title = (occ.title || "").toLowerCase();
  if (
    title.includes("bloque integrado") ||
    title.includes("· mentor") ||
    title.includes("mapa de proyectos") ||
    title.includes("skill gym") ||
    title.includes("gimnasio de habilidades") ||
    title.includes("práctica diaria")
  )
    return true;
  if (
    (occ.source === "mentor" || occ.kind === "mentor_study") &&
    (title.includes("backend") || title.includes("frontend") || title.includes("databases") || title.includes("estudio") || title.includes("desarrollo"))
  )
    return true;
  return false;
}

export function getHabitIdFromOcc(occ: Occurrence): string | null {
  const link = occ.links?.find((l) => l.type === "habit" || l.type === "habits");
  if (link && link.id) return String(link.id);
  if (occ.id.startsWith("habit:")) {
    const raw = occ.id.slice("habit:".length);
    return raw.split("_")[0] || null;
  }
  return null;
}

export function getExerciseIdFromOcc(occ: Occurrence): string | null {
  if (occ.id.startsWith("ex_")) {
    const parts = occ.id.slice(3).split("_");
    if (parts.length >= 2) {
      return `${parts[0]}_${parts[1]}`;
    }
  }
  return null;
}

export async function removeOccurrenceOrHideHabit(occ: Occurrence): Promise<void> {
  const cal = useCalendar.getState();
  const app = useApp.getState();

  // 1. Hábito: Desactivar casilla 'Mostrar en calendario' sin borrar el hábito
  const habitId = getHabitIdFromOcc(occ);
  if (habitId) {
    try {
      await api.habitsUpdate(habitId, { in_calendar: false });
      await cal.load();
      app.toast("info", `Hábito «${occ.title}» quitado del calendario (se mantiene en tus hábitos)`);
    } catch (e) {
      app.toast("error", `Error al ocultar hábito: ${(e as Error).message}`);
    }
    return;
  }

  // 2. Ejercicio de rutina de gimnasio
  const exerciseId = getExerciseIdFromOcc(occ);
  if (exerciseId || occ.source === "exercise" || occ.kind === "exercise") {
    try {
      const entry = exerciseId ? (await api.exSchedules())[exerciseId] : undefined;
      if (exerciseId && entry) {
        await api.exSchedulesUpdate({ [exerciseId]: { ...entry, in_calendar: false } });
        await cal.load();
        app.toast("info", `Ejercicio quitado del calendario`);
        return;
      }
    } catch {
      // fallback
    }
  }

  // 3. Evento normal
  if (occ.kind === "event") {
    try {
      await api.calDelete({ kind: "event", id: occ.id, date: occ.date }, "all");
      await cal.load();
      app.toast("info", `Evento «${occ.title}» eliminado`);
    } catch (e) {
      app.toast("error", `Error al eliminar evento: ${(e as Error).message}`);
    }
    return;
  }

  // 4. Rutina
  if (occ.kind === "routine") {
    try {
      await api.calDelete({ kind: "routine", id: occ.id, date: occ.date }, "all");
      await cal.load();
      app.toast("info", `Rutina «${occ.title}» eliminada`);
    } catch (e) {
      app.toast("error", `Error al eliminar rutina: ${(e as Error).message}`);
    }
    return;
  }

  // 5. Tarea
  if (occ.kind === "task") {
    try {
      await api.tasksDelete(occ.id);
      await cal.load();
      app.toast("info", `Tarea «${occ.title}» eliminada`);
    } catch (e) {
      app.toast("error", `Error al eliminar tarea: ${(e as Error).message}`);
    }
    return;
  }

  // 6. Metas / Goal item
  if (occ.source === "metas" || occ.kind === "goal_item") {
    const goalLink = occ.links?.find((l) => l.type === "goal");
    if (goalLink && goalLink.id) {
      try {
        if (goalLink.item) {
          await api.goalItemUpdate(String(goalLink.id), String(goalLink.item), { in_calendar: false });
        } else {
          await api.goalsUpdate(String(goalLink.id), { in_overview: false });
        }
        await cal.load();
        app.toast("info", `Meta quitada del calendario`);
        return;
      } catch (e) {
        app.toast("error", `Error al ocultar meta: ${(e as Error).message}`);
      }
    }
  }
}

function formatOccTimeRange(occ: Occurrence): string {
  if (!occ.start) return "Todo el día";
  const [hStr, mStr] = occ.start.split(":");
  const startMin = (Number(hStr) || 0) * 60 + (Number(mStr) || 0);
  const dur = Math.max(0, Number(occ.duration_min) || 0);
  if (!dur) return occ.start;
  const endMin = (startMin + dur) % (24 * 60);
  const endStr = `${String(Math.floor(endMin / 60)).padStart(2, "0")}:${String(endMin % 60).padStart(2, "0")}`;
  const durLabel =
    dur >= 60
      ? dur % 60 === 0
        ? `${dur / 60}h`
        : `${Math.floor(dur / 60)}h ${dur % 60}m`
      : `${dur} min`;
  return `${occ.start} – ${endStr} (${durLabel})`;
}

function occKindLabel(occ: Occurrence): string {
  if (occ.id.startsWith("habit:") || occ.source === "habit" || occ.kind === "habit") return "Hábito";
  if (occ.source === "exercise" || occ.kind === "exercise") return "Ejercicio";
  if (occ.kind === "routine") return "Rutina";
  if (occ.kind === "event") return "Evento";
  if (occ.kind === "task") return "Tarea";
  if (occ.source === "metas" || occ.kind === "goal_item") return "Meta";
  if (isIntegratedBlock(occ)) return "Bloque Mentor";
  return occ.kind || "Bloque";
}

function buildOccurrenceDetailItems(occ: Occurrence): MenuItem[] {
  const timeText = formatOccTimeRange(occ);
  const kindLabel = occKindLabel(occ);
  const notesText = (occ.notes || occ.description || "").trim();
  return [
    {
      custom: (
        <div className="flex flex-col gap-1.5 px-2.5 py-2 text-left">
          <div className="flex items-start gap-2">
            <span
              className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: occ.colour || "var(--color-accent)" }}
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold leading-snug text-text break-words">
                {occ.title}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-dim">
                <span className="inline-flex items-center gap-1 font-mono">
                  <Clock size={11} aria-hidden />
                  {occ.date} · {timeText}
                </span>
                <span className="rounded bg-panel px-1.5 py-0.5 text-[10px] font-semibold text-dim">
                  {kindLabel}
                </span>
                {occ.checkable && (
                  <span
                    className={
                      occ.done
                        ? "rounded bg-mint/15 px-1.5 py-0.5 text-[10px] font-semibold text-mint"
                        : "rounded bg-panel px-1.5 py-0.5 text-[10px] text-faint"
                    }
                  >
                    {occ.done ? "Completado" : "Pendiente"}
                  </span>
                )}
              </div>
            </div>
          </div>
          {occ.location && (
            <div className="flex items-center gap-1.5 text-[11.5px] text-dim">
              <MapPin size={12} className="shrink-0 text-faint" aria-hidden />
              <span className="break-words">{occ.location}</span>
            </div>
          )}
          {occ.reminder_min != null && occ.reminder_min > 0 && (
            <div className="text-[11px] text-faint">
              Recordatorio: {occ.reminder_min} min antes
            </div>
          )}
          {notesText && (
            <p className="whitespace-pre-wrap rounded-md border border-line/70 bg-panel/70 px-2 py-1.5 text-[11.5px] leading-relaxed text-dim">
              {notesText}
            </p>
          )}
        </div>
      ),
    },
    { separator: true },
  ];
}

export function activate(occ: Occurrence, e: { clientX: number; clientY: number; preventDefault: () => void }) {
  const cal = useCalendar.getState();

  if (isIntegratedBlock(occ)) {
    cal.openIntegratedBlock(occ);
    return;
  }

  if (occ.kind === "event" || occ.kind === "routine" || occ.kind === "task") {
    void cal.openEdit(occ);
    return;
  }

  const items: MenuItem[] = [...buildOccurrenceDetailItems(occ)];
  if (occ.checkable) {
    items.push(
      occ.done
        ? { label: "Desmarcar", icon: <Undo2 />, onSelect: () => void cal.setDone(occ, false) }
        : { label: "Marcar como hecho", icon: <Check />, onSelect: () => void cal.setDone(occ, true) }
    );
  }

  const habitId = getHabitIdFromOcc(occ);
  if (habitId) {
    items.push({
      label: "Quitar del calendario",
      description: "Desactiva la casilla de mostrar en calendario",
      icon: <EyeOff />,
      onSelect: () => void removeOccurrenceOrHideHabit(occ),
    });
  }

  const exerciseId = getExerciseIdFromOcc(occ);
  if (exerciseId) {
    items.push({
      label: "Quitar del calendario",
      description: "Oculta el ejercicio del calendario",
      icon: <EyeOff />,
      onSelect: () => void removeOccurrenceOrHideHabit(occ),
    });
  }

  const target = MODULE_OF[occ.source] ?? MODULE_OF[occ.kind];
  if (target) {
    items.push({
      label: occ.id.startsWith("habit:") ? "Editar hábito…" : `Abrir en ${target[1]}`,
      icon: occ.id.startsWith("habit:") ? <Pencil /> : <ExternalLink />,
      onSelect: () => useApp.getState().setModule(target[0]),
    });
  }
  if (items.length) openMenu(e, items);
}

export function openOccurrenceContextMenu(
  occ: Occurrence,
  e: { clientX: number; clientY: number; preventDefault: () => void }
) {
  const cal = useCalendar.getState();
  const app = useApp.getState();
  const items: MenuItem[] = [...buildOccurrenceDetailItems(occ)];

  // Marcar / desmarcar si es checkable
  if (occ.checkable) {
    items.push(
      occ.done
        ? { label: "Desmarcar", icon: <Undo2 />, onSelect: () => void cal.setDone(occ, false) }
        : { label: "Marcar como hecho", icon: <Check />, onSelect: () => void cal.setDone(occ, true) }
    );
  }

  // 1. Bloque integrado
  if (isIntegratedBlock(occ)) {
    items.push({
      label: "Ver asignaturas y temas…",
      icon: <Layers />,
      onSelect: () => cal.openIntegratedBlock(occ),
    });
    items.push({
      label: "Ir a Mentor",
      icon: <ExternalLink />,
      onSelect: () => app.setModule("mentor"),
    });
    openMenu(e, items);
    return;
  }

  // 2. Hábito
  const habitId = getHabitIdFromOcc(occ);
  if (habitId) {
    items.push({
      label: "Quitar del calendario",
      description: "Desactiva 'Mostrar en calendario' sin borrar el hábito",
      icon: <EyeOff />,
      onSelect: () => void removeOccurrenceOrHideHabit(occ),
    });
    items.push({
      label: "Ir a Hábitos",
      icon: <ExternalLink />,
      onSelect: () => app.setModule("habits"),
    });
    openMenu(e, items);
    return;
  }

  // 3. Ejercicio
  const exerciseId = getExerciseIdFromOcc(occ);
  if (exerciseId || occ.source === "exercise" || occ.kind === "exercise") {
    items.push({
      label: "Quitar del calendario",
      description: "Oculta este ejercicio del calendario",
      icon: <EyeOff />,
      onSelect: () => void removeOccurrenceOrHideHabit(occ),
    });
    items.push({
      label: "Ir a Ejercicio",
      icon: <ExternalLink />,
      onSelect: () => app.setModule("ejercicio"),
    });
    openMenu(e, items);
    return;
  }

  // 4. Evento
  if (occ.kind === "event") {
    items.push({
      label: "Editar evento…",
      icon: <Pencil />,
      onSelect: () => void cal.openEdit(occ),
    });
    items.push({
      label: "Borrar evento",
      icon: <Trash2 />,
      onSelect: () => void removeOccurrenceOrHideHabit(occ),
    });
    openMenu(e, items);
    return;
  }

  // 5. Rutina
  if (occ.kind === "routine") {
    items.push({
      label: "Editar rutina…",
      icon: <Pencil />,
      onSelect: () => void cal.openEdit(occ),
    });
    items.push({
      label: "Eliminar esta repetición",
      icon: <Trash2 />,
      onSelect: async () => {
        try {
          await api.calDelete({ kind: "routine", id: occ.id, date: occ.date }, "one");
          await cal.load();
          app.toast("info", "Repetición eliminada");
        } catch (err) {
          app.toast("error", (err as Error).message);
        }
      },
    });
    items.push({
      label: "Eliminar toda la rutina",
      icon: <Trash2 />,
      onSelect: () => void removeOccurrenceOrHideHabit(occ),
    });
    openMenu(e, items);
    return;
  }

  // 6. Tarea
  if (occ.kind === "task") {
    items.push({
      label: "Editar tarea…",
      icon: <Pencil />,
      onSelect: () => void cal.openEdit(occ),
    });
    items.push({
      label: "Borrar tarea",
      icon: <Trash2 />,
      onSelect: () => void removeOccurrenceOrHideHabit(occ),
    });
    openMenu(e, items);
    return;
  }

  // 7. Meta / Goal item
  if (occ.source === "metas" || occ.kind === "goal_item") {
    items.push({
      label: "Quitar del calendario",
      icon: <EyeOff />,
      onSelect: () => void removeOccurrenceOrHideHabit(occ),
    });
    items.push({
      label: "Ir a Metas",
      icon: <ExternalLink />,
      onSelect: () => app.setModule("metas"),
    });
    openMenu(e, items);
    return;
  }

  // Fallback
  const target = MODULE_OF[occ.source] ?? MODULE_OF[occ.kind];
  if (target) {
    items.push({
      label: `Abrir en ${target[1]}`,
      icon: <ExternalLink />,
      onSelect: () => app.setModule(target[0]),
    });
  }
  if (items.length) openMenu(e, items);
}

export function openSlotContextMenu(
  day: string,
  minute: number | null,
  e: { clientX: number; clientY: number; preventDefault: () => void },
  defaultDuration = 60
) {
  const cal = useCalendar.getState();
  const startMin = minute !== null ? Math.max(0, Math.min(24 * 60 - 15, minute)) : null;
  const endMin = startMin !== null ? Math.min(24 * 60, startMin + defaultDuration) : null;

  const items: MenuItem[] = [
    {
      label: "Añadir evento",
      icon: <Plus />,
      onSelect: () => cal.openCreate(day, startMin, endMin, "event"),
    },
    ...(isModuleAvailable("tareas", useApp.getState().info) ? [{
      label: "Añadir tarea",
      icon: <CheckSquare />,
      onSelect: () =>
        cal.openCreate(day, startMin, startMin !== null ? Math.min(24 * 60, startMin + 30) : null, "task"),
    }] : []),
    {
      label: "Configurar rutinas…",
      icon: <Repeat />,
      onSelect: () => cal.setRoutinesOpen(true),
    },
  ];

  openMenu(e, items);
}

export function canDrag(occ: Occurrence): boolean {
  return Boolean(occ.start) && (occ.kind === "event" || occ.kind === "routine" || (occ.kind === "task" && occ.editable));
}
