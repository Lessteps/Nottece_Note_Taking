// Smart Budget domain engine: Category Rollover, Safe-to-Spend, and Upcoming Obligations.

import { addDays, parseIsoDate, todayIso } from "./dates.js";
import { AHORRO, FinanceManager, GASTO, INGRESO, totals } from "./financeManager.js";
import { DAILY, EVERY, MONTHLY, Recurrence, WEEKLY } from "./recurrence.js";
import type {
  FinBudgetOverview,
  FinCategory,
  FinEnvelope,
  FinFixedSummary,
  FinSafeToSpend,
  FinUpcomingItem,
  MovementType,
} from "../lib/types.js";

const MAX_ROLLOVER_MONTHS = 12;

function stepMonth(year: number, month: number, delta: number): [number, number] {
  const total = year * 12 + (month - 1) + delta;
  const y = Math.floor(total / 12);
  const m = (total % 12 + 12) % 12 + 1;
  return [y, m];
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function monthlyMultiplier(ruleStr: string): number {
  const r = Recurrence.parse(ruleStr);
  switch (r.freq) {
    case DAILY:
      return 30;
    case WEEKLY:
      return Math.max(0, r.weekdays.length) * 4.33;
    case EVERY:
      return 30 / Math.max(1, r.every);
    case MONTHLY:
      return Math.max(0, r.monthDays.length);
    default:
      return 0;
  }
}

/**
 * Computes unspent carry-over from prior months for a category with `rollover` enabled.
 * Starts at the earliest month with spending in the last 12 months so fresh categories
 * never fabricate surplus from empty history. Each step clamps carry >= 0.
 */
export function computeCategoryRollover(
  fm: FinanceManager,
  cid: string,
  budgetMonthCents: number,
  year: number,
  month: number,
): number {
  const budget = Math.max(0, Math.trunc(budgetMonthCents));
  if (budget <= 0) return 0;

  const priorSpent: number[] = [];
  for (let back = MAX_ROLLOVER_MONTHS; back >= 1; back--) {
    const [y, m] = stepMonth(year, month, -back);
    const byCat = FinanceManager.byCategory(fm.month(y, m), GASTO);
    priorSpent.push(byCat[cid] ?? 0);
  }

  const firstActiveIdx = priorSpent.findIndex((v) => v > 0);
  if (firstActiveIdx === -1) return 0;

  let carry = 0;
  for (let i = firstActiveIdx; i < priorSpent.length; i++) {
    carry = Math.max(0, carry + budget - priorSpent[i]!);
  }
  return carry;
}

export function computeEnvelopes(
  fm: FinanceManager,
  year: number,
  month: number,
): FinEnvelope[] {
  const spent = FinanceManager.byCategory(fm.month(year, month), GASTO);
  const out: FinEnvelope[] = [];
  for (const rawCat of fm.categories(GASTO, false)) {
    const cat = rawCat as FinCategory;
    const budget_cents = Math.max(0, Math.trunc(cat.budget_month_cents || 0));
    const used_cents = spent[cat.id] ?? 0;
    if (!budget_cents && !used_cents) continue;
    const rollover_cents = cat.rollover
      ? computeCategoryRollover(fm, cat.id, budget_cents, year, month)
      : 0;
    const effective_budget_cents = budget_cents + rollover_cents;
    const remaining_cents = effective_budget_cents - used_cents;
    const pct = effective_budget_cents > 0 ? used_cents / effective_budget_cents : 0;
    out.push({
      category: cat,
      budget_cents,
      rollover_cents,
      effective_budget_cents,
      used_cents,
      remaining_cents,
      pct,
    });
  }
  return out;
}

export function computeUpcomingObligations(
  fm: FinanceManager,
  todayStr: string,
  horizonDays = 30,
): { upcoming: FinUpcomingItem[]; fixed_summary: FinFixedSummary } {
  const todayD = parseIsoDate(todayStr) ?? new Date();
  const baseDate = new Date(todayD.getFullYear(), todayD.getMonth(), todayD.getDate());
  const baseIso = todayIso(baseDate);
  const endHorizon = Math.max(0, Math.trunc(horizonDays));

  const recurrents = fm.recurrents().filter((r) => !r.archived);
  let monthly_expense_cents = 0;
  let monthly_income_cents = 0;
  let monthly_savings_cents = 0;

  for (const r of recurrents) {
    const endStr = String(r.end || "");
    if (endStr && endStr < baseIso) continue;
    const monthly = Math.round(Math.max(0, Math.trunc(r.amount_cents || 0)) * monthlyMultiplier(String(r.rule || "")));
    if (r.type === GASTO) monthly_expense_cents += monthly;
    else if (r.type === INGRESO) monthly_income_cents += monthly;
    else if (r.type === AHORRO) monthly_savings_cents += monthly;
  }

  const upcoming: FinUpcomingItem[] = [];

  for (const r of recurrents) {
    const startStr = String(r.start || baseIso);
    const endStr = String(r.end || "");
    if (endStr && endStr < baseIso) continue;
    const startD = parseIsoDate(startStr) ?? baseDate;
    const endD = endStr ? (parseIsoDate(endStr) ?? undefined) : undefined;
    const rule = Recurrence.parse(String(r.rule || ""));

    for (let offset = 0; offset <= endHorizon; offset++) {
      const dd = addDays(baseDate, offset);
      const iso = todayIso(dd);
      if (iso < startStr) continue;
      if (endStr && iso > endStr) break;
      if (!rule.occursOn(dd, startD, endD)) continue;
      upcoming.push({
        id: `rec:${r.id}:${iso}`,
        kind: "recurring",
        date: iso,
        days_until: offset,
        title: String(r.what || (r.type === INGRESO ? "Ingreso recurrente" : "Gasto recurrente")),
        amount_cents: Math.abs(Math.trunc(r.amount_cents || 0)),
        movement_type: String(r.type || GASTO) as MovementType,
        ...(r.category ? { category_id: String(r.category) } : {}),
        ...(r.account_id ? { account_id: String(r.account_id) } : {}),
      });
    }
  }

  // Credit card cutoff and due dates clamped to valid calendar days in each month
  const { accounts } = fm.accountBalances(false);
  const cards = accounts.filter((a) => a.type === "tarjeta_credito");
  const seenCardEvents = new Set<string>();

  for (const card of cards) {
    const cutoffDay = Math.trunc(card.cutoff_day || 0);
    const dueDay = Math.trunc(card.due_day || 0);
    const debt = Math.max(0, Math.trunc(card.debt_cents || 0));

    for (let offset = 0; offset <= endHorizon; offset++) {
      const dd = addDays(baseDate, offset);
      const y = dd.getFullYear();
      const m = dd.getMonth() + 1;
      const dom = dd.getDate();
      const maxDay = daysInMonth(y, m);
      const iso = todayIso(dd);

      if (cutoffDay > 0 && dom === Math.min(cutoffDay, maxDay)) {
        const key = `cutoff:${card.id}:${y}-${m}`;
        if (!seenCardEvents.has(key)) {
          seenCardEvents.add(key);
          upcoming.push({
            id: key,
            kind: "card_cutoff",
            date: iso,
            days_until: offset,
            title: `Corte ${card.name}`,
            amount_cents: debt,
            account_id: String(card.id),
          });
        }
      }

      if (dueDay > 0 && dom === Math.min(dueDay, maxDay)) {
        const key = `due:${card.id}:${y}-${m}`;
        if (!seenCardEvents.has(key)) {
          seenCardEvents.add(key);
          upcoming.push({
            id: key,
            kind: "card_due",
            date: iso,
            days_until: offset,
            title: `Pago ${card.name}`,
            amount_cents: debt,
            account_id: String(card.id),
            urgent: offset <= 5 && debt > 0,
          });
        }
      }
    }
  }

  const kindOrder: Record<FinUpcomingItem["kind"], number> = {
    card_due: 0,
    recurring: 1,
    card_cutoff: 2,
  };
  upcoming.sort((a, b) => {
    const dc = a.date.localeCompare(b.date);
    if (dc !== 0) return dc;
    return kindOrder[a.kind] - kindOrder[b.kind];
  });

  return {
    upcoming,
    fixed_summary: {
      monthly_expense_cents,
      annual_expense_cents: monthly_expense_cents * 12,
      monthly_income_cents,
      annual_income_cents: monthly_income_cents * 12,
      monthly_savings_cents,
      active_count: recurrents.filter((r) => !r.end || String(r.end) >= baseIso).length,
    },
  };
}

export function computeSafeToSpend(
  fm: FinanceManager,
  todayStr: string,
  envelopes?: FinEnvelope[],
): FinSafeToSpend {
  const todayD = parseIsoDate(todayStr) ?? new Date();
  const baseDate = new Date(todayD.getFullYear(), todayD.getMonth(), todayD.getDate());
  const baseIso = todayIso(baseDate);
  const year = baseDate.getFullYear();
  const month = baseDate.getMonth() + 1;
  const dim = daysInMonth(year, month);
  const days_remaining = Math.max(1, dim - baseDate.getDate() + 1);

  const monthTotals = totals(fm.month(year, month).map(([, m]) => m));
  const spent_so_far_cents = monthTotals.gasto;
  const monthBudget = fm.budgetMonth();
  const envList = envelopes ?? computeEnvelopes(fm, year, month);
  const catBudgetSum = envList.reduce((acc, e) => acc + e.effective_budget_cents, 0);

  // Count remaining-in-month recurring obligations STRICTLY AFTER todayStr
  let committed_upcoming_cents = 0;
  let pending_income_cents = 0;
  const recurrents = fm.recurrents().filter((r) => !r.archived);
  const remainingDaysAfterToday = dim - baseDate.getDate();

  for (const r of recurrents) {
    const startStr = String(r.start || baseIso);
    const endStr = String(r.end || "");
    if (endStr && endStr <= baseIso) continue;
    const startD = parseIsoDate(startStr) ?? baseDate;
    const endD = endStr ? (parseIsoDate(endStr) ?? undefined) : undefined;
    const rule = Recurrence.parse(String(r.rule || ""));
    const amt = Math.abs(Math.trunc(r.amount_cents || 0));

    for (let offset = 1; offset <= remainingDaysAfterToday; offset++) {
      const dd = addDays(baseDate, offset);
      const iso = todayIso(dd);
      if (iso < startStr) continue;
      if (endStr && iso > endStr) break;
      if (!rule.occursOn(dd, startD, endD)) continue;
      if (r.type === GASTO || r.type === AHORRO) committed_upcoming_cents += amt;
      else if (r.type === INGRESO) pending_income_cents += amt;
    }
  }

  let ceiling_cents = 0;
  let basis: FinSafeToSpend["basis"] = "none";
  if (monthBudget > 0) {
    ceiling_cents = monthBudget;
    basis = "month_budget";
  } else if (catBudgetSum > 0) {
    ceiling_cents = catBudgetSum;
    basis = "category_budgets";
  } else if (monthTotals.ingreso > 0) {
    ceiling_cents = monthTotals.ingreso;
    basis = "income";
  }

  if (basis === "none") {
    return {
      safe_today_cents: 0,
      safe_week_cents: 0,
      safe_month_cents: 0,
      ceiling_cents: 0,
      spent_so_far_cents,
      committed_upcoming_cents,
      pending_income_cents,
      days_remaining,
      basis: "none",
      status: "unconfigured",
    };
  }

  const safe_month_cents = ceiling_cents - spent_so_far_cents - committed_upcoming_cents;
  const safe_today_cents = Math.floor(safe_month_cents / days_remaining);
  const weekSpan = Math.min(7, days_remaining);
  const safe_week_cents = Math.floor((safe_month_cents * weekSpan) / days_remaining);

  let status: FinSafeToSpend["status"] = "ok";
  if (safe_month_cents < 0) status = "over";
  else if (safe_month_cents < Math.round(ceiling_cents * 0.15)) status = "tight";

  return {
    safe_today_cents,
    safe_week_cents,
    safe_month_cents,
    ceiling_cents,
    spent_so_far_cents,
    committed_upcoming_cents,
    pending_income_cents,
    days_remaining,
    basis,
    status,
  };
}

export function computeBudgetOverview(
  fm: FinanceManager,
  todayStr = todayIso(),
): FinBudgetOverview {
  const todayD = parseIsoDate(todayStr) ?? new Date();
  const baseIso = todayIso(todayD);
  const year = todayD.getFullYear();
  const month = todayD.getMonth() + 1;
  const envelopes = computeEnvelopes(fm, year, month);
  const safe_to_spend = computeSafeToSpend(fm, baseIso, envelopes);
  const { upcoming, fixed_summary } = computeUpcomingObligations(fm, baseIso, 30);

  return {
    today: baseIso,
    month_budget_cents: fm.budgetMonth(),
    safe_to_spend,
    envelopes,
    upcoming,
    fixed_summary,
  };
}
