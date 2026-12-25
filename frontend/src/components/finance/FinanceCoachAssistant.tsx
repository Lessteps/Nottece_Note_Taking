// The Finanzas assistant: what it knows and what it can propose. The chat is ModuleAssistant.

import type { FinanceContextData } from "../../lib/financeCoachTypes";
import { formatMoney } from "../../lib/money";
import { useFinance } from "../../store/finance";
import { useFinanceCoach } from "../../store/financeCoach";
import { ModuleAssistant, type AssistantBadge, type AssistantProfile } from "../assistant/ModuleAssistant";

function useBadges(): AssistantBadge[] {
  const context = useFinanceCoach((s) => s.contextInfo);
  const month = useFinance((s) => s.sidebar?.month?.gasto);
  const spent = month ?? context?.monthTotals?.spent_cents ?? 0;
  return [
    ...(context?.monthLabel ? [{ text: context.monthLabel }] : []),
    ...(spent > 0 ? [{ text: `Gastos: ${formatMoney(spent, context?.currency)}`, title: "Lo que llevas gastado este mes" }] : []),
  ];
}

const profile: AssistantProfile<FinanceContextData> = {
  id: "finanzas",
  useChat: useFinanceCoach,
  intro: "Conozco tus ingresos, tus gastos, tu presupuesto y tus metas de ahorro. Puedo anotar movimientos y ajustar topes, y tú confirmas cada cambio.",
  suggestions: [
    "¿Cómo viene mi ritmo de gasto este mes vs presupuesto?",
    "Gasté $15.000 en el supermercado hoy, anótalo",
    "¿En qué categoría estoy gastando más dinero este mes?",
    "¿Cómo van mis metas de ahorro y cuánto me falta?",
    "Ajusta mi presupuesto mensual a $80.000",
  ],
  placeholder: "Pregunta algo o cuenta en qué gastaste…",
  thinking: "Revisando tus números…",
  useBadges,
};

export function FinanceCoachAssistant() {
  return <ModuleAssistant profile={profile} />;
}
