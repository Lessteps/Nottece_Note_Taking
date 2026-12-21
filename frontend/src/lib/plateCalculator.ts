// Which plates to load on each side of the bar for a target weight.

/** Standard gym plates in kg, heaviest first. */
export const DEFAULT_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];

export const BAR_OPTIONS = [20, 15, 10];

export interface PlateLoad {
  /** Plates for ONE side, heaviest first. */
  perSide: number[];
  /** What that load weighs with the bar; below the target when it cannot be matched exactly. */
  total: number;
  /** True when `total` equals the target. */
  exact: boolean;
}

/**
 * Greedy per side, which is exact for the standard plate set: (target − bar) / 2, then the
 * heaviest plate that still fits, again and again. A target at or below the bar is just the bar.
 */
export function platesFor(target: number, bar = 20, plates: number[] = DEFAULT_PLATES): PlateLoad {
  if (!Number.isFinite(target) || target <= bar) return { perSide: [], total: bar, exact: target === bar };
  let remaining = Math.round(((target - bar) / 2) * 1000) / 1000;
  const perSide: number[] = [];
  for (const plate of [...plates].sort((a, b) => b - a)) {
    while (remaining + 1e-9 >= plate) {
      perSide.push(plate);
      remaining = Math.round((remaining - plate) * 1000) / 1000;
    }
  }
  const total = Math.round((bar + 2 * perSide.reduce((a, b) => a + b, 0)) * 1000) / 1000;
  return { perSide, total, exact: Math.abs(total - target) < 1e-9 };
}
