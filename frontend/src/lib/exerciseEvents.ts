// Renderer-wide notice that the sets of one exercise on one day were saved from somewhere else
// (the workout timer), so an open row shows them instead of overwriting them on its next save.

import type { ExerciseSet } from "./exerciseSets";

export const EXERCISE_SETS_EVENT = "nv-exercise-sets-saved";

export interface ExerciseSetsSaved {
  day: string;
  exerciseId: string;
  sets: ExerciseSet[];
  done: boolean;
}

export function announceSetsSaved(detail: ExerciseSetsSaved): void {
  window.dispatchEvent(new CustomEvent<ExerciseSetsSaved>(EXERCISE_SETS_EVENT, { detail }));
}

export function onSetsSaved(handler: (detail: ExerciseSetsSaved) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<ExerciseSetsSaved>).detail);
  window.addEventListener(EXERCISE_SETS_EVENT, listener);
  return () => window.removeEventListener(EXERCISE_SETS_EVENT, listener);
}
