import type { MentorPlan } from "./types";

const LIMIT = 12_000;

/** No recorta temas: cada lote contiene sus títulos y rutas completos, incluidos los excluidos. */
export function buildPlanReviewBatches(plan: MentorPlan): string[] {
  const areas = plan.subplans.map((s) => `${s.area}: ${s.objective || "sin objetivo declarado"}`).join("; ");
  const header = `Plan: ${plan.name ?? plan.id}\nObjetivo: ${plan.preconditions?.freeObjective || "No declarado"}\nÁreas y objetivos: ${areas}\nRamas excluidas: ${plan.preconditions?.branchExcluded?.join(", ") || "ninguna declarada"}\nPeriodo: ${plan.start} a ${plan.end}\n`;
  const lines: string[] = [];
  for (const sub of plan.subplans) {
    const groups = new Map((sub.groups ?? []).map((g) => [g.id, g.title]));
    for (const topic of sub.topics) lines.push(`[${sub.area} / ${groups.get(topic.group ?? "") ?? topic.group ?? "sin asignatura"}] ${topic.title} | ${topic.folder} | semana ${topic.targetWeek}${topic.route === "skipped" ? " | excluido" : ""}${topic.topicProject?.requires?.length ? ` | referencias del proyecto: ${topic.topicProject.requires.join(", ")}` : ""}`);
  }
  const batches: string[] = [];
  let current = header;
  for (const line of lines) {
    if (header.length + line.length + 1 > LIMIT) throw new Error("Un tema o el contexto del plan supera el tamaño permitido para la revisión.");
    if (current.length + line.length + 1 > LIMIT && current !== header) { batches.push(current); current = header; }
    current += `${line}\n`;
  }
  if (current !== header || !batches.length) batches.push(current);
  return batches;
}

export function reviewBatchPrompt(batch: string, index: number, count: number, focus: string): string {
  return `Analiza el bloque ${index + 1} de ${count} del plan, prestando atención a «${focus}». Solo tienes títulos, rutas, semanas y objetivos; no tienes acceso a notas, archivos ni fuentes externas. Identifica información relevante, prerrequisitos, duplicados y posibles vacíos en este bloque, señalando incertidumbres. No afirmes que revisaste el plan completo ni que leíste sus materiales. Resume en menos de 3000 caracteres para una revisión posterior.\n\n${batch}`;
}

export function reviewSynthesisPrompt(focus: string, focusTopics: string, diagnostics: readonly string[], parts: readonly string[]): string {
  const prompt = `Sintetiza la revisión del plan para «${focus}» a partir de los ${parts.length} informes parciales de todos sus temas. Cada informe se basó solo en títulos, rutas y semanas, no en notas o ejercicios: declara esa limitación y no inventes fuentes. Evalúa cobertura, orden de aprendizaje desde el nivel inicial, relaciones con otras áreas, vacíos y duplicados. Distingue evidencias de hipótesis y da prioridades concretas para el objetivo. No modifiques el plan.\n\nDiagnóstico determinista:\n${diagnostics.join("\n") || "Sin advertencias automáticas."}\n\nTemario completo del alcance:\n${focusTopics}\n\nInformes parciales:\n${parts.map((part, i) => `## Bloque ${i + 1}\n${part}`).join("\n\n")}`;
  if (prompt.length > 60_000) throw new Error("Los informes son demasiado extensos para sintetizarlos sin recortar; usa el prompt externo para una revisión completa.");
  return prompt;
}

/** Agrupa hasta ocho informes para que planes grandes quepan sin omitir bloques. */
export function reviewCombinePrompt(parts: readonly string[]): string {
  const prompt = `Integra estos ${parts.length} informes de bloques de un plan. Son únicamente una parte del plan completo y se basan en títulos, rutas y semanas, sin acceso a notas. Conserva hallazgos, incertidumbres y conflictos entre áreas; no afirmes haber revisado la ruta entera. Máximo 3000 caracteres.\n\n${parts.map((part, i) => `## Informe ${i + 1}\n${part}`).join("\n\n")}`;
  if (prompt.length > 60_000) throw new Error("Los informes parciales superan el tamaño permitido sin recortes.");
  return prompt;
}

export function reviewCallCount(batches: number): number {
  let calls = batches + 1;
  while (batches > 8) { batches = Math.ceil(batches / 8); calls += batches; }
  return calls;
}
