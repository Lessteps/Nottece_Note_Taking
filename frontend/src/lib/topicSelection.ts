// «Temas por área»: filtro por estado y reglas de la regeneración en lote (qué se puede regenerar de cada tema y cuánto cuesta).
// Puro y sin React: lo usan la tabla, la barra de acciones y los tests.

import type { AreaTopicRow } from "./planAreaTopics";

export type StatusFilter = "all" | "noTheory" | "noMap" | "noPractice" | "noExercises" | "outdated" | "complete";
export type RegenPart = "theory" | "map" | "practice" | "exercises";
/** Una pieza, «todo» o una combinación de piezas con IA (teoría + práctica…): lo que marcan las casillas de la barra. */
export type RegenKind = RegenPart | "all" | "theory+practice" | "theory+exercises" | "practice+exercises";

/** Lo que el servidor sabe regenerar en un solo trabajo (una pieza o «todo»); una combinación se hace pieza a pieza. */
export type SingleRegen = RegenPart | "all";

/** Las piezas con IA, en el orden en que se regeneran (la práctica sale de la teoría; los ejercicios, de la práctica). */
export const AI_PARTS: ReadonlyArray<Exclude<RegenPart, "map">> = ["theory", "practice", "exercises"];

/** Las piezas que se regeneran con un tipo (`all` = teoría, práctica y ejercicios). */
export const partsOf = (kind: RegenKind): RegenPart[] => (kind === "all" ? [...AI_PARTS] : (kind.split("+") as RegenPart[]));

/** Lo que marcan las casillas → un tipo. El mapa no usa IA: solo, es «map»; con otras piezas se rehace con la teoría (o aparte, ver `mapAlone`). Sin nada marcado, `null`. */
export function kindOfChecks(checked: ReadonlySet<RegenPart>): RegenKind | null {
  const ai = AI_PARTS.filter((p) => checked.has(p));
  if (ai.length === 0) return checked.has("map") ? "map" : null;
  if (ai.length === 3) return "all";
  return ai.join("+") as RegenKind;
}
/** ¿Se pide el mapa sin la teoría y junto a otras piezas? Entonces hay que rehacerlo aparte (con la teoría ya se rehace solo). */
export const mapAlone = (checked: ReadonlySet<RegenPart>): boolean => checked.has("map") && !checked.has("theory") && AI_PARTS.some((p) => checked.has(p));

export const STATUS_FILTERS: ReadonlyArray<{ key: StatusFilter; label: string }> = [
  { key: "all", label: "Todos" },
  { key: "noTheory", label: "Falta nota" },
  { key: "noMap", label: "Falta mapa" },
  { key: "noPractice", label: "Falta práctica" },
  { key: "noExercises", label: "Falta ejercicios" },
  { key: "outdated", label: "Desactualizados" },
  { key: "complete", label: "Completo" },
];

/** ¿Tiene el tema todo lo que se puede generar (nota, mapa, .practica y ejercicios completos según el plan)? */
export const isComplete = (r: AreaTopicRow): boolean => r.theory && r.canvas && r.manifest && r.exercises > 0 && exercisesGap(r) === null && !isOutdated(r);

/** ¿Tiene el tema alguna pieza desactualizada según su skill (nota, mapa, .practica o ejercicios)? */
export const isOutdated = (r: AreaTopicRow): boolean => Boolean(
  r.practiceMismatch || (r.outdated && Object.values(r.outdated).some(Boolean)),
);

export function matchesStatus(r: AreaTopicRow, f: StatusFilter): boolean {
  switch (f) {
    case "noTheory": return !r.theory;
    case "noMap": return !r.canvas;
    case "noPractice": return !r.manifest;
    case "noExercises": return r.exercises === 0 || exercisesGap(r) !== null;
    case "outdated": return isOutdated(r);
    case "complete": return isComplete(r);
    default: return true;
  }
}

export const LABEL: Record<RegenKind, string> = {
  theory: "Regenerar teoría",
  map: "Regenerar mapa",
  practice: "Regenerar práctica",
  exercises: "Regenerar ejercicios",
  all: "Regenerar todo",
  "theory+practice": "Regenerar teoría y práctica",
  "theory+exercises": "Regenerar teoría y ejercicios",
  "practice+exercises": "Regenerar práctica y ejercicios",
};
/** «la teoría», «el mapa»… para los mensajes. */
export const OBJECT: Record<RegenKind, string> = { theory: "la teoría", map: "el mapa", practice: "la práctica", exercises: "los ejercicios", all: "todo", "theory+practice": "la teoría y la práctica", "theory+exercises": "la teoría y los ejercicios", "practice+exercises": "la práctica y los ejercicios" };
/** Forma corta para el progreso («teoría…»). */
export const SHORT: Record<RegenKind, string> = { theory: "teoría", map: "mapa", practice: "práctica", exercises: "ejercicios", all: "todo", "theory+practice": "teoría y práctica", "theory+exercises": "teoría y ejercicios", "practice+exercises": "práctica y ejercicios" };

/**
 * Por qué NO se puede regenerar eso de ese tema ("" si se puede). La IA en modo puente YA NO bloquea: queda el motor «agente externo»
 * (Antigravity / Claude Code), que no usa la IA de la app; el selector de motor del diálogo desactiva los que no se pueden. _bridge se conserva
 * por compatibilidad con quien aún lo pasa.
 */
export function regenBlockedReason(row: AreaTopicRow, what: RegenKind, _bridge = false): string {
  if (row.route === "skipped") return "El tema está fuera del plan: no se regenera.";
  if (!row.exists) return "El tema aún no existe en la vault: usa «Generar todo».";
  const parts = partsOf(what);
  // si se rehace la práctica, ella da las competencias de los ejercicios y no exige nada previo (como «todo»)
  if (parts.includes("practice")) return "";
  if ((parts.includes("theory") || parts.includes("map")) && !row.theory) return "Este tema no tiene teoría todavía: usa «Generar todo».";
  if (parts.includes("exercises") && !row.manifest) return "Primero genera la práctica (.practica) del tema: de ahí salen las competencias.";
  return "";
}

/**
 * ¿Le faltan ejercicios al tema? Sin ninguno, o con menos de los que pide el plan de su `.practica`. Si ni siquiera tiene `.practica`,
 * se piden práctica + ejercicios (de la práctica salen las competencias). `null` si no falta nada o el tema no existe / está fuera del plan.
 */
export function exercisesGap(row: AreaTopicRow): { what: RegenKind; missing: number; title: string } | null {
  if (!row.exists || row.route === "skipped" || !row.theory) return null;
  const want = Math.max(1, row.planExercises ?? 1);
  const missing = Math.max(0, want - row.exercises);
  if (row.exercises > 0 && missing === 0) return null;
  if (!row.manifest) return { what: "practice+exercises", missing, title: "El tema no tiene práctica ni ejercicios: generar la .practica y sus ejercicios" };
  return row.exercises === 0
    ? { what: "exercises", missing, title: "El tema no tiene ejercicios: generarlos a partir de su .practica" }
    : { what: "exercises", missing, title: `Tiene ${row.exercises} de ${want} ejercicios: completar los que faltan` };
}

/** ¿Necesita regenerarse o crearse esta pieza del tema (ausente o desactualizada según skill/fecha/estructura)? */
export function partNeedsRegen(row: AreaTopicRow, part: RegenPart): boolean {
  if (part === "theory") return !row.theory || Boolean(row.outdated?.theory);
  if (part === "map") return !row.canvas || Boolean(row.outdated?.canvas) || Boolean(row.outdated?.theory);
  if (part === "practice") return !row.manifest || Boolean(row.outdated?.practica);
  return row.exercises === 0 || exercisesGap(row) !== null || Boolean(row.outdated?.exercises) || Boolean(row.practiceMismatch);
}

/** Piezas de `what` que realmente faltan o están desactualizadas en `row` (si se rehace práctica y se pidió ejercicios, se mantienen ejercicios). */
export function neededPartsFor(row: AreaTopicRow, what: RegenKind): RegenPart[] {
  const parts = partsOf(what);
  const out: RegenPart[] = [];
  for (const p of parts) {
    if (p === "exercises" && out.includes("practice")) out.push(p);
    else if (partNeedsRegen(row, p)) out.push(p);
  }
  return out;
}

/** Estado legible de una pieza para los paneles interactivos («al día», «desactualizada» o ausente). */
export function partStatus(row: AreaTopicRow, part: RegenPart): { ok: boolean; outdated: boolean; label: string } {
  if (part === "theory") {
    if (!row.theory) return { ok: false, outdated: false, label: "sin nota" };
    if (row.outdated?.theory) return { ok: false, outdated: true, label: "con nota · desactualizada" };
    return { ok: true, outdated: false, label: "con nota · al día" };
  }
  if (part === "map") {
    if (!row.canvas) return { ok: false, outdated: false, label: "sin mapa" };
    if (row.outdated?.canvas || row.outdated?.theory) return { ok: false, outdated: true, label: "con mapa · desactualizado" };
    return { ok: true, outdated: false, label: "con mapa · al día" };
  }
  if (part === "practice") {
    if (!row.manifest) return { ok: false, outdated: false, label: "no existe" };
    if (row.outdated?.practica) return { ok: false, outdated: true, label: "existe · desactualizada" };
    return { ok: true, outdated: false, label: "existe · al día" };
  }
  if (row.exercises === 0) return { ok: false, outdated: false, label: "sin ejercicios" };
  const count = `${row.exercises}${row.planExercises ? ` de ${row.planExercises}` : ""}`;
  if (row.outdated?.exercises || row.practiceMismatch) return { ok: false, outdated: true, label: `${count} · desactualizados` };
  if (exercisesGap(row) !== null) return { ok: false, outdated: false, label: `${count} · incompletos` };
  return { ok: true, outdated: false, label: `${count} · al día` };
}

/** Llamadas a la IA que aproximadamente cuesta regenerar `what` en un tema (el mapa no usa IA). */
export function estimateAiCalls(row: AreaTopicRow, what: RegenKind, partsOverride?: ReadonlyArray<RegenPart>): number {
  const exercises = Math.max(3, row.planExercises ?? row.exercises);
  const per: Record<RegenPart, number> = { theory: 1, map: 0, practice: 1, exercises };
  return (partsOverride ?? partsOf(what)).reduce((n, p) => n + per[p], 0);
}

export interface BulkPlan {
  what: RegenKind;
  /** temas que sí se regeneran */
  run: AreaTopicRow[];
  /** temas omitidos y por qué */
  skipped: Array<{ row: AreaTopicRow; reason: string }>;
  /** temas elegibles que ya están completamente al día para `what` */
  upToDate: AreaTopicRow[];
  /** temas elegibles donde solo algunas piezas de `what` están al día */
  partialUpToDate: Array<{ row: AreaTopicRow; needed: RegenPart[]; fresh: RegenPart[] }>;
  /** llamadas aproximadas si solo se regenera lo desactualizado o faltante */
  outdatedAiCalls: number;
  /** si el plan se calculó omitiendo lo que ya está al día */
  onlyOutdated?: boolean;
  aiCalls: number;
}

export function planBulk(rows: ReadonlyArray<AreaTopicRow>, what: RegenKind, bridge: boolean, opts?: { onlyOutdated?: boolean }): BulkPlan {
  const onlyOutdated = opts?.onlyOutdated === true;
  const run: AreaTopicRow[] = [];
  const skipped: BulkPlan["skipped"] = [];
  const upToDate: AreaTopicRow[] = [];
  const partialUpToDate: BulkPlan["partialUpToDate"] = [];
  const requested = partsOf(what);
  let aiCalls = 0;
  let outdatedAiCalls = 0;

  for (const row of rows) {
    const reason = regenBlockedReason(row, what, bridge);
    if (reason) {
      skipped.push({ row, reason });
      continue;
    }
    const needed = neededPartsFor(row, what);
    const fresh = requested.filter((p) => !needed.includes(p));
    outdatedAiCalls += estimateAiCalls(row, what, needed);
    if (needed.length === 0) {
      upToDate.push(row);
      if (onlyOutdated) {
        skipped.push({ row, reason: "Ya está al día (según versión de skill y estructura)." });
        continue;
      }
    } else if (fresh.length > 0) {
      partialUpToDate.push({ row, needed, fresh });
    }
    run.push(row);
    aiCalls += estimateAiCalls(row, what, onlyOutdated ? needed : requested);
  }
  return { what, run, skipped, upToDate, partialUpToDate, outdatedAiCalls, onlyOutdated, aiCalls };
}
