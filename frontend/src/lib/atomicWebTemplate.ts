/**
 * Standard Template Validator & Parser for Web-Chat Atomic Topic Generation
 * (ChatGPT / Claude / Gemini Web — 100% independent of coding agents & API keys).
 *
 * Ensures users cannot accidentally paste arbitrary/unrelated text or broken files:
 * every pasted theory & exercise must conform to the Nottece Atomic standard template.
 */

import type { AtomicTopicPromptTarget } from "./atomicPrompt";

export interface PastedAtomicExercise {
  id: string;
  title: string;
  mode: "guided" | "practice" | "challenge";
  statement: string;
  solution: string;
}

export interface AtomicTemplateValidation {
  valid: boolean;
  errors: string[];
  extractedPitfall?: string;
}

/**
 * Generates a strict, self-contained prompt for ChatGPT / Claude / Gemini Web
 * that produces the exact standard sections validated by `validateAtomicWebSubmission`.
 */
export function buildWebChatAtomicPrompt(target: AtomicTopicPromptTarget): string {
  return [
    `Actúa como mentor técnico senior. Genera una lección atómica completa en español sobre:`,
    `Tema: "${target.title}"`,
    `Área: ${target.area} · Fase: ${target.phaseTitle} · Lenguaje: ${target.language || "general"}`,
    (target.prerequisites ?? []).length > 0
      ? `Prerrequisitos ya vistos: ${(target.prerequisites ?? []).join(", ")}`
      : "",
    ``,
    `IMPORTANTE: Respeta EXACTAMENTE estos encabezados para que Nottece valide la plantilla automáticamente:`,
    ``,
    `## 1. TEORÍA`,
    `### Concepto`,
    `Explicación clara y directa del concepto (sin relleno).`,
    ``,
    `### Ejemplo`,
    "```" + (target.language || "text"),
    `// Código o ejemplo práctico con salida esperada`,
    "```",
    ``,
    `### Trampa común`,
    `Describe 1 error frecuente que cometen los juniors y cómo evitarlo.`,
    ``,
    `## 2. EJERCICIO 1 (Guiado)`,
    `### Título`,
    `Título corto del ejercicio 1`,
    `### Enunciado`,
    `Enunciado claro paso a paso.`,
    `### Solución`,
    `Solución completa verificada.`,
    ``,
    `## 3. EJERCICIO 2 (Práctica)`,
    `### Título`,
    `Título corto del ejercicio 2`,
    `### Enunciado`,
    `Enunciado desde cero con al menos 1 caso borde.`,
    `### Solución`,
    `Solución completa verificada.`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Parses a full Web-Chat response following the standard template into
 * theory, optional code example, and N exercises.
 */
export function parseFullWebChatResponse(raw: string): {
  theory: string;
  exampleCode: string;
  exercises: PastedAtomicExercise[];
} {
  const text = raw.replace(/\r\n/g, "\n").trim();
  const exSplit = text.split(/^##\s*\d*\.?\s*EJERCICIO\s+\d+[^\n]*$/im);
  const theoryPart = (exSplit[0] ?? "").replace(/^##\s*\d*\.?\s*TEOR[IÍ]A[^\n]*\n?/im, "").trim();

  const codeMatch = theoryPart.match(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/);
  const exampleCode = codeMatch?.[1]?.trim() ?? "";

  const exerciseHeaders = [...text.matchAll(/^##\s*\d*\.?\s*EJERCICIO\s+(\d+)([^\n]*)$/gim)];
  const exercises: PastedAtomicExercise[] = [];

  for (let i = 1; i < exSplit.length; i++) {
    const block = (exSplit[i] ?? "").trim();
    const headerMeta = (exerciseHeaders[i - 1]?.[2] ?? "").toLowerCase();
    const mode: PastedAtomicExercise["mode"] = headerMeta.includes("reto") || headerMeta.includes("challenge")
      ? "challenge"
      : headerMeta.includes("guiado") || headerMeta.includes("guided")
        ? "guided"
        : "practice";

    const titleMatch = block.match(/###\s*T[ií]tulo\s*\n+([^\n]+)/i);
    const stmtMatch = block.match(/###\s*Enunciado\s*\n+([\s\S]*?)(?=\n###\s*Soluci[oó]n|\s*$)/i);
    const solMatch = block.match(/###\s*Soluci[oó]n\s*\n+([\s\S]*)$/i);

    exercises.push({
      id: `ex_parsed_${i}`,
      title: (titleMatch?.[1] ?? `Ejercicio ${i}`).trim(),
      mode,
      statement: (stmtMatch?.[1] ?? "").trim(),
      solution: (solMatch?.[1] ?? "").trim(),
    });
  }

  return { theory: theoryPart, exampleCode, exercises };
}

/**
 * Strictly validates that the pasted Theory + Exercises follow the Nottece Atomic
 * standard template (rejects arbitrary/random text or incomplete paste).
 */
export function validateAtomicWebSubmission(params: {
  theory: string;
  exampleCode?: string;
  exercises: PastedAtomicExercise[];
}): AtomicTemplateValidation {
  const errors: string[] = [];
  const theory = params.theory.trim();
  const exampleCode = (params.exampleCode ?? "").trim();

  // 1. Theory checks
  if (theory.length < 60) {
    errors.push("La teoría es demasiado corta (mínimo 60 caracteres siguiendo la plantilla estándar).");
  }
  const hasConceptHeader = /(?:^|\n)#{1,3}\s*(?:concepto|teor[ií]a|qu[eé]\s+es|introducci[oó]n)/i.test(theory);
  if (!hasConceptHeader) {
    errors.push("Falta el encabezado estándar de teoría (ej. «### Concepto» o «## 1. TEORÍA»).");
  }
  const hasCodeInTheory = /```[\s\S]{8,}?```/.test(theory);
  if (!hasCodeInTheory && exampleCode.length < 8) {
    errors.push("Falta el ejemplo práctico (bloque ```código``` en la teoría o en el campo de código).");
  }
  const pitfallMatch = theory.match(/(?:^|\n)#{1,3}\s*(?:trampa\s+com[uú]n|error\s+(?:com[uú]n|frecuente)|pitfall)[^\n]*\n+([^\n#][\s\S]*?)(?=\n#{1,3}\s|$)/i);
  if (!pitfallMatch) {
    errors.push("Falta la sección obligatoria «### Trampa común» (o «### Error común»).");
  }

  // 2. Exercise checks
  const nonEmptyExercises = params.exercises.filter(
    (e) => e.statement.trim().length > 0 || e.solution.trim().length > 0,
  );
  if (nonEmptyExercises.length === 0) {
    errors.push("Debes incluir al menos 1 ejercicio con enunciado y solución.");
  }

  nonEmptyExercises.forEach((ex, idx) => {
    const label = `Ejercicio ${idx + 1}`;
    if (ex.title.trim().length < 4) {
      errors.push(`${label}: el título es demasiado corto.`);
    }
    if (ex.statement.trim().length < 25) {
      errors.push(`${label}: el enunciado debe tener al menos 25 caracteres claros.`);
    }
    if (ex.solution.trim().length < 10) {
      errors.push(`${label}: falta la solución de referencia (obligatoria para validar práctica).`);
    }
  });

  return {
    valid: errors.length === 0,
    errors,
    extractedPitfall: pitfallMatch?.[1]?.trim(),
  };
}
