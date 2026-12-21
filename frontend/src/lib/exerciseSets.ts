// Sets of an exercise on one day: the shape stored in the day log, and the maths every view shares
// (volume, estimated 1RM, best set). Pure and import-free so Main and Renderer use the same rules.
//
// A day entry used to hold a single `weight` × `reps`. It still does — as the summary of the best
// set — so older readers and the plain "done" toggles keep working; the detail lives in `sets`.

export type SetKind = "warmup" | "normal" | "failure" | "drop";

export const SET_KINDS: readonly SetKind[] = ["warmup", "normal", "failure", "drop"];

export const SET_KIND_LABELS: Record<SetKind, string> = {
  warmup: "Calentamiento",
  normal: "Normal",
  failure: "Al fallo",
  drop: "Drop set",
};

export interface ExerciseSet {
  weight: number;
  reps: number;
  /** Omitted means a normal working set. */
  kind?: SetKind;
  /** Rate of perceived exertion, 6–10 in half steps (RIR = 10 − RPE). Omitted when not noted. */
  rpe?: number;
  /** Cardio: time of the bout, in seconds. */
  duration_sec?: number;
  /** Cardio: distance of the bout, in km. */
  distance_km?: number;
}

export const MAX_SETS = 30;
const MAX_WEIGHT = 2000;
const MAX_REPS = 10000;
const MAX_DURATION_SEC = 24 * 3600;
const MAX_DISTANCE_KM = 1000;

function clampNumber(v: unknown, max: number): number {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, max);
}

/** Keeps only well-formed sets: numbers within range, whole reps, a known kind; empty sets dropped. */
export function sanitizeSets(raw: unknown): ExerciseSet[] {
  if (!Array.isArray(raw)) return [];
  const out: ExerciseSet[] = [];
  for (const item of raw) {
    if (out.length >= MAX_SETS) break;
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const weight = Math.round(clampNumber(r.weight, MAX_WEIGHT) * 100) / 100;
    const reps = Math.trunc(clampNumber(r.reps, MAX_REPS));
    const duration = Math.round(clampNumber(r.duration_sec, MAX_DURATION_SEC));
    const distance = Math.round(clampNumber(r.distance_km, MAX_DISTANCE_KM) * 1000) / 1000;
    if (weight <= 0 && reps <= 0 && duration <= 0 && distance <= 0) continue;
    const set: ExerciseSet = { weight, reps };
    const kind = String(r.kind ?? "");
    if ((SET_KINDS as readonly string[]).includes(kind) && kind !== "normal") set.kind = kind as SetKind;
    const rpe = normalizeRpe(r.rpe);
    if (rpe !== null) set.rpe = rpe;
    if (duration > 0) set.duration_sec = duration;
    if (distance > 0) set.distance_km = distance;
    out.push(set);
  }
  return out;
}

/** RPE 6–10 in half steps; anything else is "not noted". */
export function normalizeRpe(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(",", "."));
  if (!Number.isFinite(n) || n < 6 || n > 10) return null;
  return Math.round(n * 2) / 2;
}

/** Reps in reserve for an RPE: 10 − RPE. */
export function rirOf(rpe: number): number {
  return Math.max(0, 10 - rpe);
}

/** Cardio pace in seconds per km, or null without both time and distance. */
export function paceSecPerKm(set: Pick<ExerciseSet, "duration_sec" | "distance_km">): number | null {
  const t = set.duration_sec ?? 0;
  const d = set.distance_km ?? 0;
  return t > 0 && d > 0 ? t / d : null;
}

/** "5:12 /km". */
export function formatPace(secPerKm: number): string {
  const total = Math.round(secPerKm);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")} /km`;
}

/** Total time and distance of the cardio sets. */
export function cardioTotals(sets: ExerciseSet[]): { duration_sec: number; distance_km: number } {
  return sets.reduce(
    (acc, s) => ({
      duration_sec: acc.duration_sec + (s.duration_sec ?? 0),
      distance_km: Math.round((acc.distance_km + (s.distance_km ?? 0)) * 1000) / 1000,
    }),
    { duration_sec: 0, distance_km: 0 },
  );
}

/** The sets of a stored entry. An entry from before sets existed counts as one set. */
export function entrySets(entry: { weight?: number; reps?: number; sets?: unknown } | null | undefined): ExerciseSet[] {
  if (!entry) return [];
  const sets = sanitizeSets(entry.sets);
  if (sets.length > 0) return sets;
  const weight = Number(entry.weight) > 0 ? Number(entry.weight) : 0;
  const reps = Number(entry.reps) > 0 ? Math.trunc(Number(entry.reps)) : 0;
  return weight > 0 || reps > 0 ? [{ weight, reps }] : [];
}

/** Working sets: everything except warm-ups, which do not count towards volume or records. */
export function workingSets(sets: ExerciseSet[]): ExerciseSet[] {
  return sets.filter((s) => s.kind !== "warmup");
}

/** Estimated one-rep max (Epley); a single rep is the max itself. Null without weight and reps. */
export function e1rm(weight: number, reps: number): number | null {
  if (weight <= 0 || reps <= 0) return null;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

/** Volume of the working sets: kg × reps, or just reps for a bodyweight set. */
export function setsVolume(sets: ExerciseSet[]): number {
  return workingSets(sets).reduce((acc, s) => acc + (s.weight > 0 ? s.weight * s.reps : s.reps), 0);
}

/** The set that best shows strength: highest estimated 1RM, or most reps when there is no load. */
export function bestSet(sets: ExerciseSet[]): ExerciseSet | null {
  const pool = workingSets(sets).length > 0 ? workingSets(sets) : sets;
  let best: ExerciseSet | null = null;
  for (const s of pool) {
    if (!best) {
      best = s;
      continue;
    }
    const a = e1rm(s.weight, s.reps);
    const b = e1rm(best.weight, best.reps);
    if (a !== null || b !== null) {
      if ((a ?? -1) > (b ?? -1)) best = s;
    } else if (s.reps > best.reps) {
      best = s;
    }
  }
  return best;
}

/** `weight` / `reps` kept on the entry for older readers: the best set, or zeros. */
export function summarizeSets(sets: ExerciseSet[]): { weight: number; reps: number } {
  const best = bestSet(sets);
  return best ? { weight: best.weight, reps: best.reps } : { weight: 0, reps: 0 };
}
