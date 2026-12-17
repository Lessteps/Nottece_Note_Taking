// The "done / due" count the sidebar shows next to Habits.

import type { HabitDayLog } from "./types";

/**
 * Today's habits as "done/due", counting only the habits scheduled today (`log.active`), as the overview does.
 * `null` when the loaded day is not today or nothing is due, so the caller shows its default label instead.
 */
export function habitsTodayBadge(log: HabitDayLog | null, today: string): string | null {
  if (!log || log.date !== today || log.active.length === 0) return null;
  const done = log.active.filter((id) => log.completed[id]).length;
  return `${done}/${log.active.length}`;
}
