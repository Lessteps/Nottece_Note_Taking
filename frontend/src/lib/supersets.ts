// Supersets and circuits: exercises of a day that share a letter are done back to back, one set
// of each, resting only after the round.

export const SUPERSET_LETTERS = ["A", "B", "C", "D"] as const;

export interface ExerciseBlock<T> {
  /** The shared letter, or null for an exercise done on its own. */
  letter: string | null;
  items: T[];
}

/**
 * The day's exercises as blocks, in order. Every exercise with a letter joins the block of the first
 * exercise with that letter; a letter used by one exercise only is not a group.
 */
export function exerciseBlocks<T extends { superset?: string }>(exercises: T[]): ExerciseBlock<T>[] {
  const count = new Map<string, number>();
  for (const e of exercises) if (e.superset) count.set(e.superset, (count.get(e.superset) ?? 0) + 1);
  const blocks: ExerciseBlock<T>[] = [];
  const byLetter = new Map<string, ExerciseBlock<T>>();
  for (const e of exercises) {
    const letter = e.superset && (count.get(e.superset) ?? 0) > 1 ? e.superset : null;
    if (!letter) {
      blocks.push({ letter: null, items: [e] });
      continue;
    }
    let block = byLetter.get(letter);
    if (!block) {
      block = { letter, items: [] };
      byLetter.set(letter, block);
      blocks.push(block);
    }
    block.items.push(e);
  }
  return blocks;
}

/** "Superserie A" for two exercises, "Circuito A" for three or more. */
export function blockLabel(block: ExerciseBlock<unknown>): string {
  return `${block.items.length >= 3 ? "Circuito" : "Superserie"} ${block.letter}`;
}
