import {
  block, dayOrToday, lines, numberOf, objectOf, pick, requiredText, textOf, timeOf, unknownAction, type AssistantSkill,
} from "../../core/assistantSkill.js";
import { CHANGED_LATER } from "../../core/changeSet.js";
import { ApiError } from "../../core/errors.js";
import { todayIso } from "../../core/dates.js";
import { LAYOUT } from "../../core/vaultFormat.js";
import type { AppState } from "../appState.js";
import { habitsApi } from "../modules/habits.js";

const WEEK = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

/** The day of every habit is one file, so a mark is undone by itself and not with its file. */
interface Mark { day: string; id: string; done: boolean }

export function habitsSkill(app: AppState): AssistantSkill {
  const api = habitsApi(app);
  const all = () => api.habits_list() as unknown as Array<{ id: string; name: string; schedule: string }>;
  const isDone = (day: string, id: string): boolean => Boolean(api.habits_day(day).completed[id]);

  return {
    id: "habits",
    name: "Hábitos",
    fence: "habitos-action",
    writes: [LAYOUT.habits_dir],
    context() {
      const today = api.habits_day(todayIso());
      const list = all();
      if (!list.length) return "No hay hábitos.";
      return `Hábitos (los de hoy dicen si ya están hechos):\n${list.slice(0, 60).map((h) =>
        `- [${h.id}] ${h.name} · ${h.schedule}${today.active.includes(h.id) ? (today.completed[h.id] ? " · hoy hecho" : " · hoy pendiente") : ""}`).join("\n")}`;
    },
    guide: [
      "Marcar un hábito como hecho un día (con \"done\": false se desmarca):",
      block("habitos-action", { action: "mark_habit", habit: "id o nombre exacto", date: "2026-01-30", done: true }),
      "Crear un hábito (\"days\": 0 es lunes y 6 es domingo; sin eso es todos los días):",
      block("habitos-action", { action: "create_habit", name: "Leer 20 minutos", icon: "📖", days: [0, 2, 4], time: "21:00", duration_min: 20 }),
    ].join("\n"),
    prepare(p) {
      switch (p.action) {
        case "mark_habit": {
          const habit = pick(all(), p.habit, "hábito");
          const day = dayOrToday(p.date);
          if (day > todayIso()) throw new ApiError("Todavía no se puede marcar un día que no llegó.");
          const done = p.done !== false;
          if (isDone(day, habit.id) === done) throw new ApiError(`«${habit.name}» ya está ${done ? "hecho" : "sin hacer"} el ${day}.`);
          return {
            title: done ? "Hábito hecho" : "Desmarcar hábito",
            lines: lines(["Hábito", habit.name], ["Día", day]),
            run: (): Mark => {
              api.habits_set_done(day, habit.id, done);
              return { day, id: habit.id, done };
            },
          };
        }
        case "create_habit": {
          const h = objectOf(p.habit, p);
          const name = requiredText(h.name, "El hábito necesita un nombre.", 120);
          if (all().some((x) => x.name.toLowerCase() === name.toLowerCase())) throw new ApiError(`Ya tienes el hábito «${name}».`);
          const days = (Array.isArray(h.days) ? h.days : []).map((d) => numberOf(d, "El día de la semana", { max: 6 })!).sort((a, b) => a - b);
          const time = timeOf(h.time);
          const long = numberOf(h.duration_min, "La duración", { min: 1, max: 1440 });
          return {
            title: "Nuevo hábito",
            lines: lines(["Hábito", name], ["Días", days.length ? days.map((d) => WEEK[d]).join(", ") : "Todos los días"], ["Hora", time], long !== null && ["Duración", `${long} min`]),
            run: () => void api.habits_add({
              name, icon: textOf(h.icon, 8), days, ...(time ? { time, in_calendar: true } : {}), ...(long !== null ? { duration_min: long } : {}),
            }),
          };
        }
        default: return unknownAction(p.action);
      }
    },
    undo({ day, id, done }: Mark) {
      if (!all().some((h) => h.id === id) || isDone(day, id) !== done) throw new ApiError(CHANGED_LATER);
      api.habits_set_done(day, id, !done);
    },
  };
}
