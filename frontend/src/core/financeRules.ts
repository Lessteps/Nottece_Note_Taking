// Pure, browser-safe auto-categorization rule matcher (zero node:* imports).
// Shared across Quick-Add (Diario), Receipt Scanner (PDF/image), and CSV Import.

import type { FinRule } from "../lib/types.js";

/**
 * Matches `text` against `rules` using case-insensitive substring matching.
 * Filters by `movementType` when both the rule and caller specify one.
 * Returns the match with the longest pattern length (tie-break: first in list).
 */
export function matchAutoRule(
  rules: FinRule[],
  text: string,
  movementType?: string,
): FinRule | null {
  const norm = String(text || "").toLowerCase().trim();
  if (!norm || !Array.isArray(rules) || rules.length === 0) return null;

  let best: FinRule | null = null;
  let bestLen = -1;

  for (const r of rules) {
    const pattern = String(r?.pattern || "").toLowerCase().trim();
    if (!pattern) continue;
    if (r.type && movementType && r.type !== movementType) continue;
    if (!norm.includes(pattern)) continue;
    if (pattern.length > bestLen) {
      best = r;
      bestLen = pattern.length;
    }
  }

  return best;
}
