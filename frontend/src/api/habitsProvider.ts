import { HabitManager } from "../core/habitManager.js";
import type { AppState } from "./appState.js";
import { habitsApi } from "./modules/habits.js";
import type { Registry } from "./registry.js";
import { habitsSkill } from "./skills/habits.js";

export interface HabitsProvider {
  open(root: string): HabitManager;
  methods(app: AppState): Registry;
}

export const habitsProvider: HabitsProvider = {
  open: (root) => new HabitManager(root),
  methods: (app) => ({ ...habitsApi(app), _assistant_skill_habits: () => habitsSkill(app) }),
};
