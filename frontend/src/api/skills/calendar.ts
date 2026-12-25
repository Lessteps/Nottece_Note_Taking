import {
  block, counted, dayOf, dayOrToday, daysOf, lastDays, lines, listed, numberOf, objectOf, periodOf, pick, REPEAT_GUIDE, repeatLabel, repeatOf,
  requiredText, says, textOf, timeOf, unknownAction, type AssistantSkill,
} from "../../core/assistantSkill.js";
import { ApiError } from "../../core/errors.js";
import { todayIso } from "../../core/dates.js";
import { LAYOUT } from "../../core/vaultFormat.js";
import type { AppState } from "../appState.js";
import { calendarApi } from "../modules/calendar.js";

const AHEAD_DAYS = 14;
/** The calendar reads at most two months at a time. */
const CHUNK_DAYS = 60;
const SHOWN = 40;

interface Occurrence { id: string; name: string; title: string; kind: string; date: string; start: string | null; duration_min: number | null }

const plus = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return todayIso(d);
};
const minutes = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export function calendarSkill(app: AppState): AssistantSkill {
  const api = calendarApi(app);
  /** Only what is edited in the calendar itself: tasks, habits and the rest belong to their module. */
  const own = (from: string, to: string): Occurrence[] =>
    (Object.values(api.cal_range(from, to)).flat() as Occurrence[])
      .filter((o) => o.kind === "event" || o.kind === "routine").map((o) => ({ ...o, name: o.title }));
  const row = (o: Occurrence): string =>
    `- [${o.id}] ${o.date}${o.start ? ` ${o.start}` : ""} ${o.title}${o.duration_min ? ` (${o.duration_min} min)` : ""}${o.kind === "routine" ? " · se repite" : ""}`;

  /** The event meant, on its day when it is given. A repeating one is the next time it happens. */
  const find = (p: Record<string, unknown>): Occurrence => {
    const day = dayOf(p.date);
    const seen = new Set<string>();
    const list = own(day || todayIso(), day || plus(60)).filter((o) => !seen.has(o.id) && seen.add(o.id));
    return pick(list, p.event ?? p.title, `evento${day ? ` del ${day}` : ""}`);
  };

  return {
    id: "calendario",
    name: "Calendario",
    fence: "calendario-action",
    writes: [LAYOUT.agenda_dir],
    context() {
      const list = own(todayIso(), plus(AHEAD_DAYS));
      if (!list.length) return `Nada agendado en los próximos ${AHEAD_DAYS} días.`;
      return `Próximos ${AHEAD_DAYS} días:\n${list.slice(0, SHOWN).map(row).join("\n")}`;
    },
    asks: [
      "Los eventos de cualquier fecha, pasada o futura. \"text\" busca en ellos:",
      block("calendario-consulta", { from: "2026-01-01", to: "2026-03-31", text: "dentista" }),
    ].join("\n"),
    ask(q) {
      const period = periodOf(q) ?? { from: lastDays(30).from, to: plus(30) };
      const days = daysOf(period, 800);
      const found: Occurrence[] = [];
      for (let i = 0; i < days.length; i += CHUNK_DAYS) found.push(...own(days[i]!, days[Math.min(i + CHUNK_DAYS, days.length) - 1]!));
      const list = found.filter((o) => says(q.text, o.title)).map((o) => row(o).slice(2));
      return list.length ? listed(counted(list.length, "evento", "eventos"), list, 150) : "No hay eventos así en esas fechas.";
    },
    guide: [
      "Agendar algo que ocurre en un momento (una cita, una clase, un entrenamiento). Sin \"start\" es de todo el día. \"reminder_min\" son los minutos de aviso antes:",
      block("calendario-action", { action: "create_event", title: "Dentista", date: "2026-01-30", start: "10:00", duration_min: 60, location: "Opcional", notes: "Opcional", reminder_min: 30 }),
      `${REPEAT_GUIDE} Con "until" termina ese día.`,
      "Cambiar cuándo es:",
      block("calendario-action", { action: "move_event", event: "id o título exacto", date: "día en que está", new_date: "2026-01-31", new_start: "11:00" }),
      "Borrarlo, solo si lo pide. Si se repite, \"all\": true borra todas las veces y sin eso solo la de ese día:",
      block("calendario-action", { action: "delete_event", event: "id o título exacto", date: "día en que está" }),
    ].join("\n"),
    prepare(p) {
      switch (p.action) {
        case "create_event": {
          const e = objectOf(p.event, p);
          const title = requiredText(e.title ?? e.name, "El evento necesita un título.");
          const date = dayOrToday(e.date);
          const start = timeOf(e.start);
          const end = timeOf(e.end);
          const long = numberOf(e.duration_min ?? e.duration, "La duración", { min: 5, max: 1440 })
            ?? (start && end && minutes(end) > minutes(start) ? minutes(end) - minutes(start) : 60);
          const reminder = start ? numberOf(e.reminder_min, "El aviso", { max: 10_080 }) : null;
          const repeat = repeatOf(e.repeat);
          const until = repeat ? dayOf(e.until) : "";
          return {
            title: repeat ? "Nuevo evento que se repite" : "Nuevo evento",
            lines: lines(
              ["Evento", title], [repeat ? "Desde" : "Día", date], ["Hora", start ? `${start} (${long} min)` : "Todo el día"], ["Se repite", repeatLabel(repeat)], ["Hasta", until],
              ["Lugar", e.location], ["Notas", e.notes], reminder !== null && ["Aviso", `${reminder} min antes`],
            ),
            run: () => void api.cal_save({
              mode: "create", kind: "event", title, date, start: start || null, duration: start ? long : null, repeat, until: until || null,
              location: textOf(e.location, 300), description: String(e.notes ?? "").slice(0, 20_000), reminder_min: reminder,
            }),
          };
        }
        case "move_event": {
          const o = find(p);
          const date = dayOf(p.new_date) || o.date;
          const start = timeOf(p.new_start) || o.start || "";
          const long = numberOf(p.duration_min, "La duración", { min: 5, max: 1440 }) ?? o.duration_min ?? 60;
          if (!start) throw new ApiError("Falta la nueva hora.");
          if (o.kind === "routine" && date !== o.date) throw new ApiError("Un evento que se repite solo puede cambiar de hora ese día. Cambia sus días en el Calendario.");
          return {
            title: "Mover evento",
            lines: lines(["Evento", o.title], ["Estaba", [o.date, o.start].filter(Boolean).join(" ")], ["Pasa a", `${date} ${start} (${long} min)`]),
            run: () => void api.cal_move({ kind: o.kind, id: o.id, date: o.date }, date, start, long),
          };
        }
        case "delete_event": {
          const o = find(p);
          const all = o.kind === "event" || p.all === true;
          return {
            title: o.kind === "routine" ? (all ? "Borrar evento que se repite" : "Saltar el evento ese día") : "Borrar evento",
            danger: true,
            lines: lines(["Evento", o.title], ["Día", all && o.kind === "routine" ? "Todas las veces" : [o.date, o.start].filter(Boolean).join(" ")]),
            run: () => void api.cal_delete({ kind: o.kind, id: o.id, date: o.date }, all ? "all" : "one"),
          };
        }
        default: return unknownAction(p.action);
      }
    },
  };
}
