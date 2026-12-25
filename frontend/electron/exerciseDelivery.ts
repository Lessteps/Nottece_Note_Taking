import type { ExerciseProvider } from "../src/api/exerciseProvider";
import type { FinanceProvider } from "../src/api/financeProvider";
import type { GoalsProvider } from "../src/api/goalsProvider";
import type { HabitsProvider } from "../src/api/habitsProvider";
import type { MentorProvider } from "../src/api/mentorProvider";
import type { NutritionProvider } from "../src/api/nutritionProvider";
import type { ProjectsProvider } from "../src/api/projectsProvider";
import type { TasksProvider } from "../src/api/tasksProvider";
import type { NotesProvider } from "../src/api/notesProvider";
import type { PlayerProvider } from "../src/api/playerProvider";
import type { WebProvider } from "../src/api/webProvider";
import { setRuntimeExercise, setRuntimeFinance, setRuntimeGoals, setRuntimeHabits, setRuntimeMentor, setRuntimeNotes, setRuntimeNutrition, setRuntimeProjects, setRuntimePlayer, setRuntimeTasks, setRuntimeWeb } from "../src/api/registry";
import { officialModuleName, type OfficialModuleId } from "../src/lib/moduleCatalog";
import { browserManager } from "./browserManager";
import { dictationDelivery } from "./dictation";
import { createModuleDelivery } from "./moduleDelivery";

const rendererAsset = (key: string) => /^assets\/[A-Za-z0-9_-]+\.(?:js|css)$/.test(key);
const hasMethods = (value: unknown, methods: string[]): boolean =>
  typeof value === "object" && value !== null && methods.every((method) => typeof (value as Record<string, unknown>)[method] === "function");

export const exerciseDelivery = createModuleDelivery({
  id: "ejercicio", title: officialModuleName("ejercicio"), manifestName: "exercise-catalog.json", exportName: "exerciseProvider",
  activate: setRuntimeExercise,
  valid: (value): value is ExerciseProvider => hasMethods(value, ["open", "methods"]),
  acceptsAsset: (key) => rendererAsset(key) || /^workout-guide-assets\/[a-z0-9-]+\/frame-[123]\.png$/.test(key),
});

export const financeDelivery = createModuleDelivery({
  id: "finanzas", title: officialModuleName("finanzas"), manifestName: "finance-catalog.json", exportName: "financeProvider",
  activate: setRuntimeFinance,
  valid: (value): value is FinanceProvider => hasMethods(value, ["open", "methods", "overview"]),
  acceptsAsset: rendererAsset,
});

export const nutritionDelivery = createModuleDelivery({
  id: "alimentacion", title: officialModuleName("alimentacion"), manifestName: "nutrition-catalog.json", exportName: "nutritionProvider",
  activate: setRuntimeNutrition,
  valid: (value): value is NutritionProvider => hasMethods(value, ["open", "methods"]),
  acceptsAsset: rendererAsset,
});

const projectsDelivery = createModuleDelivery({
  id: "proyectos", title: officialModuleName("proyectos"), manifestName: "projects-catalog.json", exportName: "projectsProvider",
  activate: setRuntimeProjects,
  valid: (value): value is ProjectsProvider => hasMethods(value, ["open", "methods", "panels"]),
  acceptsAsset: rendererAsset,
});

const goalsDelivery = createModuleDelivery({
  id: "metas", title: officialModuleName("metas"), manifestName: "goals-catalog.json", exportName: "goalsProvider",
  activate: setRuntimeGoals,
  valid: (value): value is GoalsProvider => hasMethods(value, ["open", "methods", "panels"]),
  acceptsAsset: rendererAsset,
});

const habitsDelivery = createModuleDelivery({
  id: "habits", title: officialModuleName("habits"), manifestName: "habits-catalog.json", exportName: "habitsProvider",
  activate: setRuntimeHabits,
  valid: (value): value is HabitsProvider => hasMethods(value, ["open", "methods"]),
  acceptsAsset: rendererAsset,
});

const mentorDelivery = createModuleDelivery({
  id: "mentor", title: officialModuleName("mentor"), manifestName: "mentor-catalog.json", exportName: "mentorProvider",
  activate: setRuntimeMentor,
  valid: (value): value is MentorProvider => hasMethods(value, ["calendar", "methods"]),
  // The database of the SQL exercises.
  acceptsAsset: (key) => rendererAsset(key) || /^assets\/[A-Za-z0-9_-]+\.(?:wasm|data)$/.test(key),
});

const notesDelivery = createModuleDelivery({
  id: "notas", title: officialModuleName("notas"), manifestName: "notes-catalog.json", exportName: "notesProvider",
  activate: setRuntimeNotes,
  valid: (value): value is NotesProvider => hasMethods(value, ["methods"]),
  acceptsAsset: rendererAsset,
});

const tasksDelivery = createModuleDelivery({
  id: "tareas", title: officialModuleName("tareas"), manifestName: "tasks-catalog.json", exportName: "tasksProvider",
  activate: setRuntimeTasks,
  valid: (value): value is TasksProvider => hasMethods(value, ["open", "methods"]),
  acceptsAsset: rendererAsset,
});

const playerDelivery = createModuleDelivery({
  id: "player", title: officialModuleName("player"), manifestName: "player-catalog.json", exportName: "playerProvider",
  activate: setRuntimePlayer,
  valid: (value): value is PlayerProvider => hasMethods(value, ["methods"]),
  acceptsAsset: rendererAsset,
});

const webDelivery = createModuleDelivery({
  id: "web", title: officialModuleName("web"), manifestName: "web-catalog.json", exportName: "webProvider",
  activate: (provider: WebProvider | null) => {
    setRuntimeWeb(provider);
    if (!provider) browserManager.destroy(); // no page stays open behind
  },
  valid: (value): value is WebProvider => hasMethods(value, ["methods"]),
  acceptsAsset: rendererAsset,
});

export const officialDeliveries = {
  ejercicio: exerciseDelivery,
  finanzas: financeDelivery,
  alimentacion: nutritionDelivery,
  proyectos: projectsDelivery,
  metas: goalsDelivery,
  habits: habitsDelivery,
  notas: notesDelivery,
  tareas: tasksDelivery,
  mentor: mentorDelivery,
  player: playerDelivery,
  web: webDelivery,
  dictado: dictationDelivery,
} satisfies Record<OfficialModuleId, unknown>;
