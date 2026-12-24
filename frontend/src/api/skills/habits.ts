import {
  answer, block, dayOrToday, daysOf, lastDays, lines, listed, numberOf, objectOf, periodOf, pick, requiredText, textOf, timeOf, unknownAction,
  type AssistantSkill,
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

  const daysOfWeek = (value: unknown): number[] =>
    (Array.isArray(value) ? value : []).map((d) => numberOf(d, "El día de la semana", { max: 6 })!).sort((a, b) => a - b);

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
    asks: [
      "Cuántas veces cumplió sus hábitos en cualquier fecha, y lo que escribió esos días (sin fechas, los últimos 30 días). \"habit\" es solo uno, con sus días:",
      block("habitos-consulta", { from: "2026-03-01", to: "2026-03-31", habit: "Leer" }),
    ].join("\n"),
    ask(q) {
      const period = periodOf(q) ?? lastDays(30);
      const list = all();
      if (!list.length) return "No hay hábitos.";
      const one = textOf(q.habit) ? pick(list, q.habit, "hábito") : null;
      const days = daysOf(period).filter((d) => d <= todayIso()).map((d) => api.habits_day(d));
      const rows = (one ? [one] : list).map((h) => {
        const due = days.filter((d) => d.active.includes(h.id));
        const done = due.filter((d) => d.completed[h.id]);
        return { h, due, done };
      });
      const notes = days.filter((d) => d.notes || d.journal).map((d) => `${d.date}: ${[d.notes, d.journal].filter(Boolean).map((t) => textOf(t, 300)).join(" · ")}`);
      return answer(
        listed(`Entre ${period.from} y ${period.to}`, rows.map(({ h, due, done }) => `${h.name}: ${done.length} de ${due.length} días${due.length ? ` (${Math.round((done.length / due.length) * 100)} %)` : ""}`)),
        one && rows[0]!.done.length > 0 && `Días hechos: ${rows[0]!.done.map((d) => d.date).join(", ")}.`,
        !one && days.length <= 14 && listed("Por día", days.map((d) => `${d.date}: ${list.filter((h) => d.completed[h.id]).map((h) => h.name).join(", ") || "ninguno"}`)),
        listed("Lo que escribió", notes, 40),
      );
    },
    guide: [
      "Marcar un hábito como hecho un día (con \"done\": false se desmarca):",
      block("habitos-action", { action: "mark_habit", habit: "id o nombre exacto", date: "2026-01-30", done: true }),
      "Crear un hábito (\"days\": 0 es lunes y 6 es domingo; sin eso es todos los días):",
      block("habitos-action", { action: "create_habit", name: "Leer 20 minutos", icon: "📖", days: [0, 2, 4], time: "21:00", duration_min: 20 }),
      "Cambiar un hábito, solo con lo que cambia:",
      block("habitos-action", { action: "update_habit", habit: "id o nombre exacto", changes: { name: "Leer 30 minutos", days: [0, 1, 2, 3, 4], time: "20:00" } }),
      "Borrar un hábito, solo si lo pide:",
      block("habitos-action", { action: "delete_habit", habit: "id o nombre exacto" }),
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
          const days = daysOfWeek(h.days);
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
        case "update_habit": {
          const habit = pick(all(), p.habit, "hábito");
          const c = objectOf(p.changes);
          const name = textOf(c.name, 120);
          if (name && all().some((x) => x.id !== habit.id && x.name.toLowerCase() === name.toLowerCase())) throw new ApiError(`Ya tienes el hábito «${name}».`);
          const days = Array.isArray(c.days) ? daysOfWeek(c.days) : null;
          const time = timeOf(c.time);
          const long = numberOf(c.duration_min, "La duración", { min: 1, max: 1440 });
          const changes = {
            ...(name ? { name } : {}), ...(textOf(c.icon) ? { icon: textOf(c.icon, 8) } : {}), ...(days ? { days } : {}), ...(time ? { time } : {}), ...(long !== null ? { duration_min: long } : {}),
          };
          if (!Object.keys(changes).length) throw new ApiError("La propuesta no dice qué cambiar.");
          return {
            title: "Cambiar hábito",
            lines: lines(["Hábito", habit.name], ["Nuevo nombre", name], days && ["Días", days.length ? days.map((d) => WEEK[d]).join(", ") : "Todos los días"], ["Hora", time], long !== null && ["Duración", `${long} min`]),
            run: () => void api.habits_update(habit.id, changes),
          };
        }
        case "delete_habit": {
          const habit = pick(all(), p.habit, "hábito");
          return { title: "Borrar hábito", danger: true, lines: lines(["Hábito", habit.name], ["Días", habit.schedule]), run: () => void api.habits_remove(habit.id) };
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
