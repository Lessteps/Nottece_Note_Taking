export const DEFAULT_SECTION = "resumen";

/** Merged sub-views keep opening under their legacy IDs (deep links and persisted nav). */
const SECTION_ALIAS: Record<string, string> = {
  datos: "resumen",
  alcance: "resumen",
  catalogo: "temas",
  areas: "temas",
  fases: "resumen",
  ejecutar: "preparar",
  cobertura: "preparar",
  antigravity: "preparar",
};

export const sectionAlias = (id: string): string => SECTION_ALIAS[id] ?? id;
