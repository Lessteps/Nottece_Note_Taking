// The adaptive day: gathers what the vault knows (check-in, yesterday's food, today's calendar,
// recent training) and turns it into today's session with `lib/readiness`.

import { ApiError } from "../../core/errors.js";
import { addDays, todayIso } from "../../core/dates.js";
import type { ExerciseManager } from "../../core/exerciseManager.js";
import { DEFAULT_SETS, parseSeries } from "../../lib/exercisePrescription.js";
import { isStalled } from "../../lib/exerciseProgression.js";
import { e1rm, entrySets, setsVolume, workingSets } from "../../lib/exerciseSets.js";
import type { DayCheckIn } from "../../lib/exerciseTypes.js";
import { adaptSession, computeReadiness, type ReadinessInput, type SessionPlan } from "../../lib/readiness.js";
import { deloadWeekDue } from "../../lib/exerciseProgression.js";
import type { AppState } from "../appState.js";
import { optDate } from "../common.js";
import { dayExerciseIds, movementIds, trainingWeeks } from "./exercise.js";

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
  };
}

export function exerciseReadinessApi(app: AppState) {
  return {
    /** Today's readiness, the suggested session and how each exercise changes. */
    ex_readiness(day?: string) {
      return readinessFor(app, dateOf(day ?? todayIso()));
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
