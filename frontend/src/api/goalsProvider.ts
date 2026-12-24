import type { AreaManager } from "../core/areaManager.js";
import { GoalCalendarSource, GoalManager } from "../core/goalManager.js";
import type { HabitManager } from "../core/habitManager.js";
import type { AppState } from "./appState.js";
import { goalsApi } from "./modules/goals.js";
import type { Registry } from "./registry.js";
import { goalsSkill } from "./skills/goals.js";

export interface GoalsProvider {
  /** Goals read the habits they are linked to and the life areas, which stay in the app. Habits are null while that module is missing. */
  open(root: string, habits: HabitManager | null, areas: AreaManager): { manager: GoalManager; calendar: GoalCalendarSource };
  methods(app: AppState): Registry;
  /** The goals in progress with their sub-goals, for Mentor's read-only panel. */
  panels(app: AppState): Array<{ card: Record<string, any>; items: Array<Record<string, any>> }>;
}

export const goalsProvider: GoalsProvider = {
  open(root, habits, areas) {
    const manager = new GoalManager(root, habits, areas);
    return { manager, calendar: new GoalCalendarSource(manager) };
  },
  methods: (app) => ({ ...goalsApi(app), _assistant_skill_metas: () => goalsSkill(app) }),
  panels(app) {
    const api = goalsApi(app);
    return (api.goals_list("activas") as Array<Record<string, any>>)
      .map((card) => ({ card, items: (api.goals_get(String(card.id)) as { items: Array<Record<string, any>> }).items }));
  },
};
