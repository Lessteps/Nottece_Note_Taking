/** What the dictation engine hears: 16,000 samples per second, one channel. */
export const DICTATION_RATE = 16_000;

/** The longest piece sent to the engine: with more, it needs much more memory (1.5 GB for 30 s, 1.9 GB for 60 s). */
const MAX = 25 * DICTATION_RATE;
/** How far back from the limit a pause is looked for. */
const SEARCH = 8 * DICTATION_RATE;
const FRAME = DICTATION_RATE / 5;

/** A long recording in pieces, cut in the quietest moment so no word is split. */
export function cutAtSilence(samples: Float32Array): Float32Array[] {
  const pieces: Float32Array[] = [];
  let from = 0;
  while (samples.length - from > MAX) {
    let cut = from + MAX;
    let quietest = Infinity;
    for (let at = from + MAX - SEARCH; at + FRAME <= from + MAX; at += FRAME / 4) {
      let energy = 0;
      for (let i = at; i < at + FRAME; i++) energy += samples[i]! ** 2;
      if (energy < quietest) {
        quietest = energy;
        cut = at + FRAME / 2;
      }
    }
    pieces.push(samples.subarray(from, cut));
    from = cut;
  }
  return [...pieces, samples.subarray(from)];
}
