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
  /** "up" adds load, "reps" keeps it and adds a rep, "bodyweight" adds a rep with no load. */
  kind: "up" | "reps" | "bodyweight";
  reason: string;
}

/** The usual smallest jump: 2.5 kg on a bar, 1 kg on light dumbbells. */
export function loadIncrement(weight: number): number {
  return weight < 10 ? 1 : 2.5;
}

export function suggestNext(last: ExerciseSet[], prescription: SeriesPrescription | null): ProgressionSuggestion | null {
  const sets = workingSets(last).filter((s) => s.reps > 0);
  if (sets.length === 0 || prescription?.minutes) return null;
  const top = Math.max(...sets.map((s) => s.weight));
  const atTop = sets.filter((s) => s.weight === top);
  const fewestReps = Math.min(...atTop.map((s) => s.reps));
  const repsMin = prescription?.repsMin ?? fewestReps;
  const repsMax = prescription?.repsMax ?? Math.max(repsMin, fewestReps);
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
