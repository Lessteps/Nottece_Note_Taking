/**
 * Pure deterministic 100/100 Phase & Atom gating engine.
 * Zero AI, zero disk I/O: computes locked/unlocked/mastered states from recorded attempt scores.
 */

import {
  ATOMIC_MASTERY_SCORE,
  type AtomicExerciseStatus,
  type AtomicGateState,
  type AtomicPhase,
  type AtomicUnit,
  type RawAtomicPhase,
} from "./atomicTypes";

export interface ExerciseAttemptStats {
  bestScore: number | null;
  attempts: number;
}

export function isExerciseMastered(bestScore: number | null): boolean {
  return bestScore !== null && bestScore >= ATOMIC_MASTERY_SCORE;
}

/**
 * Evaluates all phases and atoms in strict sequential order:
 * - Every exercise in an Atom must score 100/100 (and there must be >= 1 exercise) to master the Atom.
 * - Atom N+1 unlocks only after Atom N is mastered.
 * - Phase K+1 unlocks only after every Atom in Phase K is mastered (and Phase K has >= 1 Atom).
 */
export function computeAtomicGates(
  rawPhases: readonly RawAtomicPhase[],
  statsByNoteId: ReadonlyMap<string, ExerciseAttemptStats>,
  errorsByNoteId: ReadonlyMap<string, number> = new Map(),
): AtomicPhase[] {
  const sortedPhases = [...rawPhases].sort((a, b) => a.order - b.order || a.folder.localeCompare(b.folder));
  const out: AtomicPhase[] = [];
  let prevPhaseMastered = true;

  for (const rawPhase of sortedPhases) {
    const sortedAtoms = [...rawPhase.atoms].sort((a, b) => a.order - b.order || a.folder.localeCompare(b.folder));
    const phaseUnlocked: boolean = prevPhaseMastered;
    let prevAtomMastered: boolean = phaseUnlocked;
    let phaseUnresolvedErrors = 0;
    let masteredAtoms = 0;
    const atoms: AtomicUnit[] = [];

    for (const rawAtom of sortedAtoms) {
      let atomMasteredCount = 0;
      let atomErrors = 0;
      const exercises: AtomicExerciseStatus[] = rawAtom.exercises.map((ex) => {
        const st = statsByNoteId.get(ex.noteId);
        const bestScore = st?.bestScore ?? null;
        const attempts = st?.attempts ?? 0;
        const mastered = isExerciseMastered(bestScore);
        const unresolvedErrors = errorsByNoteId.get(ex.noteId) ?? 0;
        if (mastered) atomMasteredCount += 1;
        atomErrors += unresolvedErrors;
        return {
          ...ex,
          bestScore,
          mastered,
          attempts,
          unresolvedErrors,
        };
      });

      const allExMastered = exercises.length > 0 && atomMasteredCount === exercises.length;
      const atomUnlocked = phaseUnlocked && prevAtomMastered;
      const gate: AtomicGateState = !atomUnlocked
        ? "locked"
        : allExMastered
          ? "mastered"
          : "unlocked";

      if (gate === "mastered") masteredAtoms += 1;
      phaseUnresolvedErrors += atomErrors;
      prevAtomMastered = gate === "mastered";

      atoms.push({
        ...rawAtom,
        exercises,
        gate,
        masteredCount: atomMasteredCount,
        totalExercises: exercises.length,
        unresolvedErrors: atomErrors,
      });
    }

    const phaseMastered = phaseUnlocked && atoms.length > 0 && masteredAtoms === atoms.length;
    const phaseGate: AtomicGateState = !phaseUnlocked
      ? "locked"
      : phaseMastered
        ? "mastered"
        : "unlocked";
    prevPhaseMastered = phaseGate === "mastered";

    out.push({
      ...rawPhase,
      atoms,
      gate: phaseGate,
      masteredAtoms,
      totalAtoms: atoms.length,
      unresolvedErrors: phaseUnresolvedErrors,
    });
  }

  return out;
}
