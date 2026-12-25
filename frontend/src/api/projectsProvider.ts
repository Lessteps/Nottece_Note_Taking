import { ProjectCalendarSource, ProjectManager } from "../core/projectManager.js";
import { AppConfig } from "./appConfig.js";
import type { AppState } from "./appState.js";
import { projectFoldersApi } from "./modules/projectFolders.js";
import { projectsApi } from "./modules/projects.js";
import type { Registry } from "./registry.js";
import { projectsSkill } from "./skills/projects.js";

export interface ProjectsProvider {
  open(root: string): { manager: ProjectManager; calendar: ProjectCalendarSource };
  methods(app: AppState): Registry;
  panels(app: AppState): Array<Record<string, any>>;
}

export const projectsProvider: ProjectsProvider = {
  open(root) {
    const manager = new ProjectManager(root, () => AppConfig.device_id());
    return { manager, calendar: new ProjectCalendarSource(manager) };
  },
  methods: (app) => ({ ...projectsApi(app), ...projectFoldersApi(app), _assistant_skill_proyectos: () => projectsSkill(app) }),
  panels(app) {
    const api = projectsApi(app);
    return api.projects_list()
      .filter((project) => project.status === "En curso" || project.status === "Planeado")
      .map((project) => {
        const { issues } = api.projects_get(String(project.id));
        return { ...project, issues: issues.filter((issue) => !issue.done).slice(0, 40) };
      });
  },
};
