/** How much of each instruction file (`<subject>/_skills/<name>.md`) the AI is given, in characters. Settings warns when a text goes past it. */
export const INSTRUCTION_LIMITS = {
  resumen_teorico_skill: 20_000,
  mapa_skill: 8_000,
  practica_skill: 16_000,
  ejercicios_skill: 8_000,
  temario_skill: 9_000,
  subtemas_skill: 3_000,
} as const;

/** The person's own instructions: each one, and all of a subject together. */
export const OWN_INSTRUCTION_LIMIT = 4_000;
export const OWN_INSTRUCTIONS_LIMIT = 12_000;

/** The person's own instructions as the AI gets them, before the limit. */
export const joinOwnInstructions = (own: ReadonlyArray<{ name: string; text: string }>): string => own.map((s) => `### ${s.name}\n${s.text.trim()}`).join("\n\n");

