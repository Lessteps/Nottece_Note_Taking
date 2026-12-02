import type { MentorPlan } from "./types";
import { eachDay } from "./planTime";

/** Compara la estimación asignada al alcance con la disponibilidad nominal semanal. */
export function scopePlanDiagnostics(plan: MentorPlan, subplanId: string, groupId?: string): string[] {
  const sub = plan.subplans.find((s) => s.id === subplanId);
  if (!sub) return [];
  const topics = sub.topics.filter((topic) => topic.route !== "skipped" && (!groupId || topic.group === groupId));
  const group = sub.groups?.find((g) => g.id === groupId);
  const findings: string[] = [];
  if (/python/i.test(group?.title ?? "")) {
    const project = topics.findIndex((t) => /project structure|virtual environments|\bimports?\b/i.test(t.title));
    const variables = topics.findIndex((t) => /variables/i.test(t.title));
    const functions = topics.findIndex((t) => /functions/i.test(t.title));
    if (project >= 0 && variables >= 0 && project < variables) findings.push("El plan presenta estructura de proyectos e imports antes de variables. Para empezar desde cero, revisa primero ejecución, datos y funciones; vuelve después a módulos y paquetes.");
    if (project >= 0 && functions >= 0 && project < functions) findings.push("Los imports aparecen antes de las funciones que ayudan a comprender la reutilización de código.");
  }
  const pre = plan.preconditions;
  const available = pre?.minutesPerDay && pre.studyDays?.length
    ? pre.minutesPerDay * new Set(pre.studyDays).size
    : (plan.hoursPerWeek ?? 0) * 60;
  if (!available) return findings;
  const weeks = new Map<number, { minutes: number; count: number }>();
  for (const topic of topics) {
    const week = Number(topic.targetWeek);
    if (!Number.isFinite(week) || week < 1) continue;
    const previous = weeks.get(week) ?? { minutes: 0, count: 0 };
    previous.minutes += Math.max(0, Number(topic.estMinutes) || 0);
    previous.count++;
    weeks.set(week, previous);
  }
  findings.push(...[...weeks].filter(([, item]) => item.minutes > available).sort(([a], [b]) => a - b).map(([week, item]) =>
    `Semana ${week}: ${item.count} temas suman ${Math.round(item.minutes / 6) / 10} h estimadas frente a ${Math.round(available / 6) / 10} h semanales nominales disponibles. Revisa la distribución; esta comparación no incluye otras materias ni descansos.`));
  const totalWeeks = new Map<number, { minutes: number; folders: Set<string> }>();
  for (const area of plan.subplans) for (const topic of area.topics) {
    if (topic.route === "skipped" || !Number.isFinite(topic.targetWeek) || topic.targetWeek < 1) continue;
    const week = totalWeeks.get(topic.targetWeek) ?? { minutes: 0, folders: new Set<string>() };
    if (!week.folders.has(topic.folder)) { week.folders.add(topic.folder); week.minutes += Math.max(0, Number(topic.estMinutes) || 0); }
    totalWeeks.set(topic.targetWeek, week);
  }
  const worst = [...totalWeeks].filter(([, value]) => value.minutes > available).sort((a, b) => b[1].minutes - a[1].minutes)[0];
  if (worst && worst[1].minutes !== weeks.get(worst[0])?.minutes) findings.push(`En todo el plan, la semana ${worst[0]} reúne ${worst[1].folders.size} temas y ${Math.round(worst[1].minutes / 6) / 10} h estimadas frente a ${Math.round(available / 6) / 10} h nominales; hay que revisar también las demás asignaturas.`);
  if (pre?.minutesPerDay && pre.studyDays?.length && plan.start && plan.end && plan.end >= plan.start) {
    const days = new Set(pre.studyDays);
    const blocked = new Set(pre.blockedDates ?? []);
    const capacity = eachDay(plan.start, plan.end).reduce((sum, date) => {
      const day = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
      return sum + (days.has(day) && !blocked.has(date) ? pre.minutesPerDay : 0);
    }, 0);
    const assigned = [...totalWeeks.values()].reduce((sum, week) => sum + week.minutes, 0);
    if (capacity && assigned > capacity) findings.push(`La suma de estimaciones de todas las áreas es ${Math.round(assigned / 6) / 10} h para ${Math.round(capacity / 6) / 10} h nominales de estudio en el periodo; aún no descuenta práctica ni descansos. Revisa posibles solapamientos entre temas generales y subtemas antes de redistribuir.`);
  }
  return findings;
}
