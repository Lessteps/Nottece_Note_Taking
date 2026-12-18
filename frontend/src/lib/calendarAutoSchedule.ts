/**
 * Automated Calendar Time-Block Scheduler for Daily Goals (Mentor, Daily Practice, Skill Gym).
 * - Respects the user's fixed 5:00 AM morning routine (05:00–07:20 park/cancha + stretching)
 *   and lunch break (12:00–13:00), plus any existing calendar events.
 * - Places pending daily goals into free slots inside the Library study windows
 *   (08:00–12:00 and 13:00–17:15) without overlapping existing blocks.
 */

import type { GoalsTodayRow, Occurrence } from "./types";

export interface ScheduledGoalBlock {
  goalId: string;
  itemId: string;
  title: string;
  date: string;
  start: string;
  duration_min: number;
  colour: string;
}

const DEFAULT_STUDY_WINDOWS: Array<[number, number]> = [
  [8 * 60, 12 * 60],       // 08:00 - 12:00 Biblioteca Mañana
  [13 * 60, 18 * 60 + 45], // 13:00 - 18:45 Biblioteca Tarde (cierre 18:45)
];

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function toHHMM(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function autoScheduleDailyGoals(params: {
  date: string;
  dailyGoals: GoalsTodayRow[];
  existingItems: Occurrence[];
  windows?: Array<[number, number]>;
}): ScheduledGoalBlock[] {
  const { date, dailyGoals, existingItems, windows = DEFAULT_STUDY_WINDOWS } = params;

  // Busy intervals from existing timed events (excluding generic "Biblioteca · Estudio" container routines)
  const busy: Array<[number, number]> = existingItems
    .filter(
      (it) =>
        it.date === date &&
        Boolean(it.start) &&
        !it.title.toLowerCase().startsWith("biblioteca · estudio"),
    )
    .map((it) => {
      const s = toMinutes(it.start!);
      return [s, s + Math.max(15, it.duration_min || 30)] as [number, number];
    })
    .sort((a, b) => a[0] - b[0]);

  const placed: ScheduledGoalBlock[] = [];

  for (const row of dailyGoals) {
    if (row.done) continue;
    // Skip if already scheduled with an explicit time on this day
    const alreadyOnDay = existingItems.some(
      (it) =>
        it.date === date &&
        it.title.toLowerCase().includes(row.item.name.toLowerCase()),
    );
    if (alreadyOnDay) continue;

    const dur = Math.max(20, (row.item as { duration_min?: number }).duration_min || 45);
    let slotStart: number | null = null;

    for (const [winStart, winEnd] of windows) {
      let cursor = winStart;
      for (const [bStart, bEnd] of busy) {
        if (bEnd <= cursor) continue;
        if (bStart >= winEnd) break;
        if (bStart - cursor >= dur) {
          slotStart = cursor;
          break;
        }
        cursor = Math.max(cursor, bEnd + 5); // 5 min breathing buffer
      }
      if (slotStart === null && winEnd - cursor >= dur) {
        slotStart = cursor;
      }
      if (slotStart !== null) break;
    }

    if (slotStart !== null) {
      busy.push([slotStart, slotStart + dur]);
      busy.sort((a, b) => a[0] - b[0]);
      placed.push({
        goalId: row.goal.id,
        itemId: row.item.id,
        title: `${row.goal.icon || "🎯"} ${row.item.name}`,
        date,
        start: toHHMM(slotStart),
        duration_min: dur,
        colour: row.goal.colour || "#8e24aa",
      });
    }
  }

  return placed;
}
