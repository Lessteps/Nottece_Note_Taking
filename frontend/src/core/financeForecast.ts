// Wealth & Forecast domain engine: Historical Net Worth, Debt Payoff Planner
// (Avalanche vs Snowball), and 30/90-day Projected Cash Flow.

import { addDays, parseIsoDate, todayIso } from "./dates.js";
import { AHORRO, FinanceManager, GASTO, INGRESO, RETIRO, TRANSFERENCIA } from "./financeManager.js";
import { Recurrence } from "./recurrence.js";
import type {
  FinAccountForecastSummary,
  FinAccountType,
  FinCashFlowEvent,
  FinCashFlowForecast,
  FinCashFlowPoint,
  FinDebtAccountPayoff,
  FinDebtInput,
  FinDebtPayoffPlan,
  FinDebtStrategyResult,
  FinNetWorthHistory,
  FinNetWorthPoint,
  FinWealthForecast,
  MovementType,
} from "../lib/types.js";

const MONTH_SHORT_ES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const MAX_DEBT_MONTHS = 360;

export interface DebtOverride {
  apr_bps?: number;
  min_payment_cents?: number;
}

function cleanInt(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function stepMonth(year: number, month: number, delta: number): [number, number] {
  const total = year * 12 + (month - 1) + delta;
  const y = Math.floor(total / 12);
  const m = ((total % 12) + 12) % 12 + 1;
  return [y, m];
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function monthKey(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

function monthEndIso(year: number, month: number): string {
  return `${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}`;
}

function monthLabel(year: number, month: number): string {
  const name = MONTH_SHORT_ES[month - 1] ?? `M${month}`;
  return `${name} ${String(year).slice(-2)}`;
}

function baseLocalDate(todayStr: string): Date {
  const parsed = parseIsoDate(todayStr) ?? new Date();
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

/**
 * Computes monthly historical net worth ending at `todayStr` for active accounts
 * included in net worth (`!archived && include_in_net_worth !== false`), matching
 * `FinanceManager.accountBalances(false)` when no future-dated movements exist.
 */
export function computeNetWorthHistory(
  fm: FinanceManager,
  todayStr: string,
  months = 12,
): FinNetWorthHistory {
  const span = Math.max(2, Math.min(36, cleanInt(months) || 12));
  const baseDate = baseLocalDate(todayStr);
  const baseIso = todayIso(baseDate);
  const endY = baseDate.getFullYear();
  const endM = baseDate.getMonth() + 1;

  const includedAccounts = fm
    .accounts(true)
    .filter((a) => !a.archived && a.include_in_net_worth !== false);
  const has_accounts = includedAccounts.length > 0;

  // Build chronological month cutoff buckets ending at baseIso
  const cutoffs: Array<{ month: string; label: string; cutoffDate: string }> = [];
  for (let i = span - 1; i >= 0; i--) {
    const [y, m] = stepMonth(endY, endM, -i);
    cutoffs.push({
      month: monthKey(y, m),
      label: monthLabel(y, m),
      cutoffDate: i === 0 ? baseIso : monthEndIso(y, m),
    });
  }

  if (!has_accounts) {
    return {
      has_accounts: false,
      months: span,
      points: cutoffs.map((c) => ({
        month: c.month,
        label: c.label,
        assets_cents: 0,
        liabilities_cents: 0,
        net_worth_cents: 0,
      })),
      current_net_worth_cents: 0,
      delta_cents: 0,
      delta_pct: null,
      prev_month_delta_cents: 0,
    };
  }

  const balances = new Map<string, number>();
  for (const acc of includedAccounts) {
    balances.set(acc.id, cleanInt(acc.initial_balance_cents));
  }

  const allDays = fm.allDays().map((d) => todayIso(d)).sort();
  let dayIdx = 0;
  const points: FinNetWorthPoint[] = [];

  for (const c of cutoffs) {
    while (dayIdx < allDays.length && allDays[dayIdx]! <= c.cutoffDate) {
      const dayIso = allDays[dayIdx]!;
      for (const m of fm.day(dayIso)) {
        const amt = Math.abs(cleanInt(m.amount_cents));
        if (!amt) continue;
        if (m.type === TRANSFERENCIA) {
          if (m.account_id && balances.has(m.account_id)) {
            balances.set(m.account_id, balances.get(m.account_id)! - amt);
          }
          if (m.to_account_id && balances.has(m.to_account_id)) {
            balances.set(m.to_account_id, balances.get(m.to_account_id)! + amt);
          }
        } else if (m.account_id && balances.has(m.account_id)) {
          if (m.type === INGRESO || m.type === RETIRO) {
            balances.set(m.account_id, balances.get(m.account_id)! + amt);
          } else if (m.type === GASTO || m.type === AHORRO) {
            balances.set(m.account_id, balances.get(m.account_id)! - amt);
          }
        }
      }
      dayIdx += 1;
    }

    let assets_cents = 0;
    let liabilities_cents = 0;
    for (const bal of balances.values()) {
      if (bal >= 0) assets_cents += bal;
      else liabilities_cents += -bal;
    }
    points.push({
      month: c.month,
      label: c.label,
      assets_cents,
      liabilities_cents,
      net_worth_cents: assets_cents - liabilities_cents,
    });
  }

  const first = points[0]?.net_worth_cents ?? 0;
  const last = points[points.length - 1]?.net_worth_cents ?? 0;
  const prev = points.length >= 2 ? points[points.length - 2]!.net_worth_cents : last;
  const delta_cents = last - first;
  const delta_pct = first !== 0 ? Math.round(((last - first) / Math.abs(first)) * 1000) / 10 : null;

  return {
    has_accounts: true,
    months: span,
    points,
    current_net_worth_cents: last,
    delta_cents,
    delta_pct,
    prev_month_delta_cents: last - prev,
  };
}

/**
 * Extracts active debt accounts (credit cards with debt > 0 or any active account
 * with a negative balance). Applies optional APR / minimum-payment overrides.
 */
export function buildDebtInputs(
  fm: FinanceManager,
  overrides?: Record<string, DebtOverride>,
): FinDebtInput[] {
  const { accounts } = fm.accountBalances(false);
  const out: FinDebtInput[] = [];

  for (const acc of accounts) {
    const balance = cleanInt(acc.balance_cents);
    const debt_cents = acc.type === "tarjeta_credito"
      ? Math.max(0, cleanInt(acc.debt_cents))
      : balance < 0
        ? -balance
        : 0;
    if (debt_cents <= 0) continue;

    const ov = overrides?.[String(acc.id)];
    const rawApr = ov && ov.apr_bps !== undefined ? cleanInt(ov.apr_bps) : cleanInt(acc.apr_bps);
    const apr_bps = Math.max(0, Math.min(50000, rawApr));

    const rawMin = ov && ov.min_payment_cents !== undefined
      ? cleanInt(ov.min_payment_cents)
      : cleanInt(acc.min_payment_cents);

    const hasExplicitMin = rawMin > 0;
    const min_payment_cents = hasExplicitMin
      ? Math.min(debt_cents, rawMin)
      : Math.min(debt_cents, Math.max(2500, Math.round(debt_cents * 0.03)));

    out.push({
      account_id: String(acc.id),
      name: String(acc.name || acc.id),
      debt_cents,
      apr_bps,
      min_payment_cents,
      ...(!hasExplicitMin ? { min_payment_estimated: true } : {}),
    });
  }

  return out;
}

/**
 * Simulates monthly debt payoff using either `avalanche` (highest APR first) or
 * `snowball` (smallest balance first), rolling freed minimum payments into the
 * remaining pool each month. Stops safely if debt is unpayable or hits 360 months.
 */
export function simulateDebtStrategy(
  debts: FinDebtInput[],
  extraMonthlyCents: number,
  strategy: "avalanche" | "snowball",
  todayStr: string,
): FinDebtStrategyResult {
  const baseDate = baseLocalDate(todayStr);
  const startY = baseDate.getFullYear();
  const startM = baseDate.getMonth() + 1;
  const extra = Math.max(0, cleanInt(extraMonthlyCents));

  if (debts.length === 0) {
    return {
      strategy,
      months_to_free: 0,
      payoff_date: null,
      total_interest_cents: 0,
      total_paid_cents: 0,
      unpayable: false,
      payoff_order: [],
      schedule: [{ month: 0, date: monthKey(startY, startM), remaining_cents: 0 }],
    };
  }

  const state = debts.map((d) => ({
    account_id: d.account_id,
    name: d.name,
    initial_debt_cents: Math.max(0, cleanInt(d.debt_cents)),
    balance: Math.max(0, cleanInt(d.debt_cents)),
    apr_bps: Math.max(0, Math.min(50000, cleanInt(d.apr_bps))),
    min_payment: Math.max(0, cleanInt(d.min_payment_cents)),
    interest_paid: 0,
    paid_off_month: 0,
    paid_off_date: "",
  }));

  const totalBudget = state.reduce((acc, s) => acc + s.min_payment, 0) + extra;
  const initialTotal = state.reduce((acc, s) => acc + s.balance, 0);
  const schedule: Array<{ month: number; date: string; remaining_cents: number }> = [
    { month: 0, date: monthKey(startY, startM), remaining_cents: initialTotal },
  ];
  const payoff_order: FinDebtAccountPayoff[] = [];

  let total_interest_cents = 0;
  let total_paid_cents = 0;
  let unpayable = false;
  let month = 0;

  while (month < MAX_DEBT_MONTHS) {
    const active = state.filter((s) => s.balance > 0);
    if (active.length === 0) break;

    month += 1;
    const [y, m] = stepMonth(startY, startM, month);
    const ym = monthKey(y, m);

    // 1. Accrue monthly interest
    let monthInterest = 0;
    for (const s of active) {
      const interest = s.apr_bps > 0 ? Math.round((s.balance * (s.apr_bps / 10000)) / 12) : 0;
      s.balance += interest;
      s.interest_paid += interest;
      monthInterest += interest;
    }
    total_interest_cents += monthInterest;

    // 2. Unpayable guard: monthly budget cannot even cover interest accrual
    if (totalBudget <= 0 || (monthInterest > 0 && totalBudget <= monthInterest)) {
      unpayable = true;
      const rem = state.reduce((acc, s) => acc + s.balance, 0);
      schedule.push({ month, date: ym, remaining_cents: rem });
      break;
    }

    // 3. Pay minimums first; any unused budget (extra + freed mins) becomes pool
    let remainingPool = totalBudget;
    for (const s of active) {
      const minPay = Math.min(s.balance, s.min_payment, remainingPool);
      s.balance -= minPay;
      total_paid_cents += minPay;
      remainingPool -= minPay;
    }

    // 4. Cascade leftover pool by strategy priority
    if (remainingPool > 0) {
      const ordered = state
        .filter((s) => s.balance > 0)
        .sort((a, b) => {
          if (strategy === "avalanche") {
            if (b.apr_bps !== a.apr_bps) return b.apr_bps - a.apr_bps;
            return a.balance - b.balance;
          }
          if (a.balance !== b.balance) return a.balance - b.balance;
          return b.apr_bps - a.apr_bps;
        });

      for (const s of ordered) {
        if (remainingPool <= 0) break;
        const pay = Math.min(s.balance, remainingPool);
        s.balance -= pay;
        total_paid_cents += pay;
        remainingPool -= pay;
      }
    }

    // 5. Record newly paid-off debts
    for (const s of active) {
      if (s.balance === 0 && s.paid_off_month === 0) {
        s.paid_off_month = month;
        s.paid_off_date = ym;
        payoff_order.push({
          account_id: s.account_id,
          name: s.name,
          initial_debt_cents: s.initial_debt_cents,
          apr_bps: s.apr_bps,
          paid_off_month: month,
          paid_off_date: ym,
          interest_paid_cents: s.interest_paid,
        });
      }
    }

    const remainingTotal = state.reduce((acc, s) => acc + s.balance, 0);
    schedule.push({ month, date: ym, remaining_cents: remainingTotal });
    if (remainingTotal === 0) break;
  }

  const stillRemaining = state.some((s) => s.balance > 0);
  if (stillRemaining) {
    unpayable = true;
  }

  const [endY, endM] = stepMonth(startY, startM, month);
  return {
    strategy,
    months_to_free: month,
    payoff_date: unpayable ? null : monthKey(endY, endM),
    total_interest_cents,
    total_paid_cents,
    unpayable,
    payoff_order,
    schedule,
  };
}

export function computeDebtPayoffPlan(
  fm: FinanceManager,
  todayStr: string,
  extraMonthlyCents = 0,
  overrides?: Record<string, DebtOverride>,
): FinDebtPayoffPlan {
  const debts = buildDebtInputs(fm, overrides);
  const extra = Math.max(0, cleanInt(extraMonthlyCents));
  const avalanche = simulateDebtStrategy(debts, extra, "avalanche", todayStr);
  const snowball = simulateDebtStrategy(debts, extra, "snowball", todayStr);
  const interest_saved_cents = snowball.total_interest_cents - avalanche.total_interest_cents;
  const months_saved = snowball.months_to_free - avalanche.months_to_free;

  let recommended: "avalanche" | "snowball" | "tie" = "tie";
  if (debts.length > 0 && !avalanche.unpayable && !snowball.unpayable) {
    if (interest_saved_cents > 0) recommended = "avalanche";
    else if (interest_saved_cents < 0) recommended = "snowball";
    else if (months_saved > 0) recommended = "avalanche";
    else if (months_saved < 0) recommended = "snowball";
  }

  return {
    debts,
    total_debt_cents: debts.reduce((acc, d) => acc + d.debt_cents, 0),
    total_min_payment_cents: debts.reduce((acc, d) => acc + d.min_payment_cents, 0),
    extra_monthly_cents: extra,
    avalanche,
    snowball,
    interest_saved_cents,
    months_saved,
    recommended,
  };
}

/**
 * Projects daily liquid balances strictly after `todayStr` through `horizonDays`
 * (clamped `7..180`) using active recurring rules. Supports consolidated liquid
 * accounts (`accountId === ""`) or filtering to a single account.
 */
export function computeCashFlowForecast(
  fm: FinanceManager,
  todayStr: string,
  horizonDays = 30,
  accountId = "",
): FinCashFlowForecast {
  const horizon = Math.max(7, Math.min(180, cleanInt(horizonDays) || 30));
  const baseDate = baseLocalDate(todayStr);
  const baseIso = todayIso(baseDate);
  const filterId = String(accountId || "").trim();

  const { accounts } = fm.accountBalances(false);
  const liquidAccounts = accounts.filter((a) => a.type !== "tarjeta_credito");
  const liquidIds = new Set(liquidAccounts.map((a) => String(a.id)));
  const recurrents = fm.recurrents().filter((r) => !r.archived);

  // Build parsed rules once so both main timeline and per-account summaries reuse them
  const parsedRecs = recurrents
    .filter((r) => {
      const endStr = String(r.end || "");
      return !endStr || endStr > baseIso;
    })
    .map((r) => {
      const startStr = String(r.start || baseIso);
      const endStr = String(r.end || "");
      return {
        raw: r,
        id: String(r.id),
        type: String(r.type || GASTO) as MovementType,
        amount: Math.abs(cleanInt(r.amount_cents)),
        title: String(r.what || (r.type === INGRESO ? "Ingreso recurrente" : "Gasto recurrente")),
        account_id: r.account_id ? String(r.account_id) : "",
        startStr,
        endStr,
        startD: parseIsoDate(startStr) ?? baseDate,
        endD: endStr ? (parseIsoDate(endStr) ?? undefined) : undefined,
        rule: Recurrence.parse(String(r.rule || "")),
      };
    });

  const targetAccount = filterId
    ? (accounts.find((a) => a.id === filterId) ?? fm.accountBalances(true).accounts.find((a) => a.id === filterId))
    : undefined;
  const starting_balance_cents = filterId
    ? cleanInt(targetAccount?.balance_cents ?? 0)
    : liquidAccounts.reduce((acc, a) => acc + cleanInt(a.balance_cents), 0);

  let running = starting_balance_cents;
  let total_inflows_cents = 0;
  let total_outflows_cents = 0;
  let lowest_balance_cents = starting_balance_cents;
  let lowest_balance_date = baseIso;
  let first_negative_date: string | null = starting_balance_cents < 0 ? baseIso : null;

  const points: FinCashFlowPoint[] = [
    { date: baseIso, balance_cents: starting_balance_cents, inflow_cents: 0, outflow_cents: 0 },
  ];
  const events: FinCashFlowEvent[] = [];

  for (let offset = 1; offset <= horizon; offset++) {
    const dd = addDays(baseDate, offset);
    const iso = todayIso(dd);
    let dayIn = 0;
    let dayOut = 0;

    for (const rec of parsedRecs) {
      if (filterId) {
        if (rec.account_id !== filterId) continue;
      } else if (rec.account_id && !liquidIds.has(rec.account_id)) {
        continue;
      }
      if (!rec.amount) continue;
      if (iso < rec.startStr) continue;
      if (rec.endStr && iso > rec.endStr) continue;
      if (!rec.rule.occursOn(dd, rec.startD, rec.endD)) continue;

      if (rec.type === INGRESO || rec.type === RETIRO) {
        dayIn += rec.amount;
        running += rec.amount;
      } else if (rec.type === GASTO || rec.type === AHORRO) {
        dayOut += rec.amount;
        running -= rec.amount;
      } else {
        continue;
      }

      events.push({
        id: `cf:${rec.id}:${iso}`,
        date: iso,
        title: rec.title,
        amount_cents: rec.amount,
        movement_type: rec.type,
        ...(rec.account_id ? { account_id: rec.account_id } : {}),
        running_balance_cents: running,
      });
    }

    total_inflows_cents += dayIn;
    total_outflows_cents += dayOut;
    points.push({
      date: iso,
      balance_cents: running,
      inflow_cents: dayIn,
      outflow_cents: dayOut,
    });

    if (running < lowest_balance_cents) {
      lowest_balance_cents = running;
      lowest_balance_date = iso;
    }
    if (running < 0 && first_negative_date === null) {
      first_negative_date = iso;
    }
  }

  // Per-account forecast summaries for all active non-credit accounts
  const per_account: FinAccountForecastSummary[] = liquidAccounts.map((acc) => {
    const aid = String(acc.id);
    const startBal = cleanInt(acc.balance_cents);
    let accRun = startBal;
    let accLow = startBal;
    let accLowDate = baseIso;

    for (let offset = 1; offset <= horizon; offset++) {
      const dd = addDays(baseDate, offset);
      const iso = todayIso(dd);
      for (const rec of parsedRecs) {
        if (rec.account_id !== aid || !rec.amount) continue;
        if (iso < rec.startStr) continue;
        if (rec.endStr && iso > rec.endStr) continue;
        if (!rec.rule.occursOn(dd, rec.startD, rec.endD)) continue;

        if (rec.type === INGRESO || rec.type === RETIRO) accRun += rec.amount;
        else if (rec.type === GASTO || rec.type === AHORRO) accRun -= rec.amount;
      }
      if (accRun < accLow) {
        accLow = accRun;
        accLowDate = iso;
      }
    }

    return {
      account_id: aid,
      name: String(acc.name || aid),
      icon: String(acc.icon || ""),
      type: acc.type as FinAccountType,
      starting_balance_cents: startBal,
      ending_balance_cents: accRun,
      net_change_cents: accRun - startBal,
      lowest_balance_cents: accLow,
      lowest_balance_date: accLowDate,
      goes_negative: accLow < 0,
    };
  });

  return {
    horizon_days: horizon,
    account_id: filterId,
    has_accounts: accounts.length > 0,
    starting_balance_cents,
    ending_balance_cents: running,
    total_inflows_cents,
    total_outflows_cents,
    net_change_cents: running - starting_balance_cents,
    lowest_balance_cents,
    lowest_balance_date,
    goes_negative: first_negative_date !== null,
    first_negative_date,
    points,
    events,
    per_account,
  };
}

export function computeWealthForecast(
  fm: FinanceManager,
  opts: {
    today?: string;
    months?: number;
    horizon_days?: number;
    account_id?: string;
    extra_debt_cents?: number;
    debt_overrides?: Record<string, DebtOverride>;
  } = {},
): FinWealthForecast {
  const today = opts.today || todayIso();
  return {
    today,
    net_worth_history: computeNetWorthHistory(fm, today, opts.months ?? 12),
    cash_flow: computeCashFlowForecast(fm, today, opts.horizon_days ?? 30, opts.account_id ?? ""),
    debt_plan: computeDebtPayoffPlan(fm, today, opts.extra_debt_cents ?? 0, opts.debt_overrides),
  };
}
