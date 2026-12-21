// Exercise reminders worth a desktop notification: today is a training day and nothing is done yet,
// and, later in the evening, a streak that ends tonight unless something gets done. Pure over the
// vault: the main process decides when to show them and remembers which ones were announced
// (see electron/exerciseNotifier.ts).

import { addDays, todayIso, weekday } from "./dates";
import type { ExerciseManager } from "./exerciseManager";
import { WEEKDAY_KEYS } from "./vaultFormat";

export type ExerciseReminderKind = "training_day" | "streak_at_risk";

export interface ExerciseReminder {
  /** Stable per day and kind, so each is announced once. */
  id: string;
  kind: ExerciseReminderKind;
  title: string;
  body: string;
}

/** From this hour a training day with nothing done gets a nudge. */
export const TRAINING_REMINDER_HOUR = 17;
/** From this hour a streak that would break tonight gets a warning. */
export const STREAK_REMINDER_HOUR = 20;
/** A streak this long is worth protecting. */
const MIN_STREAK = 2;

const dueIds = (m: ExerciseManager, d: Date): string[] =>
  m.exercisesForDay(WEEKDAY_KEYS[weekday(d)]!).map((e) => String(e.id));

/** Training days in a row before today, rest days skipped (the rule of the module's streak). */
export function streakBefore(m: ExerciseManager, today: Date): number {
  let n = 0;
  for (let i = 1; i < 400; i++) {
    const d = addDays(today, -i);
    if (dueIds(m, d).length === 0) continue;
    if (m.dayPct(d) > 0) n += 1;
    else break;
  }
  return n;
}

export function computeExerciseReminders(m: ExerciseManager, now: Date): ExerciseReminder[] {
  if (m.getProfile().reminders === false) return [];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const due = m.exercisesForDay(WEEKDAY_KEYS[weekday(today)]!);
  if (due.length === 0 || m.dayPct(today) > 0) return [];
  const date = todayIso(today);
  const hour = now.getHours();
  const out: ExerciseReminder[] = [];
  const names = due.slice(0, 3).map((e) => String(e.name)).join(", ");
  const more = due.length > 3 ? ` y ${due.length - 3} más` : "";
  if (hour >= TRAINING_REMINDER_HOUR) {
    out.push({
      id: `train:${date}`,
      kind: "training_day",
      title: "Hoy toca entrenar",
      body: `${due.length} ${due.length === 1 ? "ejercicio" : "ejercicios"} en tu rutina de hoy: ${names}${more}.`,
    });
  }
  const streak = streakBefore(m, today);
  if (hour >= STREAK_REMINDER_HOUR && streak >= MIN_STREAK) {
    out.push({
      id: `streak:${date}`,
      kind: "streak_at_risk",
      title: `Tu racha de ${streak} días termina hoy`,
      body: "Todavía no has marcado nada. Con un solo ejercicio la mantienes.",
    });
  }
  return out;
}

/** The reminders not announced yet; `notified` maps ids to the day they were shown. */
export function remindersToAnnounce(all: ExerciseReminder[], notified: Record<string, string>): ExerciseReminder[] {
  return all.filter((r) => !(r.id in notified));
}
