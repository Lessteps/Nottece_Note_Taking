// The Alimentación assistant: what it knows and what it can propose. The chat is ModuleAssistant.

import type { NutritionAction } from "../../lib/nutritionCoachActions";
import { splitNutritionAction } from "../../lib/nutritionCoachActions";
import { useNutrition } from "../../store/nutrition";
import { useNutritionCoach } from "../../store/nutritionCoach";
import { ModuleAssistant, type AssistantBadge, type AssistantProfile } from "../assistant/ModuleAssistant";
import { NutritionActionCard } from "./NutritionActionCard";

const GOALS: Record<string, string> = {
  perdida_grasa: "Pérdida de grasa",
  aumento_masa: "Aumento de masa",
  mantenimiento: "Mantenimiento",
  salud_general: "Salud general",
  energia_vitalidad: "Energía",
  hipertrofia: "Hipertrofia",
  definicion: "Definición",
  salud: "Salud general",
};

function useBadges(): AssistantBadge[] {
  const context = useNutritionCoach((s) => s.contextInfo);
  const summary = useNutrition((s) => s.summary);
  const left = summary ? summary.targets.calories - summary.totals.calories : context?.caloriesRemaining;
  const restrictions = context?.dietaryRestrictions?.trim() ?? "";
  return [
    ...(left === undefined ? [] : [{
      text: left >= 0 ? `${Math.round(left)} kcal rest.` : `${Math.round(-left)} kcal exc.`,
      title: left >= 0 ? "Calorías que te quedan hoy" : "Calorías por encima de tu meta de hoy",
    }]),
    ...(context?.goal ? [{ text: GOALS[context.goal] ?? context.goal.replaceAll("_", " ") }] : []),
    ...(restrictions && restrictions.toLowerCase() !== "ninguno"
      ? [{ text: restrictions, title: `No te propondrá: ${restrictions}`, alert: true }]
      : []),
  ];
}

const profile: AssistantProfile<NonNullable<ReturnType<typeof useNutritionCoach.getState>["contextInfo"]>, NutritionAction> = {
  id: "alimentacion",
  useChat: useNutritionCoach,
  intro: "Conozco tus comidas de hoy, tus metas de macros, tu despensa y tu objetivo. Puedo anotar comidas y agua, y tú confirmas cada cambio.",
  suggestions: [
    "¿Cómo cubro los gramos de proteína que me faltan hoy?",
    "Dame una idea de comida con lo que tengo en mi despensa",
    "¿Qué puedo cenar ligero que no supere 400 kcal?",
    "Analiza mis calorías y mi hidratación de hoy",
    "¿Qué me recomiendas comer antes y después de entrenar?",
  ],
  placeholder: "Pregunta algo o cuenta qué comiste…",
  thinking: "Revisando tu día…",
  useBadges,
  parse: splitNutritionAction,
  Card: NutritionActionCard,
};

export function NutritionCoachAssistant() {
  return <ModuleAssistant profile={profile} />;
}
