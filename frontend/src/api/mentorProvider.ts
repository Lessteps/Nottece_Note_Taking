import { MentorCalendarSource } from "../core/mentor/mentorCalendarSource.js";
import { withAiSignal } from "../core/aiAbort.js";
import type { AppState } from "./appState.js";
import { atomicApi } from "./modules/atomic.js";
import { mentorApi } from "./modules/mentor.js";
import { mentorAreasOverviewApi } from "./modules/mentorAreasOverview.js";
import type { Method, Registry } from "./registry.js";
import { mentorSkill } from "./skills/mentor.js";

export interface MentorProvider {
  calendar(root: string): MentorCalendarSource;
  /** `_shutdown_*` stop what is running; they resolve when nothing is left that could write. */
  methods(app: AppState): Registry;
}

/** Follows every call that is not finished yet, so that removing the module stops its AI and waits for what it was writing. */
function stoppable(methods: Registry): Registry {
  const stop = new AbortController();
  const running = new Set<Promise<unknown>>();
  const follow = (method: Method): Method => (...args) => {
    const result = withAiSignal(stop.signal, () => method(...args));
    if (result instanceof Promise) {
      running.add(result);
      const done = () => { running.delete(result); };
      result.then(done, done);
    }
    return result;
  };
  return {
    ...Object.fromEntries(Object.entries(methods).map(([name, method]) => [name, name.startsWith("_") ? method : follow(method)])),
    async _shutdown_mentor() {
      methods._shutdown_mentor!();
      stop.abort();
      await Promise.race([Promise.allSettled(running), new Promise<void>((ok) => setTimeout(ok, 3000).unref())]);
    },
  };
}

export const mentorProvider: MentorProvider = {
  calendar: (root) => new MentorCalendarSource(root),
  methods: (app) => stoppable({ ...mentorApi(app), ...mentorAreasOverviewApi(app), ...atomicApi(app), _assistant_skill_mentor: () => mentorSkill(app) }),
};
