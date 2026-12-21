// Where a missed session fits: the first free stretch of a day around its calendar commitments.

export interface Busy {
  start: string | null;
  duration_min: number | null;
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
};
const toHhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** A timed item without a duration takes an hour. */
const DEFAULT_MIN = 60;

/**
 * The first start, on the half hour, between `from` and `until` (when the session must have ended)
 * where `length` minutes overlap no timed item. All-day items do not block. Null when nothing fits.
 */
export function freeSlot(busy: Busy[], { from = "07:00", until = "22:00", length = 60, step = 30 } = {}): string | null {
  const blocks = busy
    .filter((b): b is { start: string; duration_min: number | null } => Boolean(b.start))
    .map((b) => [toMin(b.start), toMin(b.start) + (b.duration_min && b.duration_min > 0 ? b.duration_min : DEFAULT_MIN)] as const);
  const first = Math.ceil(toMin(from) / step) * step;
  for (let s = first; s + length <= toMin(until); s += step) {
    if (blocks.every(([a, b]) => s + length <= a || s >= b)) return toHhmm(s);
  }
  return null;
}
