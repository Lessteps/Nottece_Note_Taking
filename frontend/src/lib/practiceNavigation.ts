// Where "Go to the next exercise" leads after an exercise is graded (pure logic).

import type { StudyExerciseRef } from "./types";

/**
 * The next exercise of a running practice session, or `null` when the exercise is not part of one
 * (the caller then follows the topic order). No session runner records its queue yet, so it is always `null`.
 */
export function nextInPracticeSession(_vault: string, _rel: string): string | null {
  return null;
}

/** The exercise that follows `rel` in the topic's list; "" after the last one or when `rel` is not in the topic. */
export function nextInTopic(exercises: readonly StudyExerciseRef[], rel: string): string {
  const at = exercises.findIndex((e) => e.path === rel);
  if (at < 0) return "";
  return exercises[at + 1]?.path ?? "";
}
