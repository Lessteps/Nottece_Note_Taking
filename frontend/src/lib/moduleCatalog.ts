import MEETING from "../api/optionalModuleCatalog.json";

// The one list of modules that can be installed: the main process, the module dialog and the notices read it from here.

export type ModuleSource = "official" | "community";

export interface CatalogModule {
  id: string;
  name: string;
  description: string;
  /** Who publishes it. Every module is official for now. */
  source: ModuleSource;
  /** It adds something to the whole app instead of a place of its own: the store shows it apart. */
  addon?: boolean;
  /** It works inside other screens and has none of its own to open. */
  noScreen?: boolean;
  /** Its package travels inside the installer: it comes installed, and coming back needs no connection. */
  included?: boolean;
}

export const OFFICIAL_MODULES = [
  { id: "ejercicio", name: "Ejercicio", description: "Rutinas, biblioteca y seguimiento.", source: "official" },
  { id: "finanzas", name: "Finanzas", description: "Movimientos, presupuestos y metas de ahorro.", source: "official" },
  { id: "alimentacion", name: "Alimentación", description: "Diario de comidas, agua y macronutrientes.", source: "official" },
  { id: "proyectos", name: "Proyectos", description: "Tableros Kanban, ciclos de trabajo, tareas y responsables.", source: "official" },
  { id: "metas", name: "Metas", description: "Objetivos con submetas, plazos y avance.", source: "official" },
  { id: "habits", name: "Hábitos", description: "Rutinas diarias con rachas y estadísticas.", source: "official" },
  { id: "notas", name: "Notas", description: "Explorador, etiquetas, grafo, plantillas y nota diaria para escribir en tu bóveda.", source: "official", included: true },
  { id: "tareas", name: "Tareas", description: "Pendientes con fecha, prioridad, repetición y recordatorios.", source: "official", included: true },
  { id: "mentor", name: "Mentor", description: "Planes de estudio con IA, agenda diaria, pomodoro y práctica guiada.", source: "official" },
  { id: "player", name: "Reproductor de inglés", description: "Reproduce podcasts y videos con transcripciones y graba tu voz.", source: "official" },
  { id: "web", name: "Navegador Web", description: "Un navegador dentro de la app, con marcadores, historial y límites diarios para los sitios que te distraen.", source: "official", addon: true },
  { id: "dictado", name: "Dictado por voz", description: "Habla en español o en inglés y tus palabras se escriben en cualquier chat de la app. Funciona sin internet y tu voz no sale de tu equipo.", source: "official", addon: true, noScreen: true },
] as const satisfies readonly CatalogModule[];

/** The meeting template: official too, but published on its own and driven by its own API. */
export const MEETING_MODULE = { id: MEETING.id, name: MEETING.name, description: MEETING.description, source: "official" } satisfies CatalogModule;

const isAddon = (m: CatalogModule): boolean => m.addon === true;

/** What the store shows, in order: the modules, and then the add-ons. */
export const STORE_MODULES: readonly CatalogModule[] = [...OFFICIAL_MODULES.filter((m) => !isAddon(m)), MEETING_MODULE, ...OFFICIAL_MODULES.filter(isAddon)];

export const isIncluded = (id: OfficialModuleId): boolean => (OFFICIAL_MODULES.find((m) => m.id === id) as CatalogModule).included === true;

/** The user stopped a download: the interface does not show it as a failure. */
export const DOWNLOAD_CANCELLED = "Descarga cancelada.";

export type OfficialModuleId = (typeof OFFICIAL_MODULES)[number]["id"];

/** The official modules that are a place of the app. */
export type OfficialPlaceId = Exclude<OfficialModuleId, "dictado">;

export const officialPlace = (id: OfficialModuleId): OfficialPlaceId | null => (id === "dictado" ? null : id);

export const officialModuleName = (id: OfficialModuleId): string => OFFICIAL_MODULES.find((m) => m.id === id)!.name;

export const isOfficialModuleId = (id: unknown): id is OfficialModuleId => OFFICIAL_MODULES.some((m) => m.id === id);

/** An official module, or the id of a community one. Its data is kept, removed and restored the same way. */
export type ModuleDataId = OfficialModuleId | (string & {});

/** The data of a module in the open vault: what leaves if the user uninstalls with it. */
export interface ModuleDataSummary {
  /** Path of the vault it was read from. */
  vault: string;
  items: { path: string; files: number; bytes: number }[];
}

/** What the user saw before accepting to remove it. */
export interface ShownModuleData {
  vault: string;
  paths: string[];
}

/** The trash of the open vault: the data of modules, which can be restored from the app, and everything else. */
export interface VaultTrash {
  vault: string;
  modules: { id: ModuleDataId; /** When it was removed: `AAAA-MM-DD HH-MM-SS`. */ stamp: string; files: number; bytes: number }[];
  other: { files: number; bytes: number };
}
