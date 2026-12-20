// Segundos de descanso desde el texto de `rest`. La lectura vive en
// `exercisePrescription.parseRest`, la misma que usan el temporizador, la
// agenda y el formulario; lo que no se entiende es null, que la fila muestra
// como editor manual.

import { parseRest } from "./exercisePrescription";

export function parseRestSecs(raw: unknown): number | null {
  return parseRest(raw);
}
