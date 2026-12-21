// Workout history exported from Strong or Hevy (CSV), turned into days of sets this module stores.
// Pure: the API decides which routine exercise each name goes to and what to write.

import { sanitizeSets, type ExerciseSet, type SetKind } from "./exerciseSets";

export type CsvSource = "strong" | "hevy";

export interface ImportedExercise {
  name: string;
  sets: ExerciseSet[];
  notes: string;
}

export interface ImportedWorkout {
  /** `YYYY-MM-DD`. */
  date: string;
  /** Local ISO start/end (`YYYY-MM-DDTHH:MM:SS`) when the file has them. */
  start: string | null;
  end: string | null;
  exercises: ImportedExercise[];
}

export interface ParsedWorkoutCsv {
  source: CsvSource;
  workouts: ImportedWorkout[];
  /** Rows that could not be read (no date or no exercise), for the preview. */
  skippedRows: number;
}

const LB_TO_KG = 0.45359237;

/** RFC 4180 CSV with the delimiter detected from the header (`,` or `;`). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const delim = (firstLine.match(/;/g) ?? []).length > (firstLine.match(/,/g) ?? []).length ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v !== "")) rows.push(row);
  return rows;
}

const num = (v: string | undefined): number => {
  const n = Number(String(v ?? "").trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** "2024-01-15 08:30:00", "2024-01-15T08:30" or Hevy's "15 Jan 2024, 08:30" → local ISO. */
export function parseCsvDateTime(raw: string): string | null {
  const t = raw.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${(m[4] ?? "00").padStart(2, "0")}:${m[5] ?? "00"}:${m[6] ?? "00"}`;
  m = t.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4}),? (\d{1,2}):(\d{2})/);
  if (m && MONTHS[m[2]!.toLowerCase()]) {
    const mo = String(MONTHS[m[2]!.toLowerCase()]).padStart(2, "0");
    return `${m[3]}-${mo}-${m[1]!.padStart(2, "0")}T${m[4]!.padStart(2, "0")}:${m[5]}:00`;
  }
  return null;
}

/** Strong's duration: "1h 5m", "45m", "3600" (seconds) → minutes. */
function durationMinutes(raw: string): number {
  const t = raw.trim();
  if (/^\d+$/.test(t)) return Math.round(Number(t) / 60);
  const h = Number(t.match(/(\d+)\s*h/)?.[1] ?? 0);
  const min = Number(t.match(/(\d+)\s*m(?!s)/)?.[1] ?? 0);
  return h * 60 + min;
}

function addMinutes(iso: string, minutes: number): string {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() + minutes);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function kindOf(raw: string): SetKind | undefined {
  const t = raw.trim().toLowerCase();
  if (t === "w" || t === "warmup" || t === "warm up") return "warmup";
  if (t === "f" || t === "failure") return "failure";
  if (t === "d" || t === "dropset" || t === "drop") return "drop";
  return undefined;
}

/**
 * Reads a Strong or Hevy export. Weights are converted to kg: Hevy says its unit in the header
 * (`weight_kg` / `weight_lbs`); Strong does not, so `strongUnit` says what the user exported in.
 */
export function parseWorkoutCsv(text: string, strongUnit: "kg" | "lb" = "kg"): ParsedWorkoutCsv {
  const rows = parseCsv(text);
  if (rows.length === 0) throw new Error("El archivo está vacío.");
  const head = rows[0]!.map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
  const isHevy = head.includes("exercise_title") && head.includes("start_time");
  const isStrong = head.includes("exercise name") && head.includes("date");
  if (!isHevy && !isStrong) {
    throw new Error("No reconozco el archivo: exporta el CSV desde Strong (Ajustes → Exportar datos) o desde Hevy (Ajustes → Exportar datos).");
  }
  const c = isHevy
    ? {
        date: col("start_time"), end: col("end_time"), workout: col("title"), exercise: col("exercise_title"),
        kind: col("set_type"), weight: col("weight_kg", "weight_lbs"), reps: col("reps"),
        km: col("distance_km", "distance_miles"), secs: col("duration_seconds"), rpe: col("rpe"),
        notes: col("exercise_notes"), duration: -1,
      }
    : {
        date: col("date"), end: -1, workout: col("workout name"), exercise: col("exercise name"),
        kind: col("set order"), weight: col("weight"), reps: col("reps"), km: col("distance"),
        secs: col("seconds"), rpe: col("rpe"), notes: col("notes"), duration: col("duration"),
      };
  const weightFactor = isHevy
    ? head.includes("weight_lbs") && !head.includes("weight_kg") ? LB_TO_KG : 1
    : head.includes("weight unit") ? 0 : strongUnit === "lb" ? LB_TO_KG : 1;
  const unitCol = head.indexOf("weight unit");
  const distFactor = isHevy && head.includes("distance_miles") && !head.includes("distance_km") ? 1.609344 : 1;

  const byWorkout = new Map<string, { w: ImportedWorkout; byName: Map<string, ImportedExercise> }>();
  let skippedRows = 0;
  for (const r of rows.slice(1)) {
    const start = parseCsvDateTime(r[c.date] ?? "");
    const name = (r[c.exercise] ?? "").trim();
    if (!start || !name) {
      skippedRows++;
      continue;
    }
    const key = `${start}|${(r[c.workout] ?? "").trim()}`;
    let entry = byWorkout.get(key);
    if (!entry) {
      const endIso = c.end >= 0 ? parseCsvDateTime(r[c.end] ?? "") : null;
      const minutes = c.duration >= 0 ? durationMinutes(r[c.duration] ?? "") : 0;
      entry = {
        w: { date: start.slice(0, 10), start, end: endIso ?? (minutes > 0 ? addMinutes(start, minutes) : null), exercises: [] },
        byName: new Map(),
      };
      byWorkout.set(key, entry);
    }
    let ex = entry.byName.get(name);
    if (!ex) {
      ex = { name, sets: [], notes: "" };
      entry.byName.set(name, ex);
      entry.w.exercises.push(ex);
    }
    const factor = weightFactor === 0 ? ((r[unitCol] ?? "").trim().toLowerCase().startsWith("lb") ? LB_TO_KG : 1) : weightFactor;
    const set: Record<string, unknown> = {
      weight: Math.round(num(r[c.weight]) * factor * 100) / 100,
      reps: Math.trunc(num(r[c.reps])),
      kind: kindOf(r[c.kind] ?? ""),
      rpe: r[c.rpe],
      duration_sec: num(r[c.secs]),
      distance_km: num(r[c.km]) * distFactor,
    };
    const clean = sanitizeSets([set]);
    if (clean.length) ex.sets.push(clean[0]!);
    const note = (r[c.notes] ?? "").trim();
    if (note && !ex.notes.includes(note)) ex.notes = ex.notes ? `${ex.notes} · ${note}` : note;
  }
  const workouts = [...byWorkout.values()].map((e) => e.w).sort((a, b) => (a.start ?? a.date).localeCompare(b.start ?? b.date));
  return { source: isHevy ? "hevy" : "strong", workouts, skippedRows };
}
