import { MentorCalendarSource } from "../core/mentor/mentorCalendarSource.js";
import type { AppState } from "./appState.js";
import { atomicApi } from "./modules/atomic.js";
import { mentorApi } from "./modules/mentor.js";
import { mentorAreasOverviewApi } from "./modules/mentorAreasOverview.js";
import type { Registry } from "./registry.js";

export interface MentorProvider {
  calendar(root: string): MentorCalendarSource;
  /** `_shutdown_*` stop what is running; they resolve when nothing is left that could write. */
  methods(app: AppState): Registry;
}

export const mentorProvider: MentorProvider = {
  calendar: (root) => new MentorCalendarSource(root),
  methods: (app) => ({ ...mentorApi(app), ...mentorAreasOverviewApi(app), ...atomicApi(app) }),
};
