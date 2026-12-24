import { block, dayOrToday, lines, pick, requiredNumber, textOf, unknownAction, type AssistantSkill } from "../../core/assistantSkill.js";
import { ApiError } from "../../core/errors.js";
import { todayIso } from "../../core/dates.js";
import { planName, planStatus, PlanStore } from "../../core/mentor/plan.js";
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
  const plans = () => new PlanStore(app.root).list()
    .filter((p) => planStatus(p, todayIso()) === "activo")
    .map((p) => ({ id: p.id, name: planName(p), areas: p.subplans.map((s) => ({ id: areaKeyOf(s), name: s.area, topics: s.topics })) }));

  return {
    id: "mentor",
    name: "Mentor",
    fence: "mentor-action",
    writes: [".notevault/mentor/timelog"],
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
    guide: [
      `Registrar tiempo de estudio ya hecho en un área de un plan ("work" es opcional: ${Object.entries(WORK_LABEL).map(([k, v]) => `"${k}" (${v.toLowerCase()})`).join(", ")}):`,
      block("mentor-action", { action: "log_study", plan: "id o nombre exacto", area: "nombre exacto del área", minutes: 45, date: "2026-01-30", work: "practice", note: "Opcional" }),
      "Los planes y sus temas se cambian con el asistente de Mentor.",
    ].join("\n"),
    prepare(p) {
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
          if (AppConfig.get_mentor_testing_mode()) throw new ApiError(MENTOR_TESTING_BLOCK_MESSAGE);
          log.mentor_timelog_add({ id: plan.id, areaKey: area.id, date, minutes, kind: "manual", note: textOf(p.note), ...(work ? { work } : {}) });
        },
      };
    },
  };
}
