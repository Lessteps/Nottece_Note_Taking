import { ExerciseManager } from "../core/exerciseManager.js";
import { LibraryStore } from "../core/libraryStore.js";
import type { AppState } from "./appState.js";
import { exerciseApi } from "./modules/exercise.js";
import { exerciseCoachApi } from "./modules/exerciseCoach.js";
import { exerciseReadinessApi } from "./modules/exerciseReadiness.js";
import type { Registry } from "./registry.js";
import { exerciseSkill } from "./skills/exercise.js";

export interface ExerciseProvider {
  open(root: string): { exercise: ExerciseManager; library: LibraryStore };
  methods(app: AppState): Registry;
}

export const exerciseProvider: ExerciseProvider = {
  open: (root) => ({ exercise: new ExerciseManager(root), library: new LibraryStore(root) }),
  methods: (app) => ({ ...exerciseApi(app), ...exerciseCoachApi(app), ...exerciseReadinessApi(app), _assistant_skill_ejercicio: () => exerciseSkill(app) }),
};
