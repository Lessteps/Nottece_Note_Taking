// Finance alerts worth interrupting the user for: a bill due today or tomorrow, and a projected
// negative balance. Pure over the vault: the main process decides when to show them and remembers
// which ones were already announced (see electron/financeNotifier.ts).

import { formatMoney } from "../lib/money";
import { computeUpcomingObligations } from "./financeBudget";
import { computeCashFlowForecast } from "./financeForecast";
import type { FinanceManager } from "./financeManager";

export type FinanceAlertKind = "due_soon" | "negative_balance";

export interface FinanceAlert {
  /** Stable per event, so the same alert is announced once. */
  id: string;
  kind: FinanceAlertKind;
  /** Day the event happens, `YYYY-MM-DD`. */
  date: string;
  title: string;
  body: string;
}

/** How far ahead a projected negative balance is still worth a notification. */
const NEGATIVE_BALANCE_HORIZON_DAYS = 14;

function dayWord(daysUntil: number): string {
  return daysUntil <= 0 ? "hoy" : "mañana";
}

export function computeFinanceAlerts(fm: FinanceManager, todayStr: string): FinanceAlert[] {
  if (!fm.alertsEnabled()) return [];
  const currency = fm.currency();
  const out: FinanceAlert[] = [];

  const { upcoming } = computeUpcomingObligations(fm, todayStr, 1);
  for (const u of upcoming) {
    if (u.kind === "card_cutoff" || u.days_until > 1) continue;
    const isPayment = u.kind === "card_due" || u.movement_type === "gasto" || u.movement_type === "ahorro";
    if (!isPayment || u.amount_cents <= 0) continue;
    out.push({
      id: `due:${u.id}`,
      kind: "due_soon",
      date: u.date,
      title: `${u.title} vence ${dayWord(u.days_until)}`,
      body: `${formatMoney(u.amount_cents, currency)} · ${u.date}`,
    });
  }

  const flow = computeCashFlowForecast(fm, todayStr, NEGATIVE_BALANCE_HORIZON_DAYS);
  if (flow.has_accounts && flow.goes_negative && flow.first_negative_date) {
    out.push({
      id: `negative:${flow.first_negative_date}`,
      kind: "negative_balance",
      date: flow.first_negative_date,
      title: "Tu saldo proyectado quedará en negativo",
      body: `Desde el ${flow.first_negative_date} según tus recurrentes y vencimientos de los próximos ${NEGATIVE_BALANCE_HORIZON_DAYS} días.`,
    });
  }
  return out;
}

/** The alerts not announced yet (`notified` maps alert id to the day it was shown). */
export function alertsToAnnounce(alerts: FinanceAlert[], notified: Record<string, string>): FinanceAlert[] {
  return alerts.filter((a) => !(a.id in notified));
}
