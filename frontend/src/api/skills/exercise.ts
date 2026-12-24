import {
  answer, block, counted, dayOrToday, daysOf, inPeriod, lastDays, lines, listed, numberOf, objectOf, periodOf, pick, requiredNumber, requiredText,
  says, textOf, unknownAction, type AssistantSkill, type Proposal,
} from "../../core/assistantSkill.js";
import { ApiError } from "../../core/errors.js";
import { todayIso } from "../../core/dates.js";
import { LAYOUT, WEEKDAY_KEYS } from "../../core/vaultFormat.js";
import { entrySets } from "../../lib/exerciseSets.js";
import { MEASUREMENT_FIELDS, MEASUREMENT_LABELS } from "../../lib/exerciseTypes.js";
import type { AppState } from "../appState.js";
import { exerciseApi } from "../modules/exercise.js";

const LABELS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const MUSCLES = "pectoral, deltoid-front, deltoid-rear, biceps, triceps, lats, trapezius, lower-back, abs, obliques, quads, hamstrings, glutes, calves, forearm";
const LIB_SHOWN = 30;

const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const dayIndex = (value: unknown): number => {
  const i = (WEEKDAY_KEYS as readonly string[]).indexOf(plain(textOf(value)));
  if (i < 0) throw new ApiError(textOf(value) ? `No se entiende el día «${textOf(value, 40)}».` : "Falta decir qué día de la semana.");
  return i;
};
const musclesOf = (value: unknown) => {
  const m = objectOf(value);
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => textOf(x, 40)).filter(Boolean) : []);
  return { primary: list(m.primary), secondary: list(m.secondary) };
};

export function exerciseSkill(app: AppState): AssistantSkill {
  const api = exerciseApi(app);
  const mgr = () => app.mgrs().exercise;
  type Exercise = { id: string; name: string; day: string; series_reps: string; rest: string };
  const all = () => api.ex_list() as unknown as Exercise[];
  const library = () => api.ex_library_list().map((e) => ({ ...e, id: e.slug }));
  const onDay = (i: number): Exercise[] => all().filter((e) => e.day === WEEKDAY_KEYS[i]);

  const exerciseOf = (raw: unknown) => {
    const e: Proposal = typeof raw === "string" ? { name: raw } : objectOf(raw);
    const muscles = musclesOf(e.muscles);
    return {
      name: requiredText(e.name, "El ejercicio necesita un nombre.", 120), series_reps: textOf(e.series_reps, 80), rest: textOf(e.rest, 40), how_to: textOf(e.how_to, 2000),
      ...(muscles.primary.length || muscles.secondary.length ? { muscles } : {}),
    };
  };

  return {
    id: "ejercicio",
    name: "Ejercicio",
    fence: "coach-action",
    writes: [LAYOUT.exercise_dir],
    context() {
      const profile = mgr().getProfile();
      const last = [...profile.weight_history].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
      const week = LABELS.flatMap((label, i) => {
        const list = onDay(i);
        return list.length ? [`- ${label}: ${list.map((e) => `[${e.id}] ${e.name}${e.series_reps ? ` ${e.series_reps}` : ""}`).join("; ")}`] : [];
      });
      const own = library();
      return [
        `Lesiones o condiciones (no propongas nada que las agrave): ${profile.health_limitations?.trim() || "ninguna registrada"}.`,
        `Peso: ${last ? `${last.weight} kg (${last.date})` : "sin registros"}.`,
        week.length ? `Rutina de la semana:\n${week.join("\n")}` : "Todavía no hay rutina.",
        own.length ? `Biblioteca propia: ${own.slice(0, LIB_SHOWN).map((e) => e.name).join(", ")}.` : "",
      ].filter(Boolean).join("\n");
    },
    asks: [
      "Lo que entrenó en cualquier fecha, con pesos y repeticiones, su peso y sus medidas (sin fechas, los últimos 30 días). \"exercise\" es solo un ejercicio:",
      block("coach-consulta", { from: "2026-01-01", to: "2026-03-31", exercise: "Sentadilla" }),
    ].join("\n"),
    ask(q) {
      const period = periodOf(q) ?? lastDays(30);
      const m = mgr();
      const names = new Map(m.exercises().map((e) => [String(e.id), String(e.name)]));
      const wanted = q.exercise ?? q.text;
      const years = new Set<string>();
      const days = daysOf(period, 800).flatMap((day) => {
        const done = Object.entries(m.getLog(day).entries).filter(([id, e]) => e.done && says(wanted, names.get(id) ?? "")).map(([id, e]) => {
          const sets = entrySets(e).map((s) => `${s.weight ? `${s.weight} kg × ` : ""}${s.reps || "?"}`).join(", ");
          return `${names.get(id) ?? "Ejercicio borrado"}${sets ? ` (${sets})` : ""}${e.notes ? ` [${textOf(e.notes, 120)}]` : ""}`;
        });
        if (!done.length) return [];
        years.add(day.slice(0, 4));
        return [{ day, done }];
      });
      const sessions = new Map([...years].flatMap((y) => Object.entries(m.sessionsOfYear(Number(y)))));
      const minutes = (day: string): string => {
        const s = sessions.get(day);
        const long = s?.end ? Math.round((new Date(s.end).getTime() - new Date(s.start).getTime()) / 60_000) : 0;
        return long > 0 ? ` · ${long} min` : "";
      };
      const profile = m.getProfile();
      const body = textOf(wanted) ? [] : profile.weight_history.filter((w) => inPeriod(w.date, period)).map((w) => `${w.date}: ${w.weight} kg`);
      const sizes = textOf(wanted) ? [] : (profile.measurements ?? []).filter((x) => inPeriod(x.date, period)).map((x) =>
        `${x.date}: ${MEASUREMENT_FIELDS.filter((f) => x[f]).map((f) => `${MEASUREMENT_LABELS[f]} ${x[f]}${f === "body_fat" ? " %" : " cm"}`).join(", ")}`);
      return answer(
        `Entre ${period.from} y ${period.to}: ${counted(days.length, "día entrenado", "días entrenados")}.`,
        listed("Entrenamientos", days.reverse().map(({ day, done }) => `${day}: ${done.join("; ")}${minutes(day)}`), 100),
        listed("Peso corporal", body, 100),
        listed("Medidas", sizes, 60),
      );
    },
    guide: [
      `Añadir ejercicios a un día de la rutina ("day": ${WEEKDAY_KEYS.map((d) => `"${d}"`).join(", ")}). Los músculos son: ${MUSCLES}:`,
      block("coach-action", { action: "add_exercise", day: "lunes", exercises: [{ name: "Sentadilla", series_reps: "4x8-10", rest: "120s", muscles: { primary: ["quads"], secondary: ["glutes"] }, how_to: "Pautas breves" }] }),
      "Marcar un ejercicio como hecho un día (\"weight\" en kg y \"reps\" si las dice):",
      block("coach-action", { action: "log_exercise", exercise_name: "nombre exacto", date: "2026-01-30", weight: 60, reps: 10 }),
      "Quitar un ejercicio de un día de la rutina:",
      block("coach-action", { action: "remove_exercise", day: "lunes", exercise_name: "nombre exacto" }),
      "Registrar su peso corporal en kg:",
      block("coach-action", { action: "record_weight", weight: 76.5, date: "2026-01-30" }),
      "Guardar un ejercicio en su biblioteca, o quitarlo de ella:",
      block("coach-action", { action: "add_to_library", exercise: { name: "Curl en banco", equipment: "dumbbell", muscles: { primary: ["biceps"], secondary: [] }, how_to: "Pautas breves" } }),
      block("coach-action", { action: "remove_from_library", exercise_name: "nombre exacto" }),
      "Borrar un peso corporal mal anotado, o una rutina guardada, solo si lo pide:",
      block("coach-action", { action: "remove_weight", date: "2026-01-30" }),
      block("coach-action", { action: "delete_routine", routine: "nombre exacto" }),
    ].join("\n"),
    prepare(p) {
      switch (p.action) {
        case "add_exercise": {
          const i = dayIndex(p.day);
          const list = (Array.isArray(p.exercises) ? p.exercises : [p.exercise ?? p]).map(exerciseOf).slice(0, 30);
          return {
            title: `Añadir a la rutina del ${LABELS[i]!.toLowerCase()}`,
            lines: lines(...list.map((e): [string, string] => [e.name, [e.series_reps, e.rest && `descanso ${e.rest}`, e.how_to].filter(Boolean).join(" · ") || "Sin series"])),
            run: () => {
              for (const e of list) api.ex_save("", { day: WEEKDAY_KEYS[i], ...e });
            },
          };
        }
        case "log_exercise": {
          const date = dayOrToday(p.date);
          if (date > todayIso()) throw new ApiError("Ese día todavía no llegó.");
          const today = onDay((new Date(`${date}T12:00:00`).getDay() + 6) % 7);
          const wanted = p.exercise_id ?? p.exercise_name ?? p.exercise;
          const listed = today.some((e) => e.id === textOf(wanted) || plain(e.name) === plain(textOf(wanted)));
          const ex = pick(listed ? today : all(), wanted, "ejercicio");
          const weight = numberOf(p.weight, "El peso", { max: 2000 }) ?? 0;
          const reps = numberOf(p.reps, "Las repeticiones", { max: 10_000 }) ?? 0;
          return {
            title: "Ejercicio hecho",
            lines: lines(["Ejercicio", ex.name], ["Marca", [weight && `${weight} kg`, reps && `${reps} reps`].filter(Boolean).join(" x ")], ["Día", date]),
            run: () => void api.ex_mark(date, ex.id, true, weight, reps),
          };
        }
        case "remove_exercise": {
          const i = dayIndex(p.day);
          const ex = pick(onDay(i), p.exercise_id ?? p.exercise_name ?? p.name, `ejercicio del ${LABELS[i]!.toLowerCase()}`);
          return { title: "Quitar de la rutina", danger: true, lines: lines(["Ejercicio", ex.name], ["Día", LABELS[i]]), run: () => void api.ex_remove(ex.id) };
        }
        case "record_weight": {
          const weight = Math.round(requiredNumber(p.weight, "El peso", { min: 1, max: 500 }) * 10) / 10;
          const date = dayOrToday(p.date);
          return { title: "Peso corporal", lines: lines(["Peso", `${weight} kg`], ["Día", date]), run: () => void api.ex_weight_add(date, weight) };
        }
        case "add_to_library": {
          const raw = objectOf(p.exercise, p);
          const e = exerciseOf(raw);
          const equipment = textOf(raw.equipment, 60);
          return {
            title: "Guardar en la biblioteca",
            lines: lines(["Ejercicio", e.name], ["Equipo", equipment], ["Músculos", e.muscles?.primary.join(", ")], ["Cómo se hace", e.how_to]),
            run: () => void api.ex_library_save({ name: e.name, equipment, muscles: e.muscles, how_to: e.how_to }),
          };
        }
        case "remove_from_library": {
          const e = pick(library(), p.slug ?? p.exercise_name ?? p.name, "ejercicio de tu biblioteca");
          return { title: "Quitar de la biblioteca", danger: true, lines: lines(["Ejercicio", e.name]), run: () => void api.ex_library_remove(e.id) };
        }
        case "remove_weight": {
          const date = dayOrToday(p.date);
          const found = mgr().getProfile().weight_history.find((w) => w.date === date);
          if (!found) throw new ApiError(`No hay un peso anotado el ${date}.`);
          return { title: "Borrar peso corporal", danger: true, lines: lines(["Peso", `${found.weight} kg`], ["Día", date]), run: () => void api.ex_weight_remove(date) };
        }
        case "delete_routine": {
          const x = pick(mgr().routines(), p.routine ?? p.name, "rutina guardada");
          return { title: "Borrar rutina", danger: true, lines: lines(["Rutina", x.name], ["Ejercicios", String(x.exercise_ids.length)]), run: () => void api.ex_routine_remove(x.id) };
        }
        default: return unknownAction(p.action);
      }
    },
  };
}
