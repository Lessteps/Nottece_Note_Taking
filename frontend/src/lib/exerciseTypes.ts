// Tipos compartidos entre Main (src/core/ y src/api/) y Renderer (src/store/ y src/components/)
// para el módulo de ejercicio, en un fichero aparte y sin imports a propósito (ver libraryTypes.ts).

export type ExerciseGoal =
  | "hipertrofia"
  | "fuerza"
  | "definicion"
  | "resistencia"
  | "salud"
  | "otro";

export type ExerciseGender = "hombre" | "mujer" | "otro" | "";

export interface WeightRecord {
  date: string; // ISO YYYY-MM-DD
  weight: number; // in kg (e.g. 74.5)
}

/** Body measurements of a day, in cm (body fat in %). Every field is optional. */
export const MEASUREMENT_FIELDS = ["waist", "chest", "arm", "thigh", "hips", "neck", "body_fat"] as const;
export type MeasurementField = (typeof MEASUREMENT_FIELDS)[number];

export const MEASUREMENT_LABELS: Record<MeasurementField, string> = {
  waist: "Cintura",
  chest: "Pecho",
  arm: "Brazo",
  thigh: "Muslo",
  hips: "Cadera",
  neck: "Cuello",
  body_fat: "% grasa",
};

export type MeasurementRecord = { date: string } & Partial<Record<MeasurementField, number>>;

/** A progress photo: the file lives in `ejercicio/fotos/`. */
export interface ProgressPhoto {
  date: string;
  file: string;
}

export interface BodyProfile {
  goal: ExerciseGoal;
  goal_note: string;
  weight_history: WeightRecord[];
  measurements?: MeasurementRecord[];
  photos?: ProgressPhoto[];
  /** Desktop reminders on training days and when the streak is at risk; on unless set to false. */
  reminders?: boolean;
  health_limitations?: string;
  gender?: ExerciseGender;
  age?: number | null;
  updated_at?: string;
}

export const DEFAULT_BODY_PROFILE: BodyProfile = {
  goal: "salud",
  goal_note: "",
  weight_history: [],
  measurements: [],
  photos: [],
  reminders: true,
  health_limitations: "",
  gender: "",
  age: null,
};

/** One workout of a day: ISO start and, once finished, end. */
export interface WorkoutSession {
  start: string;
  end: string | null;
  /** The routine started that day, when it was not the weekday's own. */
  routine?: string;
}

/** The morning check-in, plus the session plan you chose if you overrode the suggested one. */
export interface DayCheckIn {
  sleep_h: number;
  energy: number;
  soreness: number;
  plan?: "full" | "reduced" | "express" | "push";
}

/** A missed session moved to another day (and, optionally, an hour on it). */
export interface ExerciseMove {
  from: string;
  to: string;
  start: string | null;
}

/** A named workout (Push, Pull, Legs…) that can be started on any day. */
export interface Routine {
  id: string;
  name: string;
  /** Routine exercise ids, in the order they are done. */
  exercise_ids: string[];
}

/**
 * A set that beat every earlier session of the same movement: the best estimated 1RM ("e1rm"),
 * or the most weight for that exact rep count ("reps"). `previous` is what it beat, in the same unit.
 */
export interface SetRecord {
  kind: "e1rm" | "reps";
  id: string;
  name: string;
  weight: number;
  reps: number;
  e1rm: number;
  previous: number;
}

/** What a day's workout added up to. */
export interface WorkoutSummary {
  exercises: number;
  /** Working sets (warm-ups aside). */
  sets: number;
  volume: number;
  /** Null while the session is open or when there is none. */
  duration_min: number | null;
  records: SetRecord[];
  /** Cardio done that day: minutes and km (0 when none). */
  cardio_min?: number;
  cardio_km?: number;
}

export interface WorkoutSessionState {
  session: WorkoutSession | null;
  summary: WorkoutSummary;
}

/** When an exercise shows in the calendar, by exercise id. */
export interface ExerciseScheduleEntry {
  time?: string;
  end_time?: string;
  duration_min?: number;
  rest_min?: number;
  start_date?: string | null;
  end_date?: string | null;
  in_calendar?: boolean;
}
export type ExerciseSchedules = Record<string, ExerciseScheduleEntry>;
