import {
  answer, block, bringBack, dayOrToday, inPeriod, lines, listed, periodOf, pick, requiredNumber, textOf, unknownAction, type AssistantSkill,
} from "../../core/assistantSkill.js";
import { ApiError } from "../../core/errors.js";
import { todayIso } from "../../core/dates.js";
import { planName, planStatus, PlanStore } from "../../core/mentor/plan.js";
import type { Trashed } from "../../core/store.js";
import { LAYOUT } from "../../core/vaultFormat.js";
import { areaKeyOf } from "../../lib/planCoverage.js";
import { isWorkKind, WORK_LABEL } from "../../lib/timeLog.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";
import { MENTOR_TESTING_BLOCK_MESSAGE } from "../mentorTestingGuard.js";
import { mentorTimeLogApi } from "../modules/mentorTimeLog.js";

const WEEK_DAYS = 7;
const NEXT_TOPICS = 4;

export function mentorSkill(app: AppState): AssistantSkill {
  const log = mentorTimeLogApi(app);
  const every = () => new PlanStore(app.root).list().map((p) => ({
    id: p.id, name: planName(p), start: p.start, end: p.end, status: planStatus(p, todayIso()),
    areas: p.subplans.map((s) => ({ id: areaKeyOf(s), name: s.area, topics: s.topics })),
  }));
  const needSaving = (): void => {
    if (AppConfig.get_mentor_testing_mode()) throw new ApiError(MENTOR_TESTING_BLOCK_MESSAGE);
  };
  type StudyPlan = ReturnType<typeof every>[number];
  const plans = () => every().filter((p) => p.status === "activo");

  return {
    id: "mentor",
    name: "Mentor",
    fence: "mentor-action",
    writes: [".notevault/mentor/timelog", LAYOUT.mentor_plans_dir],
    context() {
      const active = plans();
      if (!active.length) return "No hay ningún plan de estudio activo.";
      const from = new Date();
      from.setDate(from.getDate() - (WEEK_DAYS - 1));
      return active.map((p) => {
        const { byArea } = log.mentor_timelog_summary({ id: p.id, from: todayIso(from), to: todayIso() });
        return [`- [${p.id}] ${p.name}`, ...p.areas.map((a) => {
          const left = a.topics.filter((t) => !t.completedAt);
          return `  - ${a.name}: ${a.topics.length - left.length} de ${a.topics.length} temas · ${byArea[a.id] ?? 0} min en ${WEEK_DAYS} días${left.length ? ` · siguen: ${left.slice(0, NEXT_TOPICS).map((t) => t.title).join(", ")}` : ""}`;
        })].join("\n");
      }).join("\n");
    },
    asks: [
      "Todos sus planes de estudio, también los terminados:",
      block("mentor-consulta", { ask: "plans" }),
      "Un plan entero: cada tema, cuándo lo completó y el tiempo estudiado en cualquier fecha (sin \"plan\", el tiempo de todos):",
      block("mentor-consulta", { plan: "id o nombre exacto", from: "2026-01-01", to: "2026-03-31" }),
    ].join("\n"),
    ask(q) {
      const period = periodOf(q);
      const all = every();
      if (!all.length) return "No hay planes de estudio.";
      const one = textOf(q.plan) ? pick(all, q.plan, "plan de estudio") : null;
      const head = (p: StudyPlan): string => {
        const topics = p.areas.flatMap((a) => a.topics);
        return `[${p.id}] ${p.name} · ${p.status} · del ${p.start} al ${p.end} · ${topics.filter((t) => t.completedAt).length} de ${topics.length} temas`;
      };
      if (!one && !period) return listed("Planes de estudio", all.map(head));
      const studied = (one ? [one] : all).flatMap((p) => {
        const names = new Map(p.areas.map((a) => [a.id, a.name]));
        return log.mentor_timelog_get({ id: p.id }).entries.filter((e) => inPeriod(e.date, period)).map((e) => ({ ...e, area: names.get(e.areaKey) ?? e.areaKey }));
      }).sort((a, b) => b.date.localeCompare(a.date));
      const byArea = new Map<string, number>();
      for (const e of studied) byArea.set(e.area, (byArea.get(e.area) ?? 0) + e.minutes);
      return answer(
        one && head(one),
        ...(one?.areas ?? []).map((a) => listed(a.name, a.topics.map((t) => `${t.title} · ${t.completedAt ? `completado el ${t.completedAt.slice(0, 10)}` : t.route === "skipped" ? "fuera de la ruta" : `pendiente, semana ${t.targetWeek}`}`), 80)),
        `Tiempo estudiado${period ? ` entre ${period.from} y ${period.to}` : ""}: ${studied.reduce((n, e) => n + e.minutes, 0)} min${byArea.size ? ` (${[...byArea].map(([a, n]) => `${a} ${n} min`).join(", ")})` : ""}.`,
        listed("Bloques", studied.map((e) => `${e.date}: ${e.area}, ${e.minutes} min${e.work ? ` de ${WORK_LABEL[e.work].toLowerCase()}` : ""}${e.note ? ` · ${textOf(e.note, 160)}` : ""}`), 80),
      );
    },
    guide: [
      `Registrar tiempo de estudio ya hecho en un área de un plan ("work" es opcional: ${Object.entries(WORK_LABEL).map(([k, v]) => `"${k}" (${v.toLowerCase()})`).join(", ")}):`,
      block("mentor-action", { action: "log_study", plan: "id o nombre exacto", area: "nombre exacto del área", minutes: 45, date: "2026-01-30", work: "practice", note: "Opcional" }),
      "Dar un plan por terminado (con \"done\": false vuelve a estar activo), o borrarlo si lo pide:",
      block("mentor-action", { action: "finish_plan", plan: "id o nombre exacto", done: true }),
      block("mentor-action", { action: "delete_plan", plan: "id o nombre exacto" }),
      "Crear un plan o cambiar sus temas se hace con el asistente de Mentor.",
    ].join("\n"),
    prepare(p) {
      if (p.action === "finish_plan" || p.action === "delete_plan") {
        const plan = pick(every(), p.plan, "plan de estudio");
        const topics = plan.areas.flatMap((a) => a.topics);
        const about = lines(["Plan", plan.name], ["Fechas", `del ${plan.start} al ${plan.end}`], ["Avance", `${topics.filter((t) => t.completedAt).length} de ${topics.length} temas`]);
        const store = new PlanStore(app.root);
        if (p.action === "delete_plan") {
          return {
            title: "Borrar plan de estudio", danger: true, lines: about,
            run: () => {
              needSaving();
              const gone = store.remove(plan.id);
              if (!gone) throw new ApiError("No se pudo borrar el plan.");
              return gone;
            },
          };
        }
        const done = p.done !== false;
        return {
          title: done ? "Dar el plan por terminado" : "Reactivar el plan", lines: about,
          run: () => {
            needSaving();
            const { archived: _a, ...rest } = store.load(plan.id)!;
            store.save({ ...rest, ...(done ? { archived: true } : {}), updatedAt: new Date().toISOString() });
          },
        };
      }
      if (p.action !== "log_study") return unknownAction(p.action);
      const active = plans();
      const plan = !textOf(p.plan) && active.length === 1 ? active[0]! : pick(active, p.plan, "plan de estudio");
      const area = pick(plan.areas, p.area, `área de «${plan.name}»`);
      const minutes = Math.round(requiredNumber(p.minutes, "Los minutos", { min: 1, max: 720 }));
      const date = dayOrToday(p.date);
      if (date > todayIso()) throw new ApiError("Ese día todavía no llegó.");
      const work = isWorkKind(p.work) ? p.work : undefined;
      return {
        title: `${minutes} min de estudio`,
        lines: lines(["Plan", plan.name], ["Área", area.name], ["Trabajo", work && WORK_LABEL[work]], ["Día", date], ["Nota", p.note]),
        run: () => {
          needSaving();
          log.mentor_timelog_add({ id: plan.id, areaKey: area.id, date, minutes, kind: "manual", note: textOf(p.note), ...(work ? { work } : {}) });
        },
      };
    },
    undo: (gone: Trashed) => bringBack(app.root, gone),
  };
}
