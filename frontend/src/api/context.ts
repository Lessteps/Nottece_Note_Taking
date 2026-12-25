// Ported from notevault_app/webapp/modules/context.py
//
// One set of core managers per vault, wired the way the Qt main window wired
// them, so every module (and the calendar that merges them) shares the same
// instances.

import { AreaManager } from "../core/areaManager.js";
import { ApiError } from "../core/errors.js";
import type { ExerciseManager } from "../core/exerciseManager.js";
import type { FinanceCalendarSource, FinanceManager } from "../core/financeManager.js";
import type { GoalManager } from "../core/goalManager.js";
import type { GoalsProvider } from "./goalsProvider.js";
import type { HabitManager } from "../core/habitManager.js";
import type { LibraryStore } from "../core/libraryStore.js";
import type { NutritionManager } from "../core/nutritionManager.js";
import type { ProjectCalendarSource, ProjectManager } from "../core/projectManager.js";
import type { MentorCalendarSource } from "../core/mentor/mentorCalendarSource.js";
import { ScheduleManager } from "../core/scheduleManager.js";
import type { TaskManager } from "../core/taskManager.js";

export class Managers {
  root: string;
  readonly habitsIntegration: HabitManager | null;
  readonly exerciseIntegration: ExerciseManager | null;
  /** La biblioteca propia. Comparte vault y caché con el resto: vive aquí para
   * que dos llamadas seguidas no relean el fichero. */
  private readonly exerciseLibrary: LibraryStore | null;
  readonly tasksIntegration: TaskManager | null;
  readonly projectsIntegration: ProjectManager | null;
  areas: AreaManager;
  readonly goalsIntegration: GoalManager | null;
  readonly financeIntegration: FinanceManager | null;
  readonly nutritionIntegration: NutritionManager | null;
  schedule: ScheduleManager;

  constructor(root: string, { exercise, finance, goals, habits, mentor, nutrition, projects, tasks }: {
    exercise?: { exercise: ExerciseManager; library: LibraryStore };
    finance?: { manager: FinanceManager; calendar: FinanceCalendarSource };
    /** It needs the habits, when they are installed, and the areas of this set. */
    goals?: GoalsProvider | null;
    habits?: HabitManager;
    mentor?: MentorCalendarSource;
    nutrition?: NutritionManager;
    projects?: { manager: ProjectManager; calendar: ProjectCalendarSource };
    tasks?: TaskManager;
  } = {}) {
    this.root = root;
    this.habitsIntegration = habits ?? null;
    this.exerciseIntegration = exercise?.exercise ?? null;
    this.exerciseLibrary = exercise?.library ?? null;
    this.tasksIntegration = tasks ?? null;
    this.projectsIntegration = projects?.manager ?? null;
    this.areas = new AreaManager(root);
    const goal = goals?.open(root, this.habitsIntegration, this.areas);
    this.goalsIntegration = goal?.manager ?? null;
    this.financeIntegration = finance?.manager ?? null;
    this.nutritionIntegration = nutrition ?? null;
    this.schedule = new ScheduleManager(
      root,
      this.habitsIntegration,
      this.exerciseIntegration ?? undefined,
      this.tasksIntegration,
      this.projectsIntegration,
    );
    if (goal) this.schedule.registerSource("metas", goal.calendar);
    if (projects) this.schedule.registerSource("proyectos", projects.calendar);
    if (finance) this.schedule.registerSource("finanzas", finance.calendar);
    if (mentor) this.schedule.registerSource("mentor", mentor);
  }

  get exercise(): ExerciseManager {
    if (!this.exerciseIntegration) throw new ApiError("Ejercicio no está disponible.");
    return this.exerciseIntegration;
  }

  get library(): LibraryStore {
    if (!this.exerciseLibrary) throw new ApiError("Ejercicio no está disponible.");
    return this.exerciseLibrary;
  }

  get finances(): FinanceManager {
    if (!this.financeIntegration) throw new ApiError("Finanzas no está disponible.");
    return this.financeIntegration;
  }

  get goals(): GoalManager {
    if (!this.goalsIntegration) throw new ApiError("Metas no está disponible.");
    return this.goalsIntegration;
  }

  get habits(): HabitManager {
    if (!this.habitsIntegration) throw new ApiError("Hábitos no está disponible.");
    return this.habitsIntegration;
  }

  get tasks(): TaskManager {
    if (!this.tasksIntegration) throw new ApiError("Tareas no está disponible.");
    return this.tasksIntegration;
  }

  get projects(): ProjectManager {
    if (!this.projectsIntegration) throw new ApiError("Proyectos no está disponible.");
    return this.projectsIntegration;
  }

  get nutrition(): NutritionManager {
    if (!this.nutritionIntegration) throw new ApiError("Alimentación no está disponible.");
    return this.nutritionIntegration;
  }

  /** Forget in-memory caches that are not checked against the disk. In the
   * Python app this defended against the classic Qt app writing in between. */
  fresh(): Managers {
    this.habitsIntegration?.reload();
    const ex = this.exerciseIntegration as unknown as {
      _exercises: unknown;
      _logCache: Map<unknown, unknown>;
    } | null;
    if (ex) {
      ex._exercises = null;
      ex._logCache.clear();
    }
    this.exerciseLibrary?.invalidate();
    const goals = this.goalsIntegration as unknown as {
      _goalsCache: unknown;
      _itemsCache: Map<unknown, unknown>;
    } | null;
    if (goals) {
      goals._goalsCache = null;
      goals._itemsCache.clear();
    }
    return this;
  }
}
