// Who can answer in the right panel. Only their names live in the app: what each one knows and can do
// comes with its module, so a module that is not installed takes its assistant with it.

import { Apple, Dumbbell, Sparkles, Target, Wallet, type LucideIcon } from "lucide-react";
import type { AppInfo } from "../../lib/types";
import { isModuleAvailable, type ModuleId } from "../../store/app";
import type { AssistantId } from "../../store/assistantChoice";

export const ASSISTANTS: Record<AssistantId, { name: string; about: string; icon: LucideIcon }> = {
  general: { name: "Asistente general", about: "Tus notas y cualquier pregunta.", icon: Sparkles },
  alimentacion: { name: "Asesor Nutricional", about: "Tus comidas, macros, agua y despensa.", icon: Apple },
  ejercicio: { name: "Coach de Entrenamiento", about: "Tus rutinas, cargas y progreso.", icon: Dumbbell },
  finanzas: { name: "Asesor Financiero", about: "Tus gastos, presupuesto y metas de ahorro.", icon: Wallet },
  mentor: { name: "Mentor", about: "Tus metas y planes de estudio.", icon: Target },
};

/** The Mentor writes in its own screen, so it is only offered there. */
export function assistantChoices(module: ModuleId, info: AppInfo | null): AssistantId[] {
  return (Object.keys(ASSISTANTS) as AssistantId[]).filter((id) =>
    id === "general" || (isModuleAvailable(id, info) && (id !== "mentor" || module === "mentor")));
}

/** Who answers: the picked one, else the module's own, else the general one. */
export function currentAssistant(module: ModuleId, info: AppInfo | null, picked: AssistantId | null): AssistantId {
  const choices = assistantChoices(module, info);
  return [picked, module].map((id) => choices.find((c) => c === id)).find(Boolean) ?? "general";
}
