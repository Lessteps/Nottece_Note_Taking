export function parseExerciseSteps(howTo: string): string[] {
  if (!howTo || typeof howTo !== "string") return [];
  return howTo
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^\d+[\.\-\)]\s*/, ""));
}

/**
 * Resolves the 3 phase image URLs directly when `source` already holds a workout-guide slug,
 * avoiding loading the full catalog bundle just to render routine rows.
 */
export function directExerciseFramesUrls(source?: string): string[] {
  const slug = String(source || "").trim();
  if (!slug || slug.startsWith("mia-")) return [];
  return [1, 2, 3].map((i) => `workout-guide-assets/${slug}/frame-${i}.png`);
}
