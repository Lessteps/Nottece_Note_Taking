// The adaptive day: gathers what the vault knows (check-in, yesterday's food, today's calendar,
// recent training) and turns it into today's session with `lib/readiness`.

import { ApiError } from "../../core/errors.js";
import { addDays, todayIso, weekday } from "../../core/dates.js";
import type { ExerciseManager } from "../../core/exerciseManager.js";
import { DEFAULT_SETS, parseSeries } from "../../lib/exercisePrescription.js";
import { isStalled } from "../../lib/exerciseProgression.js";
import { e1rm, entrySets, setsVolume, workingSets } from "../../lib/exerciseSets.js";
import type { DayCheckIn } from "../../lib/exerciseTypes.js";
import { adaptSession, computeReadiness, type ReadinessInput, type SessionPlan } from "../../lib/readiness.js";
import { deloadWeekDue } from "../../lib/exerciseProgression.js";
import { freeSlot } from "../../lib/reschedule.js";
import { findInsights, type TrainingDayFact } from "../../lib/insights.js";
import type { AppState } from "../appState.js";
import { optDate } from "../common.js";
import { DAY_KEYS, dayExerciseIds, movementIds, trainingWeeks } from "./exercise.js";

/** Calendar kinds that are not commitments competing with the workout. */
const NOT_BUSY = new Set(["exercise", "habit", "routine"]);
/** A timed item without a duration counts as an hour. */
const DEFAULT_EVENT_MIN = 60;
const STALL_LOOKBACK_DAYS = 120;

function dateOf(value: unknown): Date {
  const d = optDate(value);
  if (!d) throw new ApiError("Fecha inválida.");
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Whether Alimentación is installed: without it the adaptive day leaves food out, and says so. */
export function nutritionAvailable(app: AppState): boolean {
  try {
    void app.mgrs().nutrition;
    return true;
  } catch {
    return false;
  }
}

/** Yesterday's intake against its targets, or null when nothing was logged or the module is off. */
export function nutritionInput(app: AppState, day: Date): ReadinessInput["nutrition"] {
  try {
    const s = app.mgrs().nutrition.daySummary(addDays(day, -1));
    if (s.totals.calories <= 0 && s.totals.protein <= 0) return null;
    return {
      protein: s.totals.protein,
      protein_target: s.targets.protein_g,
      calories: s.totals.calories,
      calories_target: s.targets.calories,
    };
  } catch {
    return null;
  }
}

/** Today's commitments from the calendar: busy minutes and the items with a title worth reading. */
export function calendarInput(app: AppState, day: Date): ReadinessInput["calendar"] {
  try {
    const occ = app.mgrs().schedule.day(day).filter((o) => !NOT_BUSY.has(o.kind));
    const busy = occ.filter((o) => o.start).reduce((a, o) => a + (o.duration_min ?? DEFAULT_EVENT_MIN), 0);
    return { busy_min: busy, events: occ.map((o) => ({ title: o.title, start: o.start })) };
  } catch {
    return { busy_min: 0, events: [] };
  }
}

/** Volume of the 7 days before `day` and the weekly mean of the 28 before those. */
export function loadInput(m: ExerciseManager, day: Date): ReadinessInput["load"] {
  const vol = (from: number, to: number) => {
    let v = 0;
    for (let i = from; i <= to; i++) {
      for (const e of Object.values(m.getLog(addDays(day, -i)).entries)) if (e?.done) v += setsVolume(entrySets(e));
    }
    return v;
  };
  const chronic = vol(8, 35) / 4;
  return chronic > 0 ? { acute: vol(1, 7), chronic } : null;
}

/** Names of today's exercises whose best estimated 1RM has not moved in 3 sessions. */
export function stalledInput(m: ExerciseManager, day: Date, ids: string[]): string[] {
  const all = m.exercises();
  const out: string[] = [];
  for (const id of ids) {
    const group = movementIds(all, id);
    const bests: number[] = [];
    for (let i = STALL_LOOKBACK_DAYS; i >= 1; i--) {
      const entries = m.getLog(addDays(day, -i)).entries;
      let best = 0;
      for (const g of group) {
        const e = entries[g];
        if (!e?.done) continue;
        for (const s of workingSets(entrySets(e))) best = Math.max(best, e1rm(s.weight, s.reps) ?? 0);
      }
      if (best > 0) bests.push(best);
    }
    if (isStalled(bests)) out.push(String(all.find((e) => e.id === id)?.name ?? id));
  }
  return out;
}

export function readinessFor(app: AppState, day: Date) {
  const m = app.mgrs().exercise;
  const date = todayIso(day);
  const checkin: DayCheckIn | null = m.getCheckin(date);
  const { ids } = dayExerciseIds(m, day);
  const all = m.exercises();
  const input: ReadinessInput = {
    checkin,
    nutrition: nutritionInput(app, day),
    calendar: calendarInput(app, day),
    load: loadInput(m, day),
    stalled: stalledInput(m, day, ids),
    deloadWeek: deloadWeekDue(trainingWeeks(m, day)).due,
  };
  const readiness = computeReadiness(input);
  const plan: SessionPlan = checkin?.plan ?? readiness.plan;
  const planned = ids.map((id) => {
    const p = parseSeries(all.find((e) => e.id === id)?.series_reps);
    return { id, sets: p?.sets ?? DEFAULT_SETS };
  });
  return {
    date,
    checkin,
    readiness,
    suggested_plan: readiness.plan,
    plan,
    adapted: adaptSession(plan, planned),
    inputs: { nutrition: input.nutrition, calendar: input.calendar },
    sources: { nutrition: nutritionAvailable(app) },
  };
}

const DAY_NAMES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
/** How far back a missed session is still worth moving, and how far ahead to look for room. */
const MISSED_LOOKBACK_DAYS = 2;
const MAKEUP_LOOKAHEAD_DAYS = 3;
/** Only someone who trained lately gets the offer: a routine nobody follows is not "missed". */
const ACTIVE_WINDOW_DAYS = 14;

export interface MissedSession {
  missed: { date: string; day: string; names: string[] };
  slot: { date: string; start: string } | null;
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/**
 * The latest session missed in the last two days (its weekday had exercises, nothing was done and
 * it was not moved yet) and the nearest free hour to make it up: today or the next three days, on
 * a day without its own session, around the calendar.
 */
export function missedSession(app: AppState, now: Date): MissedSession | null {
  const m = app.mgrs().exercise;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let active = false;
  for (let i = 1; i <= ACTIVE_WINDOW_DAYS && !active; i++) active = m.dayPct(addDays(today, -i)) > 0;
  if (!active) return null;
  const moved = new Set(m.moves().map((x) => x.from));
  for (let i = 1; i <= MISSED_LOOKBACK_DAYS; i++) {
    const d = addDays(today, -i);
    const date = todayIso(d);
    const own = m.exercisesForDay(DAY_KEYS[weekday(d)]!);
    if (!own.length || moved.has(date) || m.dayPct(d) > 0) continue;
    const missed = { date, day: DAY_NAMES[weekday(d)]!, names: own.map((e) => String(e.name)) };
    for (let j = 0; j <= MAKEUP_LOOKAHEAD_DAYS; j++) {
      const c = addDays(today, j);
      if (m.exercisesOn(c).length) continue;
      const busy = calendarBusy(app, c);
      const soon = new Date(now.getTime() + 30 * 60_000);
      const from = j === 0 ? (soon.getDate() === now.getDate() ? hhmm(soon) : "23:59") : "07:00";
      const start = freeSlot(busy, { from: from < "07:00" ? "07:00" : from });
      if (start) return { missed, slot: { date: todayIso(c), start } };
    }
    return { missed, slot: null };
  }
  return null;
}

function calendarBusy(app: AppState, d: Date) {
  try {
    return app.mgrs().schedule.day(d).filter((o) => !NOT_BUSY.has(o.kind)).map((o) => ({ start: o.start, duration_min: o.duration_min }));
  } catch {
    return [];
  }
}

/** The window insights read, and the history before it that sets the first bests. */
const INSIGHT_DAYS = 180;
const INSIGHT_BASELINE_DAYS = 365;

/**
 * Every training day of the last 180 days: whether it brought a record (a best estimated 1RM, or
 * more weight than ever for some reps, per movement), that morning's sleep and the protein of the
 * day before. One chronological pass with running bests, so a first time sets a baseline.
 */
export function trainingFacts(app: AppState, now: Date): TrainingDayFact[] {
  const m = app.mgrs().exercise;
  const all = m.exercises();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const groupOf = new Map<string, string>();
  for (const e of all) groupOf.set(String(e.id), movementIds(all, String(e.id)).sort().join("|"));
  const bestE1rm = new Map<string, number>();
  const atReps = new Map<string, Map<number, number>>();
  const checkins = new Map<number, Record<string, DayCheckIn>>();
  const checkinOf = (d: Date) => {
    const y = d.getFullYear();
    if (!checkins.has(y)) checkins.set(y, m.checkinsOfYear(y));
    return checkins.get(y)![todayIso(d)] ?? null;
  };
  let nutrition: ReturnType<AppState["mgrs"]>["nutrition"] | null = null;
  try {
    nutrition = app.mgrs().nutrition;
  } catch {
    nutrition = null;
  }
  const out: TrainingDayFact[] = [];
  for (let i = INSIGHT_DAYS + INSIGHT_BASELINE_DAYS; i >= 0; i--) {
    const d = addDays(today, -i);
    const entries = m.getLog(d).entries;
    let trained = false;
    let record = false;
    for (const [id, e] of Object.entries(entries)) {
      if (!e?.done || !groupOf.has(id)) continue;
      trained = true;
      const g = groupOf.get(id)!;
      const reps = atReps.get(g) ?? new Map<number, number>();
      let dayBest = 0;
      for (const s of workingSets(entrySets(e))) {
        if (!(s.weight > 0 && s.reps > 0)) continue;
        dayBest = Math.max(dayBest, e1rm(s.weight, s.reps) ?? 0);
        const before = reps.get(s.reps);
        if (before !== undefined && s.weight > before + 1e-9) record = true;
        reps.set(s.reps, Math.max(before ?? 0, s.weight));
      }
      atReps.set(g, reps);
      const prev = bestE1rm.get(g);
      if (dayBest > 0 && prev !== undefined && dayBest > prev + 1e-9) record = true;
      if (dayBest > 0) bestE1rm.set(g, Math.max(prev ?? 0, dayBest));
    }
    if (!trained || i > INSIGHT_DAYS) continue;
    let protein: number | null = null;
    if (nutrition) {
      const s = nutrition.daySummary(addDays(d, -1));
      if (s.totals.calories > 0 || s.totals.protein > 0) protein = s.totals.protein;
    }
    out.push({ date: todayIso(d), record, sleep_h: checkinOf(d)?.sleep_h ?? null, protein });
  }
  return out;
}

export function exerciseReadinessApi(app: AppState) {
  return {
    /** Today's readiness, the suggested session and how each exercise changes. */
    ex_readiness(day?: string) {
      return readinessFor(app, dateOf(day ?? todayIso()));
    },

    /** What came with your records in the last six months (sleep, protein), or what data is missing. */
    ex_insights() {
      const facts = trainingFacts(app, new Date());
      const nutrition = nutritionAvailable(app);
      const found = findInsights(facts);
      // Without Alimentación there is no protein to wait for: only sleep can say something.
      if (!nutrition) found.missing.protein = 0;
      return { ...found, training_days: facts.length, records: facts.filter((f) => f.record).length, sources: { nutrition } };
    },

    /** The latest missed session and the nearest free hour to make it up, or null. */
    ex_missed() {
      return missedSession(app, new Date());
    },

    /** Moves a missed session to another day (and hour); the original day stops counting. */
    ex_reschedule(from: string, to: string, start: string | null = null) {
      try {
        return app.mgrs().exercise.saveMove(String(from), String(to), start ? String(start) : null);
      } catch (e) {
        throw new ApiError((e as Error).message);
      }
    },

    ex_reschedule_undo(from: string) {
      return app.mgrs().exercise.removeMove(String(from));
    },

    /** Saves the morning check-in (or just a chosen `plan`) and returns the new readiness. */
    ex_checkin_save(day: string, fields: Record<string, unknown> = {}) {
      const d = dateOf(day);
      try {
        app.mgrs().exercise.saveCheckin(todayIso(d), fields);
      } catch (e) {
        throw new ApiError((e as Error).message);
      }
      return readinessFor(app, d);
    },
  };
}
