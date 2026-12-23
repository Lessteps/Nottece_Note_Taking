import MEETING from "../api/optionalModuleCatalog.json";

// The one list of modules that can be installed: the main process, the module dialog and the notices read it from here.

export type ModuleSource = "official" | "community";

export interface CatalogModule {
  id: string;
  name: string;
  description: string;
  /** Who publishes it. Every module is official for now. */
  source: ModuleSource;
}

export const OFFICIAL_MODULES = [
  { id: "ejercicio", name: "Ejercicio", description: "Rutinas, biblioteca y seguimiento.", source: "official" },
  { id: "finanzas", name: "Finanzas", description: "Movimientos, presupuestos y metas de ahorro.", source: "official" },
  { id: "alimentacion", name: "Alimentación", description: "Diario de comidas, agua y macronutrientes.", source: "official" },
  { id: "proyectos", name: "Proyectos", description: "Tableros Kanban, incidencias y vencimientos.", source: "official" },
  { id: "metas", name: "Metas", description: "Objetivos con submetas, plazos y avance.", source: "official" },
  { id: "habits", name: "Hábitos", description: "Rutinas diarias con rachas y estadísticas.", source: "official" },
  { id: "mentor", name: "Mentor", description: "Planes de estudio con IA, agenda diaria, pomodoro y práctica guiada.", source: "official" },
  { id: "player", name: "Reproductor de inglés", description: "Reproduce podcasts y videos con transcripciones y graba tu voz.", source: "official" },
] as const satisfies readonly CatalogModule[];

/** The meeting template: official too, but published on its own and driven by its own API. */
export const MEETING_MODULE = { id: MEETING.id, name: MEETING.name, description: MEETING.description, source: "official" } satisfies CatalogModule;

/** What the store shows, in order. */
export const STORE_MODULES: readonly CatalogModule[] = [...OFFICIAL_MODULES, MEETING_MODULE];

/** The user stopped a download: the interface does not show it as a failure. */
export const DOWNLOAD_CANCELLED = "Descarga cancelada.";

export type OfficialModuleId = (typeof OFFICIAL_MODULES)[number]["id"];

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
