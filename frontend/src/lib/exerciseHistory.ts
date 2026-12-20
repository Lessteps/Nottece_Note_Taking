// Historial de un ejercicio: sesiones con volumen y 1RM, más el PR.
//
// Las sesiones las da la API (`ex_history`); aquí solo se ordena y se agrega,
// con las reglas de `exerciseSets`: suma de kg×reps de cada serie de trabajo,
// reps sin peso, una serie si se marcó sin números. El PR es el mayor 1RM
// estimado (Epley) de la mejor serie.

import { bestSet, e1rm as estimate, entrySets, setsVolume, type ExerciseSet } from "./exerciseSets";

export interface HistoryInput {
  date: string;
  weight: number;
  reps: number;
  /** Every set of the day; without it, `weight` × `reps` is the only set. */
  sets?: ExerciseSet[];
}

export interface HistorySession extends HistoryInput {
  volume: number;
  e1rm: number | null;
}

export interface HistorySummary {
  sessions: HistorySession[];
  pr: HistorySession | null;
}

export function summarizeHistory(input: HistoryInput[]): HistorySummary {
  const sessions = [...input]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((s) => {
      const sets = entrySets(s);
      const best = bestSet(sets);
      const weight = best?.weight ?? 0;
      const reps = best?.reps ?? 0;
      const volume = sets.length > 0 ? setsVolume(sets) : 1;
      const e1rm = estimate(weight, reps);
      return { ...s, weight, reps, volume, e1rm };
    });
  let pr: HistorySession | null = null;
  for (const s of sessions) {
    if (s.e1rm === null) continue;
    if (!pr || s.e1rm > (pr.e1rm ?? 0)) pr = s;
  }
  return { sessions, pr };
}
