/**
 * Shared data types for NoteVault's Atomic Learning System (System 3).
 * Shared between renderer (`src/components`, `src/store`, `src/lib/bridge`) and core (`src/core/atomic`).
 */

export type LearningSystem = "note_canvas" | "atomic";

export type AtomicGateState = "locked" | "unlocked" | "mastered";

/** Mastery requires an exact 100/100 score on every exercise in an Atom/Phase. */
export const ATOMIC_MASTERY_SCORE = 100;

export interface AtomicExerciseStatus {
  rel: string;
  noteId: string;
  title: string;
  mode: string;
  discipline: string;
  difficulty: number;
  bestScore: number | null;
  mastered: boolean;
  attempts: number;
  unresolvedErrors: number;
}

export interface RawAtomicExercise {
  rel: string;
  noteId: string;
  title: string;
  mode: string;
  discipline: string;
  difficulty: number;
}

export interface AtomicAttemptEntry {
  exerciseTitle: string;
  noteId: string;
  at: string;
  score: number;
  verdict: string;
  seconds: number;
  errorsCount: number;
}

export interface RawAtomicUnit {
  id: string;
  order: number;
  title: string;
  folder: string;
  atomFile: string;
  phaseId: string;
  area: string;
  space: string;
  language: string;
  concept: string;
  exampleCode: string;
  exampleLang: string;
  exampleOutput: string;
  exampleExplanation: string;
  pitfall: string;
  prerequisites: string[];
  exercises: RawAtomicExercise[];
  totalSeconds?: number;
  totalAttempts?: number;
  passedAttempts?: number;
  failedAttempts?: number;
  recentAttempts?: AtomicAttemptEntry[];
  /** True when this unit is an error-remediation sub-branch (e.g. 1.1, 1.2) inside a parent atom. */
  isRemediation?: boolean;
  /** Error IDs from StudyErrorManager targeted by this remediation sub-branch. */
  sourceErrorIds?: string[];
  /** Vault-relative folder of the parent atom (only set on remediation sub-branches). */
  parentAtomFolder?: string;
  /** Generated error-remediation sub-branches (N.1, N.2, ...) attached to this node. */
  remediations?: AtomicUnit[];
  /** Unresolved errors specifically belonging to exercises in this node. */
  nodeErrors?: AtomicErrorSummary[];
  /** True when this unit is a Level-2 Purple Mastery contextual challenge inside a parent atom. */
  isMasteryChallenge?: boolean;
  /** Optional Level-2 Purple Mastery challenge unit (`<AtomFolder>/_mastery/`) attached to this node. */
  masteryUnit?: AtomicUnit | null;
  /** True when the Atom's Level-2 Purple Mastery challenge has been mastered at 100/100. */
  purpleMastered?: boolean;
  /** Spaced-repetition active review schedule computed from attempt history (3, 7, 14, 30, 60, 120d ladder). */
  review?: AtomicReviewInfo | null;
}

export interface AtomicUnit extends Omit<RawAtomicUnit, "exercises"> {
  exercises: AtomicExerciseStatus[];
  gate: AtomicGateState;
  masteredCount: number;
  totalExercises: number;
  unresolvedErrors: number;
}

export interface RawAtomicPhase {
  id: string;
  order: number;
  title: string;
  folder: string;
  area: string;
  space: string;
  atoms: RawAtomicUnit[];
}

export interface AtomicPhase extends Omit<RawAtomicPhase, "atoms"> {
  atoms: AtomicUnit[];
  gate: AtomicGateState;
  masteredAtoms: number;
  totalAtoms: number;
  unresolvedErrors: number;
}

export interface AtomicAreaTrack {
  space: string;
  area: string;
  phases: AtomicPhase[];
  totalAtoms: number;
  masteredAtoms: number;
  unresolvedErrors: number;
}

export interface AtomicErrorSummary {
  id: string;
  subject: string;
  category: string;
  anchor: string;
  description: string;
  repeatCount: number;
  exerciseNoteId: string;
  lastSeen: string;
}

export interface AtomicReviewInfo {
  status: "fresh" | "due_soon" | "overdue";
  nextReviewDate: string;
  daysUntilDue: number;
  level: number;
}

export interface AtomicAchievement {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  progress: string;
}

export interface AtomicGamificationStats {
  streakDays: number;
  streakFreezes: number;
  activeToday: boolean;
  dailyXp: number;
  dailyGoalXp: number;
  dailyGoalPct: number;
  weeklyActiveDays: number;
  weeklyXp: number;
  weeklyGoalXp: number;
  totalXp: number;
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  levelPct: number;
  masteredAtoms: number;
  purpleMasteredAtoms: number;
  masteredRemediations: number;
  achievements: AtomicAchievement[];
}

export interface AtomicScanResult {
  areas: AtomicAreaTrack[];
  unresolvedErrors: AtomicErrorSummary[];
  gamification?: AtomicGamificationStats;
}

export interface AtomicAutoEngineStatus {
  ready: boolean;
  reason: string;
  label: string;
}

export interface AtomicAutoJob {
  id: string;
  total: number;
  finished: number;
  current: string;
  done: boolean;
  cancelled: boolean;
  error: string;
  log: string[];
  created: string[];
  failed: Array<{ title: string; reason: string }>;
  skipped: number;
}
