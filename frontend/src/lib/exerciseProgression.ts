// What to lift next time, from what was lifted last time: double progression.
//
// Work inside the prescribed rep range at one load. Once every working set at that load reaches
// the top of the range, add weight and go back to the bottom; until then keep the load and aim
// for one more rep. Without a range, the reps done last time are the target.

import { workingSets, type ExerciseSet } from "./exerciseSets";
import type { SeriesPrescription } from "./exercisePrescription";
import type { SetRecord } from "./exerciseTypes";

export interface ProgressionSuggestion {
  weight: number;
  reps: number;
  /**
   * "up" adds load, "reps" keeps it and adds a rep, "bodyweight" adds a rep with no load,
   * "deload" drops to ~90 % after several sessions without progress.
   */
  kind: "up" | "reps" | "bodyweight" | "deload";
  reason: string;
}

/** The usual smallest jump: 2.5 kg on a bar, 1 kg on light dumbbells. */
export function loadIncrement(weight: number): number {
  return weight < 10 ? 1 : 2.5;
}

/** Sessions without a new best before a deload is proposed. */
export const STALL_SESSIONS = 3;

/**
 * True when the last `STALL_SESSIONS` sessions all stayed below the best estimated 1RM reached
 * before them: the lift has stopped moving and a lighter session helps it recover.
 * `bests` is the best estimated 1RM of each session, oldest first.
 */
export function isStalled(bests: number[]): boolean {
  const values = bests.filter((v) => Number.isFinite(v) && v > 0);
  if (values.length < STALL_SESSIONS + 1) return false;
  const recent = values.slice(-STALL_SESSIONS);
  const peak = Math.max(...values.slice(0, -STALL_SESSIONS));
  return recent.every((v) => v <= peak + 1e-9);
}

/** Rounds down to the nearest plate jump, so a deload is always loadable. */
function roundDownToStep(weight: number, step: number): number {
  return Math.max(step, Math.floor(weight / step + 1e-9) * step);
}

export function suggestNext(
  last: ExerciseSet[],
  prescription: SeriesPrescription | null,
  /** Best estimated 1RM per earlier session, oldest first; enables the deload check. */
  history: number[] = [],
): ProgressionSuggestion | null {
  const sets = workingSets(last).filter((s) => s.reps > 0);
  if (sets.length === 0 || prescription?.minutes) return null;
  const top = Math.max(...sets.map((s) => s.weight));
  const atTop = sets.filter((s) => s.weight === top);
  const fewestReps = Math.min(...atTop.map((s) => s.reps));
  const repsMin = prescription?.repsMin ?? fewestReps;
  const repsMax = prescription?.repsMax ?? Math.max(repsMin, fewestReps);
  if (top > 0 && isStalled(history)) {
    const step = loadIncrement(top);
    const weight = Math.round(roundDownToStep(top * 0.9, step) * 100) / 100;
    return {
      weight,
      reps: repsMin,
      kind: "deload",
      reason: `${STALL_SESSIONS} sesiones sin superar tu mejor marca: toca descarga. Una sesión al ~90 % (${weight} kg) y luego vuelve a ${top} kg.`,
    };
  }
  if (top <= 0) {
    const reps = Math.max(...atTop.map((s) => s.reps)) + 1;
    return { weight: 0, reps, kind: "bodyweight", reason: `Peso corporal: apunta a ${reps} reps.` };
  }
  const plannedSetsDone = !prescription?.sets || atTop.length >= prescription.sets;
  if (fewestReps >= repsMax && plannedSetsDone) {
    const inc = loadIncrement(top);
    const weight = Math.round((top + inc) * 100) / 100;
    return {
      weight,
      reps: repsMin,
      kind: "up",
      reason: `Hiciste ${repsMax} reps en todas las series con ${top} kg: sube ${inc} kg y vuelve a ${repsMin}.`,
    };
  }
  const reps = Math.min(repsMax, fewestReps + 1);
  return { weight: top, reps, kind: "reps", reason: `Mismo peso (${top} kg): apunta a ${reps} reps en cada serie.` };
}

/** The second half of a record line: what kind of record and what it beat. */
export function recordDetail(r: SetRecord): string {
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return r.kind === "reps"
    ? `lo más pesado para ${r.reps} reps (antes ${r1(r.previous)} kg)`
    : `1RM est. ${r1(r.e1rm)} kg (antes ${r1(r.previous)} kg)`;
}

export interface TrainingWeek {
  /** Days of the week with at least one exercise done. */
  trainedDays: number;
  volume: number;
}

/** Consecutive hard weeks after which a deload week is due. */
export const DELOAD_AFTER_WEEKS = 6;

/**
 * Whether a whole lighter week is due: `DELOAD_AFTER_WEEKS` or more weeks in a row trained
 * (two days or more each, the current week aside) and none of them light (under 60 % of the
 * typical volume of that run). `weeks` is oldest first; the last item is the current week.
 */
export function deloadWeekDue(weeks: TrainingWeek[]): { due: boolean; streak: number } {
  const finished = weeks.slice(0, -1);
  const run: TrainingWeek[] = [];
  for (let i = finished.length - 1; i >= 0; i--) {
    if (finished[i]!.trainedDays < 2) break;
    run.unshift(finished[i]!);
  }
  if (run.length < DELOAD_AFTER_WEEKS) return { due: false, streak: run.length };
  const sorted = run.map((w) => w.volume).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  const hadLightWeek = run.some((w) => w.volume < median * 0.6);
  return { due: !hadLightWeek, streak: run.length };
}
