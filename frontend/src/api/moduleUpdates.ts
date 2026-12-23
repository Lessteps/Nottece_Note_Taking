/** A module whose installed package belongs to another version of the app. */
export interface UpdatableModule {
  isOutdated: () => boolean;
  /** The user cancelled its update: it is left alone until they ask for it again. */
  isPaused?: () => boolean;
  update: () => Promise<unknown>;
}

/** 15 s, 1 min, 5 min, and then every 15 min. */
const RETRY_DELAYS = [15_000, 60_000, 300_000, 900_000];

/**
 * After an app update the installed packages no longer match it. This brings each one up to date
 * without asking and, while some are missing (no connection), tries again later. It never throws:
 * the app works without them and the user's data is not touched.
 */
export async function keepModulesUpdated(modules: readonly UpdatableModule[], delays: readonly number[] = RETRY_DELAYS, attempt = 0): Promise<void> {
  let tried = false;
  for (const module of modules) {
    if (!module.isOutdated() || module.isPaused?.()) continue;
    tried = true;
    try {
      await module.update();
    } catch (error) {
      console.warn("module update pending:", error instanceof Error ? error.message : String(error));
    }
  }
  if (!modules.some((module) => module.isOutdated())) return;
  // With everything paused the wait does not grow: a manual update that fails is soon retried.
  const step = tried ? attempt : 0;
  const timer = setTimeout(() => void keepModulesUpdated(modules, delays, tried ? step + 1 : 0), delays[Math.min(step, delays.length - 1)]);
  timer.unref?.();
}
