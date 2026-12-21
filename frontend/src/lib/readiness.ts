// How ready you are to train today, and what today's session should look like because of it.
// Pure: the API gathers the inputs from the check-in, Alimentación, the Calendario and the logs.

export interface CheckIn {
  /** Hours slept last night. */
  sleep_h: number;
  /** 1 (exhausted) to 5 (full of energy). */
  energy: number;
  /** 1 (nothing) to 5 (very sore). */
  soreness: number;
}

export interface ReadinessInput {
  checkin: CheckIn | null;
  /** Yesterday's intake against its targets; null when nothing was logged or Alimentación is off. */
  nutrition: { protein: number; protein_target: number; calories: number; calories_target: number } | null;
  /** Today's timed calendar items (not workouts or habits). */
  calendar: { busy_min: number; events: Array<{ title: string; start: string | null }> };
  /** Working volume of the last 7 days and the weekly mean of the 4 weeks before. */
  load: { acute: number; chronic: number } | null;
  /** Names of lifts without a new best in 3 sessions. */
  stalled: string[];
  deloadWeek: boolean;
}

export type SessionPlan = "full" | "reduced" | "express" | "push";

export interface ReadinessFactor {
  key: "sleep" | "energy" | "soreness" | "protein" | "calories" | "load" | "calendar" | "deload" | "stalled";
  /** Short, in second person: "dormiste 5 h". */
  text: string;
  /** Points it moved the score (negative lowers it). */
  impact: number;
}

export interface Readiness {
  score: number;
  level: "baja" | "normal" | "alta";
  plan: SessionPlan;
  factors: ReadinessFactor[];
  /** One sentence: why, and what to do today. */
  advice: string;
}

/** A calendar item that makes the day hard to train in. */
const HEAVY_EVENT = /\b(examen|parcial|final|entrega|exam|deadline|presentaci[oó]n)\b/i;
/** Hours of timed commitments after which only a short session fits. */
const BUSY_MIN = 8 * 60;

const round = (n: number) => Math.round(n);

export function computeReadiness(input: ReadinessInput): Readiness {
  const factors: ReadinessFactor[] = [];
  const add = (key: ReadinessFactor["key"], text: string, impact: number) => factors.push({ key, text, impact });
  const c = input.checkin;
  if (c) {
    const s = c.sleep_h;
    if (s < 5) add("sleep", `dormiste ${s} h`, -25);
    else if (s < 6) add("sleep", `dormiste ${s} h`, -15);
    else if (s < 7) add("sleep", `dormiste ${s} h`, -5);
    else if (s >= 8) add("sleep", `dormiste ${s} h`, 10);
    else add("sleep", `dormiste ${s} h`, 5);
    if (c.energy !== 3) add("energy", c.energy < 3 ? "tienes poca energía" : "tienes mucha energía", (c.energy - 3) * 8);
    if (c.soreness >= 4) add("soreness", c.soreness === 5 ? "tienes mucho dolor muscular" : "tienes dolor muscular", c.soreness === 5 ? -20 : -10);
  }
  const n = input.nutrition;
  if (n && n.protein_target > 0) {
    const r = n.protein / n.protein_target;
    if (r < 0.6) add("protein", `ayer comiste ${round(n.protein)} g de proteína (tu meta es ${round(n.protein_target)})`, -10);
    else if (r >= 0.9) add("protein", `ayer llegaste a tu proteína (${round(n.protein)} g)`, 5);
  }
  if (n && n.calories_target > 0 && n.calories / n.calories_target < 0.7) {
    add("calories", `ayer comiste ${round(n.calories)} kcal de ${round(n.calories_target)}`, -8);
  }
  const l = input.load;
  if (l && l.chronic > 0) {
    const r = l.acute / l.chronic;
    if (r > 1.5) add("load", "esta semana entrenaste mucho más que de costumbre", -10);
    else if (r < 0.8) add("load", "vienes de una semana suave", 5);
  }
  const score = Math.max(0, Math.min(100, 70 + factors.reduce((a, f) => a + f.impact, 0)));
  const level = score < 45 ? "baja" : score >= 80 ? "alta" : "normal";

  const heavy = input.calendar.events.find((e) => HEAVY_EVENT.test(e.title));
  const busy = input.calendar.busy_min >= BUSY_MIN;
  if (heavy || busy) {
    const when = heavy?.start ? ` a las ${heavy.start}` : "";
    add("calendar", heavy ? `tienes «${heavy.title}»${when}` : `tienes ${round(input.calendar.busy_min / 60)} h ocupadas en el calendario`, 0);
  }
  if (input.deloadWeek) add("deload", "llevas muchas semanas seguidas entrenando fuerte", 0);
  if (input.stalled.length) add("stalled", `vienes estancado en ${input.stalled.slice(0, 2).join(" y ")}`, 0);

  let plan: SessionPlan = "full";
  if (heavy || busy) plan = "express";
  else if (level === "baja" || input.deloadWeek) plan = "reduced";
  else if (level === "alta" && input.stalled.length) plan = "push";

  return { score, level, plan, factors, advice: adviceFor(plan, factors, score) };
}

function joinEs(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function adviceFor(plan: SessionPlan, factors: ReadinessFactor[], score: number): string {
  const why = (keys: ReadinessFactor["key"][], sign: -1 | 1 | 0) =>
    factors
      .filter((f) => keys.includes(f.key) && (sign === 0 || Math.sign(f.impact) === sign))
      .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
      .slice(0, 2)
      .map((f) => f.text);
  if (plan === "express") {
    const reasons = why(["calendar"], 0);
    return `${cap(joinEs(reasons))}: te propongo un circuito de 25 minutos con lo principal de hoy, en lugar de la sesión completa.`;
  }
  if (plan === "reduced") {
    const reasons = why(["sleep", "energy", "soreness", "protein", "calories", "load"], -1);
    const deload = factors.some((f) => f.key === "deload");
    const lead = reasons.length ? joinEs(reasons) : deload ? "llevas muchas semanas seguidas entrenando fuerte" : "hoy no estás al 100 %";
    return `${cap(lead)}: hoy haz solo las series principales, sin las accesorias.`;
  }
  if (plan === "push") {
    const stalled = factors.find((f) => f.key === "stalled")!.text;
    return `Estás al ${score} % y ${stalled}: hoy intenta subir la carga.`;
  }
  const good = why(["sleep", "energy", "protein", "load"], 1);
  return good.length ? `${cap(joinEs(good))}: haz la sesión completa.` : "Haz la sesión completa.";
}

export interface AdaptedExercise {
  id: string;
  /** Sets to do today (0 when skipped). */
  sets: number;
  skip: boolean;
}

/**
 * What each of today's exercises becomes under the plan, in their order. `reduced` keeps the
 * first three (the main lifts) with one set less (at least two) and skips the accessories;
 * `express` keeps the first four at two sets each, to be done as a circuit.
 */
export function adaptSession(plan: SessionPlan, exercises: Array<{ id: string; sets: number }>): AdaptedExercise[] {
  return exercises.map((e, i) => {
    if (plan === "reduced") return i < 3 ? { id: e.id, sets: Math.max(2, e.sets - 1), skip: false } : { id: e.id, sets: 0, skip: true };
    if (plan === "express") return i < 4 ? { id: e.id, sets: Math.min(2, e.sets), skip: false } : { id: e.id, sets: 0, skip: true };
    return { id: e.id, sets: e.sets, skip: false };
  });
}

export const PLAN_LABELS: Record<SessionPlan, string> = {
  full: "Sesión completa",
  reduced: "Solo lo principal",
  express: "Circuito exprés de 25 min",
  push: "Día para subir carga",
};
