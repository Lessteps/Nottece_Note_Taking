// Every public API function is collected here for the IPC handler. Each module
// contributes a map of snake_case method names -> functions bound to a shared
// AppState, mirroring the mixins on the Python NoteVaultApi. Batch 9 fills this
// in module by module.

import { collectSkills } from "../core/assistantSkill.js";
import { AppConfig } from "./appConfig.js";
import { AppState, type AppStateOptions } from "./appState.js";
import { wrapRegistryForMentorTesting } from "./mentorTestingGuard.js";
import { appApi } from "./modules/app.js";
import { assistantApi } from "./modules/assistant.js";
import { calendarApi } from "./modules/calendar.js";
import { canvasApi } from "./modules/canvas.js";
import { chatActionsApi } from "./modules/chatActions.js";
import { codeDebugApi } from "./modules/codeDebug.js";
import { conversationsApi } from "./modules/conversations.js";
import { englishVocabularyApi } from "./modules/englishVocabulary.js";
import type { ExerciseProvider } from "./exerciseProvider.js";
import { filesApi } from "./modules/files.js";
import type { FinanceProvider } from "./financeProvider.js";
import type { GoalsProvider } from "./goalsProvider.js";
import type { HabitsProvider } from "./habitsProvider.js";
import type { MentorProvider } from "./mentorProvider.js";
import { homeApi } from "./modules/home.js";
import { ladderApi } from "./modules/ladder.js";
import { mediaApi } from "./modules/media.js";
import { skillsManagerApi } from "./modules/skillsManager.js";
import { skillGymApi } from "./modules/skillGym.js";
import { notesApi } from "./modules/notes.js";
import { notesExtrasApi } from "./modules/notes_extras.js";
import { optionalModulesApi } from "./modules/optionalModules.js";
import type { NutritionProvider } from "./nutritionProvider.js";
import { ppApi } from "./modules/pp.js";
import { practiceApi } from "./modules/practice.js";
import type { ProjectsProvider } from "./projectsProvider.js";
import type { PlayerProvider } from "./playerProvider.js";
import type { TasksProvider } from "./tasksProvider.js";
import type { NotesProvider } from "./notesProvider.js";
import type { WebProvider } from "./webProvider.js";
import { endTask } from "./webTask.js";
import { studyApi, setWarmApp, warmStudyIndex } from "./modules/study.js";
import { studySpaceApi } from "./modules/studySpace.js";
import { topicRegenerateApi } from "./modules/topicRegenerate.js";
import { topicRegenerateHandoffApi } from "./modules/topicRegenerateHandoff.js";
import { curriculumCoverageApi } from "./modules/curriculumCoverage.js";
import { curriculumAutoApi } from "./modules/curriculumAuto.js";
import { curriculumHandoffApi } from "./modules/curriculumHandoff.js";
import { vaultsApi } from "./modules/vaults.js";
import { appSkill } from "./skills/app.js";
import { calendarSkill } from "./skills/calendar.js";
import { vocabularySkill } from "./skills/vocabulary.js";

export type Method = (...args: any[]) => unknown;
export type Registry = Record<string, Method>;

/** Assemble every module's methods against one shared AppState. */
export function buildRegistry(app: AppState, includeOptional = true): Registry {
  const registry = wrapRegistryForMentorTesting({
    ...appApi(app),
    ...assistantApi(app),
    ...chatActionsApi(app),
    ...(includeOptional ? app.tasksProvider?.methods(app) : {}),
    ...(includeOptional ? app.notesProvider?.methods(app) : {}),
    // What the chat can do without any module; each module brings its own.
    _assistant_skill_calendario: () => calendarSkill(app),
    _assistant_skill_app: () => appSkill(app),
    _assistant_skill_vocabulario: () => vocabularySkill(app),
    ...conversationsApi(app),
    ...homeApi(app),
    ...filesApi(app),
    ...englishVocabularyApi(app),
    ...(includeOptional ? app.playerProvider?.methods(app) : {}),
    ...codeDebugApi(app),
    ...ppApi(app),
    ...notesExtrasApi(app),
    ...optionalModulesApi(app),
    ...vaultsApi(app),
    ...(includeOptional ? app.webProvider?.methods(app) : {}),
    ...(includeOptional ? app.habitsProvider?.methods(app) : {}),
    ...(includeOptional ? app.exerciseProvider?.methods(app) : {}),
    ...(includeOptional ? app.financeProvider?.methods(app) : {}),
    ...(includeOptional ? app.nutritionProvider?.methods(app) : {}),
    ...(includeOptional ? app.goalsProvider?.methods(app) : {}),
    ...(includeOptional ? app.mentorProvider?.methods(app) : {}),
    ...skillsManagerApi(app),
    ...skillGymApi(app),
    ...(includeOptional ? app.projectsProvider?.methods(app) : {}),
    ...calendarApi(app),
    ...studyApi(app),
    ...studySpaceApi(app),
    ...topicRegenerateApi(app),
    ...topicRegenerateHandoffApi(app),
    ...curriculumCoverageApi(app),
    ...curriculumHandoffApi(app),
    ...curriculumAutoApi(app),
    ...practiceApi(app),
    ...ladderApi(app),
    ...canvasApi(app),
    ...mediaApi(app),
    ...notesApi(app),
    // Antigravity: add `...<m>Api(app),` here as each module lands.
  });
  app.skills = () => collectSkills(registry);
  return registry;
}

let appState: AppState | null = null;
let current: Registry = {};
let live: Registry = {};
let exerciseMethods: Registry = {};
let financeMethods: Registry = {};
let nutritionMethods: Registry = {};
let goalsMethods: Registry = {};
let habitsMethods: Registry = {};
let mentorMethods: Registry = {};
let projectsMethods: Registry = {};
let tasksMethods: Registry = {};
let notesMethods: Registry = {};
let playerMethods: Registry = {};
let webMethods: Registry = {};

/** Create the AppState for the active vault and build the registry. Called once
 * from the Electron main process on startup. */
export function initRegistry(vaultPath?: string, options?: AppStateOptions): AppState {
  appState = new AppState(vaultPath ?? AppConfig.get_active_vault(), options);
  current = buildRegistry(appState, false);
  appState.skills = () => collectSkills(live);
  setRuntimeExercise(appState.exerciseProvider);
  setRuntimeFinance(appState.financeProvider);
  setRuntimeNutrition(appState.nutritionProvider);
  setRuntimeGoals(appState.goalsProvider);
  setRuntimeHabits(appState.habitsProvider);
  void setRuntimeMentor(appState.mentorProvider);
  setRuntimeProjects(appState.projectsProvider);
  setRuntimeTasks(appState.tasksProvider);
  setRuntimeNotes(appState.notesProvider);
  setRuntimePlayer(appState.playerProvider);
  setRuntimeWeb(appState.webProvider);
  // The study module warms its cache off-thread at startup (see warmStudyIndex).
  setWarmApp(appState);
  return appState;
}

/** Read the vault into the study cache in the background. Called once on startup. */
export { warmStudyIndex };

/** The live registry used by the IPC handler. */
export function getRegistry(): Registry {
  return live;
}

export function setRuntimeExercise(provider: ExerciseProvider | null): void {
  if (!appState) throw new Error("AppState no inicializado.");
  const methods = provider?.methods(appState) ?? {};
  exerciseMethods._shutdown_media?.();
  exerciseMethods._shutdown_exercise_coach?.();
  appState.setExerciseProvider(provider);
  exerciseMethods = methods;
  updateLiveRegistry();
}

export function setRuntimeFinance(provider: FinanceProvider | null): void {
  if (!appState) throw new Error("AppState no inicializado.");
  const methods = provider?.methods(appState) ?? {};
  financeMethods._shutdown_finance_coach?.();
  financeMethods._shutdown_finance_receipt_capture?.();
  appState.setFinanceProvider(provider);
  financeMethods = methods;
  updateLiveRegistry();
}

export function shutdownModuleBackgroundTasks(): void {
  exerciseMethods._shutdown_exercise_coach?.();
  nutritionMethods._shutdown_nutrition_coach?.();
  financeMethods._shutdown_finance_coach?.();
  financeMethods._shutdown_finance_receipt_capture?.();
}

export function setRuntimeNutrition(provider: NutritionProvider | null): void {
  if (!appState) throw new Error("AppState no inicializado.");
  const methods = provider?.methods(appState) ?? {};
  nutritionMethods._shutdown_nutrition_coach?.();
  appState.setNutritionProvider(provider);
  nutritionMethods = methods;
  updateLiveRegistry();
}

export function setRuntimeGoals(provider: GoalsProvider | null): void {
  if (!appState) throw new Error("AppState no inicializado.");
  goalsMethods = provider?.methods(appState) ?? {};
  appState.setGoalsProvider(provider);
  updateLiveRegistry();
}

export function setRuntimeHabits(provider: HabitsProvider | null): void {
  if (!appState) throw new Error("AppState no inicializado.");
  habitsMethods = provider?.methods(appState) ?? {};
  appState.setHabitsProvider(provider);
  updateLiveRegistry();
}

/** Without it, resolves when what was running has stopped: nothing writes the plans after that. */
export async function setRuntimeMentor(provider: MentorProvider | null): Promise<void> {
  if (!appState) throw new Error("AppState no inicializado.");
  const previous = mentorMethods;
  mentorMethods = provider?.methods(appState) ?? {};
  appState.setMentorProvider(provider);
  updateLiveRegistry();
  await Promise.all([previous._shutdown_mentor?.(), previous._shutdown_mentor_execution?.(), previous._shutdown_atomic?.()]);
}

export function setRuntimeProjects(provider: ProjectsProvider | null): void {
  if (!appState) throw new Error("AppState no inicializado.");
  projectsMethods = provider?.methods(appState) ?? {};
  appState.setProjectsProvider(provider);
  updateLiveRegistry();
}

export function setRuntimeTasks(provider: TasksProvider | null): void {
  if (!appState) throw new Error("AppState no inicializado.");
  tasksMethods = provider?.methods(appState) ?? {};
  appState.setTasksProvider(provider);
  updateLiveRegistry();
}

export function setRuntimeNotes(provider: NotesProvider | null): void {
  if (!appState) throw new Error("AppState no inicializado.");
  notesMethods = provider?.methods(appState) ?? {};
  appState.notesProvider = provider;
  updateLiveRegistry();
}

export function setRuntimePlayer(provider: PlayerProvider | null): void {
  if (!appState) throw new Error("AppState no inicializado.");
  const methods = provider?.methods(appState) ?? {};
  playerMethods._shutdown_player_media?.();
  appState.playerProvider = provider;
  playerMethods = methods;
  updateLiveRegistry();
}

export function setRuntimeWeb(provider: WebProvider | null): void {
  if (!appState) throw new Error("AppState no inicializado.");
  webMethods = provider?.methods(appState) ?? {};
  appState.webProvider = provider;
  if (!provider) endTask(appState);
  updateLiveRegistry();
}

/** The dictation brings no methods of the vault: the interface only needs to know whether it can be used. */
export function setRuntimeDictation(available: boolean): void {
  if (!appState) throw new Error("AppState no inicializado.");
  appState.dictation = available;
}

function updateLiveRegistry(): void {
  // The tasks and the notes go first: it is the order in which the chat offers what it can do.
  live = wrapRegistryForMentorTesting({ ...tasksMethods, ...notesMethods, ...current, ...exerciseMethods, ...financeMethods, ...nutritionMethods, ...goalsMethods, ...habitsMethods, ...mentorMethods, ...projectsMethods, ...playerMethods, ...webMethods });
}

/** Own methods only: `constructor`, `toString`, `__proto__`… must never resolve to inherited functions. */
export function lookupMethod(registry: Registry, name: unknown): Method | undefined {
  return typeof name === "string" && Object.hasOwn(registry, name) ? registry[name] : undefined;
}

export function getAppState(): AppState | null {
  return appState;
}
