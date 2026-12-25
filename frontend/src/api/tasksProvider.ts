import { TaskManager } from "../core/taskManager.js";
import type { AppState } from "./appState.js";
import { tasksApi } from "./modules/tasks.js";
import type { Registry } from "./registry.js";
import { tasksSkill } from "./skills/tasks.js";

export interface TasksProvider {
  open(root: string): TaskManager;
  methods(app: AppState): Registry;
}

export const tasksProvider: TasksProvider = {
  open: (root) => new TaskManager(root),
  methods: (app) => ({ ...tasksApi(app), _assistant_skill_tareas: () => tasksSkill(app) }),
};
