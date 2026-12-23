// The Ejercicio assistant: what it knows and what it can propose. The chat is ModuleAssistant.

import { splitCoachAction, type CoachAction } from "../../lib/exerciseCoachActions";
import { useExercise } from "../../store/exercise";
import { useExerciseCoach } from "../../store/exerciseCoach";
import { ModuleAssistant, type AssistantBadge, type AssistantProfile } from "../assistant/ModuleAssistant";
import { CoachActionCard } from "./CoachActionCard";

const GOALS: Record<string, string> = {
  hipertrofia: "Hipertrofia",
  fuerza: "Fuerza / Potencia",
  definicion: "Definición",
  resistencia: "Resistencia",
  salud: "Salud general",
  otro: "Personalizado",
};

function useBadges(): AssistantBadge[] {
  const context = useExerciseCoach((s) => s.contextInfo);
  const own = useExercise((s) => s.profile);
  const goal = own?.goal || context?.goal;
  const limits = (own ?? context?.profile)?.health_limitations?.trim();
  return [
    ...(goal ? [{ text: GOALS[goal] ?? goal }] : []),
    ...(context?.currentWeight ? [{ text: `${context.currentWeight} kg`, title: "Tu último pesaje" }] : []),
    ...(limits ? [{ text: limits, title: `Limitación física que tiene en cuenta: ${limits}`, alert: true }] : []),
  ];
}

const profile: AssistantProfile<NonNullable<ReturnType<typeof useExerciseCoach.getState>["contextInfo"]>, CoachAction> = {
  id: "ejercicio",
  useChat: useExerciseCoach,
  intro: "Conozco tus rutinas, tus cargas, tu objetivo y tus pesajes. Puedo cambiar tu rutina y anotar tu peso, y tú confirmas cada cambio.",
  suggestions: [
    "¿Cómo optimizar mi rutina para hipertrofia?",
    "¿Qué ejercicio reemplaza el press de banca con mancuernas?",
    "Analiza mi evolución de peso respecto a mi meta",
    "¿Cuáles son los tiempos de descanso recomendados para fuerza?",
    "¿Cómo organizar un buen calentamiento y series de aproximación?",
  ],
  placeholder: "Pregunta algo o pide un cambio en tu rutina…",
  thinking: "Revisando tu entrenamiento…",
  useBadges,
  parse: splitCoachAction,
  Card: CoachActionCard,
};

export function ExerciseCoachAssistant() {
  return <ModuleAssistant profile={profile} />;
}
