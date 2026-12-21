// Smoothed body weight: day-to-day weight swings with water and food, so the trend is what matters.

import type { WeightRecord } from "./exerciseTypes";

export const TREND_WINDOW_DAYS = 7;

const dayNumber = (iso: string): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

/**
 * For each weigh-in (oldest first), the mean of every weigh-in in the `windowDays` days ending
 * that day. Time-based rather than "last N entries", so weighing in irregularly does not skew it.
 */
export function movingAverage(history: WeightRecord[], windowDays = TREND_WINDOW_DAYS): number[] {
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
  return sorted.map((h) => {
    const end = dayNumber(h.date);
    const inWindow = sorted.filter((o) => {
      const d = dayNumber(o.date);
      return d <= end && d > end - windowDays;
    });
    const mean = inWindow.reduce((acc, o) => acc + o.weight, 0) / inWindow.length;
    return Math.round(mean * 10) / 10;
  });
}

/**
 * How the trend moved over roughly the last week: the latest smoothed value against the smoothed
 * value from at least 7 days earlier. Null without two weigh-ins that far apart.
 */
export function weeklyTrendChange(history: WeightRecord[]): number | null {
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length < 2) return null;
  const avg = movingAverage(sorted);
  const last = sorted.length - 1;
  const lastDay = dayNumber(sorted[last]!.date);
  for (let i = last - 1; i >= 0; i--) {
    if (lastDay - dayNumber(sorted[i]!.date) >= 7) return Math.round((avg[last]! - avg[i]!) * 10) / 10;
  }
  return null;
}
