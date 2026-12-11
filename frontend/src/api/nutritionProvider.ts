import { NutritionManager } from "../core/nutritionManager.js";
import type { AppState } from "./appState.js";
import { nutritionApi } from "./modules/nutrition.js";
import { nutritionCoachApi } from "./modules/nutritionCoach.js";
import type { Registry } from "./registry.js";

export interface NutritionProvider {
  open(root: string): NutritionManager;
  methods(app: AppState): Registry;
}

export const nutritionProvider: NutritionProvider = {
  open: (root) => new NutritionManager(root),
  methods: (app) => ({ ...nutritionApi(app), ...nutritionCoachApi(app) }),
};
