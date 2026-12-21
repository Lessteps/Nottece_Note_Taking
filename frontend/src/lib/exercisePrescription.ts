// The prescription of a routine exercise — "4×8-12" and "90 s" — read in one place.
//
// `series_reps` and `rest` are stored as the text the person (or the library, or the coach) wrote,
// so old vaults keep working. Every consumer reads them through here, and the form writes them
// from structured fields, so the timer, the rest bar, the schedule and the volume agree. When the
// text cannot be read the result is null: callers fall back to a default and the form says so.

export interface SeriesPrescription {
  /** Working sets; 1 for a timed block ("20-30 min"). */
  sets: number;
  /** Rep target, as a range; equal bounds for a fixed number, both null when not given. */
  repsMin: number | null;
  repsMax: number | null;
  /** Duration of a timed block, upper bound, in minutes; null for sets × reps. */
  minutes: number | null;
}

export const DEFAULT_SETS = 3;
export const DEFAULT_REST_SECONDS = 90;
const MAX_SETS = 20;

const num = (s: string | undefined) => Number(String(s ?? "").replace(",", "."));
const validSets = (n: number) => Number.isFinite(n) && n >= 1 && n <= MAX_SETS;

/** Reads "4×8-12", "3 x 10", "5*5", "3 series de 10", "5 series", "4", "20-30 min". Null otherwise. */
export function parseSeries(raw: unknown): SeriesPrescription | null {
  const t = String(raw ?? "").trim().toLowerCase();
  if (!t) return null;
  const withReps = t.match(/^(\d+)\s*(?:[x×*]|series?\s*(?:de|x|×)?)\s*(\d+)(?:\s*[-–]\s*(\d+))?/);
  if (withReps && validSets(num(withReps[1]))) {
    const a = num(withReps[2]);
    const b = withReps[3] ? num(withReps[3]) : a;
    return { sets: num(withReps[1]), repsMin: Math.min(a, b), repsMax: Math.max(a, b), minutes: null };
  }
  const timed = t.match(/^(\d+(?:[.,]\d+)?)\s*(?:[-–]\s*(\d+(?:[.,]\d+)?))?\s*min/);
  if (timed) {
    const minutes = num(timed[2] ?? timed[1]);
    if (Number.isFinite(minutes) && minutes > 0) return { sets: 1, repsMin: null, repsMax: null, minutes };
  }
  const setsOnly = t.match(/^(\d+)\s*(?:[x×*]|series?)?(?:\s|$)/) ?? t.match(/^(\d+)\s*[x×*]/);
  if (setsOnly && validSets(num(setsOnly[1]))) {
    return { sets: num(setsOnly[1]), repsMin: null, repsMax: null, minutes: null };
  }
  return null;
}

/** Rest in seconds from "90", "90 s", "1:30", "2 min", "2m", "1.5m", "60-90s", "2-3 min". Null otherwise. */
export function parseRest(raw: unknown): number | null {
  const t = String(raw ?? "").trim().toLowerCase();
  if (!t) return null;
  const ok = (secs: number) => (Number.isFinite(secs) && secs > 0 ? Math.round(secs) : null);
  // A range is a full recovery at its upper bound, in the unit written after it.
  const range = t.match(/^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*(min|m\b|m$|s|seg|$)?/);
  if (range) {
    const unit = range[3] ?? "";
    return ok(num(range[2]) * (unit.startsWith("m") ? 60 : 1));
  }
  const clock = t.match(/^(\d+)\s*:\s*(\d{1,2})$/);
  if (clock) return ok(num(clock[1]) * 60 + num(clock[2]));
  const minutes = t.match(/^(\d+(?:[.,]\d+)?)\s*m(?:in(?:utos?)?)?\b/);
  if (minutes) return ok(num(minutes[1]) * 60);
  const seconds = t.match(/^(\d+(?:[.,]\d+)?)\s*(?:s|seg(?:undos)?)?$/);
  if (seconds) return ok(num(seconds[1]));
  return null;
}

/** The stored text for a sets × reps prescription: "4×8-12", "4×10", "4". */
export function formatSeries(sets: number, repsMin: number | null, repsMax: number | null): string {
  const lo = repsMin ?? repsMax;
  const hi = repsMax ?? repsMin;
  if (lo === null || hi === null) return String(sets);
  return lo === hi ? `${sets}×${lo}` : `${sets}×${Math.min(lo, hi)}-${Math.max(lo, hi)}`;
}

/** The stored text for a rest: "90 s", "2 min", "1:30". */
export function formatRest(seconds: number): string {
  if (seconds % 60 === 0) return `${seconds / 60} min`;
  if (seconds > 60) return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return `${seconds} s`;
}
