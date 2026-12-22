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
  { id: "ejercicio", name: "Ejercicio", description: "Rutinas, biblioteca y seguimiento. Desinstalar no borra tu historial.", source: "official" },
  { id: "finanzas", name: "Finanzas", description: "Movimientos, presupuestos y metas de ahorro. Desinstalar no borra tus datos financieros.", source: "official" },
  { id: "alimentacion", name: "Alimentación", description: "Diario de comidas, agua y macronutrientes. Desinstalar no borra tus registros.", source: "official" },
  { id: "proyectos", name: "Proyectos", description: "Tableros Kanban, incidencias y vencimientos. Desinstalar no borra tus proyectos.", source: "official" },
  { id: "player", name: "Reproductor de inglés", description: "Reproduce podcasts y videos con transcripciones y graba tu voz. Desinstalar no borra tus fuentes ni grabaciones.", source: "official" },
] as const satisfies readonly CatalogModule[];

export type OfficialModuleId = (typeof OFFICIAL_MODULES)[number]["id"];

export const officialModuleName = (id: OfficialModuleId): string => OFFICIAL_MODULES.find((m) => m.id === id)!.name;

export const isOfficialModuleId = (id: unknown): id is OfficialModuleId => OFFICIAL_MODULES.some((m) => m.id === id);
