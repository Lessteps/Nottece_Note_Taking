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

export interface BodyProfile {
  goal: ExerciseGoal;
  goal_note: string;
  weight_history: WeightRecord[];
  health_limitations?: string;
  gender?: ExerciseGender;
  age?: number | null;
  updated_at?: string;
}

export const DEFAULT_BODY_PROFILE: BodyProfile = {
  goal: "salud",
  goal_note: "",
  weight_history: [],
  health_limitations: "",
  gender: "",
  age: null,
};

/** One workout of a day: ISO start and, once finished, end. */
export interface WorkoutSession {
  start: string;
  end: string | null;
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
