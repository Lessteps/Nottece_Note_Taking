import { todayIso } from "../../core/dates.js";
import { ApiError } from "../../core/errors.js";
import {
  computeBudgetOverview,
  computeCategoryRollover,
} from "../../core/financeBudget.js";
import {
  computeWealthForecast,
  type DebtOverride,
} from "../../core/financeForecast.js";
import { computeExecutiveDashboard } from "../../core/financeExecutive.js";
import { computePeriodReport } from "../../core/financeReport.js";
import {
  FinanceManager,
  GASTO,
  INGRESO,
  sanitizeReceiptItems,
  sanitizeSplits,
  sanitizeTags,
  TRANSFERENCIA,
  TYPE_COLOURS,
  TYPE_LABELS,
} from "../../core/financeManager.js";
import { Recurrence } from "../../core/recurrence.js";
import { newId } from "../../core/store.js";
import {
  FINANCE_ACCOUNT_TYPES,
  FINANCE_GOAL_STATUSES,
  MOVEMENT_TYPES,
} from "../../core/vaultFormat.js";
import type { AppState } from "../appState.js";
import { clampInt, oneLine, optDate, optTime } from "../common.js";
import { checkRef } from "./files.js";

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
export const MAX_CENTS = 10 ** 15;
export const MAX_RANGE_DAYS = 400;

function cents(value: unknown, allowZero = false): number {
  if (
    typeof value === "boolean" ||
    (typeof value !== "number" && typeof value !== "string")
  ) {
    throw new ApiError("Importe inválido.");
  }
  let v: number;
  try {
    const s = String(value).trim();
    if (!/^-?\d+$/.test(s)) {
      throw new ApiError("Importe inválido.");
    }
    v = parseInt(s, 10);
  } catch {
    throw new ApiError("Importe inválido.");
  }
  if (!Number.isFinite(v) || v < 0 || v > MAX_CENTS || (v === 0 && !allowZero)) {
    throw new ApiError("Importe inválido.");
  }
  return v;
}

function signedCents(value: unknown): number {
  if (
    typeof value === "boolean" ||
    (typeof value !== "number" && typeof value !== "string")
  ) {
    throw new ApiError("Importe inválido.");
  }
  const s = String(value).trim();
  if (!/^-?\d+$/.test(s)) {
    throw new ApiError("Importe inválido.");
  }
  const v = parseInt(s, 10);
  if (!Number.isFinite(v) || Math.abs(v) > MAX_CENTS) {
    throw new ApiError("Importe inválido.");
  }
  return v;
}

function pairs(
  items: Array<[Date, Record<string, any>]>
): Array<Record<string, unknown>> {
  return items.map(([d, m]) => ({ ...m, date: todayIso(d) }));
}

function monthExtrasFor(fm: FinanceManager, y: number, m: number) {
  const [thisMonth, prevMonth] = fm.compareMonth(y, m);
  return {
    budgets: fm.budgetUsed(y, m).map(([c, used, budget]) => {
      const rollover_cents = c.rollover
        ? computeCategoryRollover(fm, String(c.id), Number(budget || 0), y, m)
        : 0;
      return {
        category: c,
        used,
        budget,
        rollover_cents,
        effective_budget_cents: Number(budget || 0) + rollover_cents,
      };
    }),
    this: thisMonth,
    prev: prevMonth,
  };
}

function dueChecksFor(fm: FinanceManager, d: Date): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const [goal, checked, ids] of fm.dueChecks(d)) {
    let first: Date;
    let last: Date;
    if (goal.cadence?.mode === "period") {
      const p = (fm as any)._period(goal, d) as [Date, Date];
      first = p[0];
      last = p[1];
    } else {
      first = d;
      last = d;
    }
    out.push({
      goal,
      checked,
      ids,
      pace: fm.pace(goal.id),
      first: todayIso(first),
      last: todayIso(last),
    });
  }
  return out;
}

export function financeApi(app: AppState) {
  const getFm = (): FinanceManager => {
    const fm = app.mgrs().finances;
    fm.ensureDefaults();
    return fm;
  };

  function finDate(value: unknown): Date {
    const d = optDate(value);
    if (!d) {
      throw new ApiError("Fecha inválida.");
    }
    return d;
  }

  function finMovementFields(fields: unknown): Record<string, any> {
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
      throw new ApiError("Datos del movimiento inválidos.");
    }
    const f = fields as Record<string, any>;
    const fm = getFm();
    const kind = f.type ?? GASTO;
    if (!(MOVEMENT_TYPES as readonly string[]).includes(kind)) {
      throw new ApiError("Tipo inválido.");
    }
    const out: Record<string, any> = {
      type: kind,
      amount_cents: cents(f.amount_cents),
      what: oneLine(f.what, 200),
      reason: oneLine(f.reason, 400),
      time: optTime(f.time) || "",
      category: "",
      goal: "",
      account_id: "",
      to_account_id: "",
    };
    const accId = String(f.account_id || "").trim();
    if (accId) {
      if (fm.getAccount(accId) === null) {
        throw new ApiError("Esa cuenta no existe.");
      }
      out.account_id = accId;
    }
    if (kind === TRANSFERENCIA) {
      const toAccId = String(f.to_account_id || "").trim();
      if (!out.account_id || !toAccId) {
        throw new ApiError("Una transferencia requiere cuenta de origen y cuenta de destino.");
      }
      if (fm.getAccount(toAccId) === null) {
        throw new ApiError("La cuenta de destino no existe.");
      }
      if (out.account_id === toAccId) {
        throw new ApiError("La cuenta de origen y destino no pueden ser la misma.");
      }
      out.to_account_id = toAccId;
      out.splits = [];
    } else if (kind === GASTO || kind === INGRESO) {
      const catMap = fm.categoryMap();
      const cat = String(f.category || "");
      if (cat && !(cat in catMap)) {
        throw new ApiError("Esa categoría no existe.");
      }
      out.category = cat;
      if (Array.isArray(f.splits) && f.splits.length > 0) {
        const splits = sanitizeSplits(f.splits);
        for (const s of splits) {
          if (s.category && !(s.category in catMap)) {
            throw new ApiError("Una categoría dividida no existe.");
          }
        }
        const sum = splits.reduce((acc, s) => acc + s.amount_cents, 0);
        if (sum !== out.amount_cents) {
          throw new ApiError("La suma de las divisiones debe coincidir con el monto total.");
        }
        out.splits = splits;
      } else if (f.splits !== undefined) {
        out.splits = [];
      }
    } else {
      const goal = String(f.goal || "");
      if (goal && fm.getGoal(goal) === null) {
        throw new ApiError("Esa meta de ahorro no existe.");
      }
      out.goal = goal;
      if (Array.isArray(f.splits) && f.splits.length > 0) {
        throw new ApiError("Solo los gastos e ingresos pueden dividirse en categorías.");
      }
      out.splits = [];
    }
    if (f.tags !== undefined) {
      const tags = sanitizeTags(f.tags);
      out.tags = tags;
    }
    if (f.receipt_items !== undefined) {
      out.receipt_items = sanitizeReceiptItems(f.receipt_items);
    }
    const refs = f.attachments || [];
    if (!Array.isArray(refs)) {
      throw new ApiError("Adjuntos inválidos.");
    }
    out.attachments = refs.map((r: unknown) => checkRef(String(r))).slice(0, 30);
    return out;
  }

  function finGoalFields(fields: unknown): Record<string, any> {
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
      throw new ApiError("Datos de la meta inválidos.");
    }
    const f = fields as Record<string, any>;
    const out: Record<string, any> = {};

    if ("name" in f) {
      out.name = oneLine(f.name, 120) || "Meta de ahorro";
    }
    if ("icon" in f) {
      out.icon = oneLine(f.icon, 8) || "💰";
    }
    if ("target_cents" in f) {
      out.target_cents = cents(f.target_cents);
    }
    if ("suggested_cents" in f) {
      out.suggested_cents = cents(f.suggested_cents || 0, true);
    }
    for (const k of ["start", "deadline"]) {
      if (k in f) {
        const d = optDate(f[k]);
        out[k] = d ? todayIso(d) : "";
      }
    }
    if ("colour" in f) {
      const c = String(f.colour || "");
      if (!HEX_RE.test(c)) {
        throw new ApiError("Color inválido.");
      }
      out.colour = c;
    }
    if ("show_in_daily" in f) {
      out.show_in_daily = Boolean(f.show_in_daily);
    }
    if ("cadence" in f) {
      const c =
        f.cadence && typeof f.cadence === "object" && !Array.isArray(f.cadence)
          ? f.cadence
          : {};
      if (c.mode === "period") {
        if (c.period !== "week" && c.period !== "month") {
          throw new ApiError("Periodo inválido.");
        }
        out.cadence = { mode: "period", period: c.period };
      } else {
        const rule = Recurrence.parse(oneLine(c.rule, 60)).toString();
        out.cadence = { mode: "rule", rule: rule || "daily" };
      }
    }
    if ("status" in f) {
      if (!(FINANCE_GOAL_STATUSES as readonly string[]).includes(f.status)) {
        throw new ApiError("Estado inválido.");
      }
      out.status = f.status;
    }
    if ("notes" in f) {
      out.notes = String(f.notes || "").slice(0, 20000);
    }
    return out;
  }

  return {
    fin_meta() {
      const fm = getFm();
      return {
        types: [...MOVEMENT_TYPES],
        type_labels: TYPE_LABELS,
        type_colours: TYPE_COLOURS,
        goal_statuses: [...FINANCE_GOAL_STATUSES],
        currency: fm.currency(),
        alerts_enabled: fm.alertsEnabled(),
        categories: fm.categories(null, true),
        goals: fm.goals(),
        accounts: fm.accounts(true),
        account_types: [...FINANCE_ACCOUNT_TYPES],
        tags: fm.allTags(),
      };
    },

    fin_sidebar() {
      const fm = getFm();
      const today = new Date();
      const [thisMonth] = fm.compareMonth(
        today.getFullYear(),
        today.getMonth() + 1
      );
      const goals = fm.goals(true).map((g) => ({
        id: g.id,
        icon: g.icon,
        name: g.name,
        saved: fm.saved(g.id),
      }));
      const general = fm.generalSavings();
      const dueChecks = fm.dueChecks(today);
      const pending = dueChecks.filter(([, checked]) => !checked).length;
      return {
        pending,
        month: thisMonth,
        general,
        goals,
        total_saved: general + goals.reduce((acc, g) => acc + g.saved, 0),
        accounts_summary: fm.accountBalances().summary,
      };
    },

    fin_accounts(includeArchived = false) {
      return getFm().accountBalances(Boolean(includeArchived));
    },

    fin_account_save(aid: string, fields: unknown) {
      if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
        throw new ApiError("Datos de cuenta inválidos.");
      }
      const f = fields as Record<string, any>;
      const fm = getFm();
      const id = String(aid || "").trim();
      const patch: Record<string, any> = {};

      if ("name" in f) {
        const name = oneLine(f.name, 80);
        if (!name) throw new ApiError("La cuenta necesita un nombre.");
        patch.name = name;
      }
      if ("type" in f) {
        const t = String(f.type || "");
        if (!(FINANCE_ACCOUNT_TYPES as readonly string[]).includes(t)) {
          throw new ApiError("Tipo de cuenta inválido.");
        }
        patch.type = t;
      }
      if ("icon" in f) patch.icon = oneLine(f.icon, 8);
      if ("colour" in f) {
        const colour = String(f.colour || "#38bdf8");
        if (!HEX_RE.test(colour)) throw new ApiError("Color inválido.");
        patch.colour = colour;
      }
      if ("currency" in f) {
        patch.currency = oneLine(f.currency, 8).toUpperCase() || fm.currency();
      }
      if ("initial_balance_cents" in f) {
        patch.initial_balance_cents = signedCents(f.initial_balance_cents);
      }
      if ("credit_limit_cents" in f) {
        patch.credit_limit_cents = cents(f.credit_limit_cents || 0, true);
      }
      if ("cutoff_day" in f) {
        patch.cutoff_day = clampInt(f.cutoff_day, 0, 31, 0);
      }
      if ("due_day" in f) {
        patch.due_day = clampInt(f.due_day, 0, 31, 0);
      }
      if ("apr_bps" in f) {
        patch.apr_bps = clampInt(f.apr_bps, 0, 50000, 0);
      }
      if ("min_payment_cents" in f) {
        patch.min_payment_cents = cents(f.min_payment_cents || 0, true);
      }
      if ("include_in_net_worth" in f) {
        patch.include_in_net_worth = Boolean(f.include_in_net_worth);
      }
      if ("archived" in f) {
        patch.archived = Boolean(f.archived);
      }
      if ("notes" in f) {
        patch.notes = String(f.notes || "").slice(0, 2000);
      }

      if (!id) {
        if (!patch.name) throw new ApiError("La cuenta necesita un nombre.");
        const type = patch.type || "banco";
        const name = patch.name;
        delete patch.name;
        delete patch.type;
        return fm.createAccount(name, type, patch);
      }

      if (!fm.getAccount(id)) {
        throw new ApiError("Esa cuenta ya no existe.");
      }
      return fm.updateAccount(id, patch);
    },

    fin_account_delete(aid: string) {
      const id = String(aid || "").trim();
      if (!id) throw new ApiError("Cuenta inválida.");
      const res = getFm().deleteAccount(id);
      if (res.action === "missing") {
        throw new ApiError("Esa cuenta ya no existe.");
      }
      return res;
    },

    fin_account_reconcile(aid: string, actualBalanceCents: unknown, day = "") {
      const id = String(aid || "").trim();
      const fm = getFm();
      if (!id || !fm.getAccount(id)) {
        throw new ApiError("Esa cuenta ya no existe.");
      }
      const target = signedCents(actualBalanceCents);
      const d = day ? finDate(day) : todayIso();
      const movement = fm.reconcileAccount(id, target, d);
      return { movement };
    },

    fin_account_movements(aid: string, limit = 100) {
      const id = String(aid || "").trim();
      const fm = getFm();
      if (!id || !fm.getAccount(id)) {
        throw new ApiError("Esa cuenta ya no existe.");
      }
      return fm.accountMovements(id, clampInt(limit, 1, 500, 100));
    },

    fin_tags() {
      return getFm().allTags();
    },

    fin_range(first: string, last: string) {
      const a = finDate(first);
      const b = finDate(last);
      const diffDays = Math.round(
        (b.getTime() - a.getTime()) / (24 * 60 * 60 * 1000)
      );
      if (b < a || diffDays > MAX_RANGE_DAYS) {
        throw new ApiError("Rango de fechas inválido.");
      }
      return pairs(getFm().range(a, b));
    },

    fin_report(first: string, last: string, prevFirst = "", prevLast = "") {
      const check = (a: string, b: string) => {
        const from = finDate(a);
        const to = finDate(b);
        const days = Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));
        if (to < from || days > MAX_RANGE_DAYS) throw new ApiError("Rango de fechas inválido.");
        return { from: todayIso(from), to: todayIso(to) };
      };
      const period = check(first, last);
      const previous = prevFirst && prevLast ? check(prevFirst, prevLast) : null;
      return computePeriodReport(getFm(), period, previous);
    },

    fin_month_extras(year: number, month: number) {
      const today = new Date();
      const y = clampInt(year, 1970, 3000, today.getFullYear());
      const m = clampInt(month, 1, 12, 1);
      return monthExtrasFor(getFm(), y, m);
    },

    fin_due_checks(day: string) {
      const fm = getFm();
      return dueChecksFor(fm, finDate(day));
    },

    /**
     * Todo lo que pinta el Diario en una sola llamada (día, casillas de
     * ahorro, totales del mes y presupuesto). 9 idas y vueltas en 3 tandas
     * se vuelven 1.
     */
    fin_diario_bundle(day: string) {
      const fm = getFm();
      const d = finDate(day);
      const ex = monthExtrasFor(fm, d.getFullYear(), d.getMonth() + 1);
      return {
        movements: pairs(fm.range(d, d)),
        checks: dueChecksFor(fm, d),
        month: ex.this,
        budget: fm.budgetMonth(),
        budgets: ex.budgets,
      };
    },

    fin_add(day: string, fields: unknown) {
      const d = finDate(day);
      const f = finMovementFields(fields);
      const mid = String((fields as any)?.id || "");
      if (mid && !/^mv\d{8}-[0-9a-f]{6}$/.test(mid)) {
        throw new ApiError("Id inválido.");
      }
      const kind = f.type;
      delete f.type;
      const amountCents = f.amount_cents;
      delete f.amount_cents;
      if (mid) {
        f.id = mid;
      }
      return getFm().add(d, kind, amountCents, f);
    },

    fin_new_id() {
      return { id: newId("mv") };
    },

    fin_update(day: string, mid: string, fields: unknown, newDay = "") {
      const d = finDate(day);
      const fm = getFm();
      if (fm.get(d, String(mid)) === null) {
        throw new ApiError("Ese movimiento ya no existe.");
      }
      const f = finMovementFields(fields);
      let mov = fm.update(d, String(mid), f);
      const target = optDate(newDay);
      if (target && todayIso(target) !== todayIso(d)) {
        mov = fm.move(String(mid), d, target);
      }
      return mov || {};
    },

    fin_delete(day: string, mid: string) {
      if (!getFm().delete(finDate(day), String(mid))) {
        throw new ApiError("Ese movimiento ya no existe.");
      }
      return { ok: true };
    },

    fin_delete_many(dayIds: unknown) {
      if (!Array.isArray(dayIds)) {
        throw new ApiError("Datos inválidos.");
      }
      const fm = getFm();
      for (const pair of dayIds.slice(0, 200)) {
        if (Array.isArray(pair) && pair.length === 2) {
          fm.delete(finDate(pair[0]), String(pair[1]));
        }
      }
      return { ok: true };
    },

    fin_category_save(cid: string, fields: unknown) {
      if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
        throw new ApiError("Datos inválidos.");
      }
      const f = fields as Record<string, any>;
      const fm = getFm();
      const name = oneLine(f.name, 60);
      const icon = oneLine(f.icon, 8);
      const colour = String(f.colour || "#616161");
      if (!HEX_RE.test(colour)) {
        throw new ApiError("Color inválido.");
      }
      const budget = cents(f.budget_month_cents || 0, true);
      if (!cid) {
        const kind = f.kind ?? GASTO;
        if (kind !== GASTO && kind !== INGRESO) {
          throw new ApiError("Tipo inválido.");
        }
        if (!name) {
          throw new ApiError("La categoría necesita un nombre.");
        }
        return fm.createCategory(name, kind, icon, colour, budget, Boolean(f.rollover));
      }
      if (!(String(cid) in fm.categoryMap())) {
        throw new ApiError("Esa categoría ya no existe.");
      }
      const patch: Record<string, any> = {
        icon,
        colour,
        budget_month_cents: budget,
      };
      if (name) {
        patch.name = name;
      }
      if ("archived" in f) {
        patch.archived = Boolean(f.archived);
      }
      if ("rollover" in f) {
        patch.rollover = Boolean(f.rollover);
      }
      return fm.updateCategory(String(cid), patch);
    },

    /**
     * Borra la categoría (a la papelera del vault). Los movimientos que la
     * usaban quedan sin categoría: no se borran ni se reasignan.
     */
    fin_category_delete(cid: string) {
      const s = String(cid || "");
      if (!s) throw new ApiError("Categoría inválida.");
      if (!(s in getFm().categoryMap())) {
        throw new ApiError("Esa categoría ya no existe.");
      }
      return { ok: getFm().deleteCategory(s) };
    },

    /** Sube (−1) o baja (1) la categoría dentro de su tipo. */
    fin_category_move(cid: string, delta: number) {
      const s = String(cid || "");
      const d = Number(delta);
      if (!s) throw new ApiError("Categoría inválida.");
      if (d !== 1 && d !== -1) throw new ApiError("Desplazamiento inválido.");
      if (!(s in getFm().categoryMap())) throw new ApiError("Esa categoría ya no existe.");
      if (!getFm().moveCategory(s, d)) {
        throw new ApiError("Ya está en el extremo de la lista.");
      }
      return { ok: true };
    },

    fin_goals() {
      const fm = getFm();
      const today = new Date();
      const out = fm.goals().map((g) => {
        const proj = fm.projection(g.id, today);
        return {
          ...g,
          pace: fm.pace(g.id, today),
          projection: proj ? todayIso(proj) : null,
        };
      });
      return {
        goals: out,
        general: fm.generalSavings(),
      };
    },

    fin_goal(gid: string) {
      const fm = getFm();
      const g = fm.getGoal(String(gid));
      if (!g) {
        throw new ApiError("Esa meta de ahorro ya no existe.");
      }
      const today = new Date();
      const proj = fm.projection(g.id, today);
      const hist = fm.history(g.id);
      const movements = fm.goalMovements(g.id);
      return {
        goal: g,
        pace: fm.pace(g.id, today),
        projection: proj ? todayIso(proj) : null,
        days: hist.days.map(([d, net]) => ({ date: todayIso(d), net })),
        months: hist.months,
        movements: pairs(movements),
      };
    },

    fin_goal_save(gid: string, fields: unknown) {
      const fm = getFm();
      const f = finGoalFields(fields);
      if (!gid) {
        if (!("target_cents" in f)) {
          throw new ApiError("La meta necesita un objetivo.");
        }
        const name = (f.name as string) || "Meta de ahorro";
        delete f.name;
        const target = f.target_cents as number;
        delete f.target_cents;
        return fm.createGoal(name, target, f);
      }
      if (!fm.getGoal(String(gid))) {
        throw new ApiError("Esa meta de ahorro ya no existe.");
      }
      const g = fm.updateGoal(String(gid), f);
      fm.refreshGoalStatus(String(gid));
      return fm.getGoal(String(gid)) || g;
    },

    fin_goal_delete(gid: string) {
      const fm = getFm();
      if (!fm.getGoal(String(gid))) {
        throw new ApiError("Esa meta de ahorro ya no existe.");
      }
      fm.deleteGoal(String(gid));
      return { ok: true };
    },

    /**
     * Mueve todo el ahorro general (ahorros y retiros sin meta) a una meta.
     * Después el general queda en cero; deshacer es editar cada movimiento.
     */
    fin_assign_general(gid: string) {
      const fm = getFm();
      if (!fm.getGoal(String(gid))) {
        throw new ApiError("Esa meta de ahorro ya no existe.");
      }
      let moved = 0;
      for (const d of fm.allDays()) {
        for (const m of fm.day(d)) {
          if (!m.goal && (m.type === "ahorro" || m.type === "retiro")) {
            fm.update(d, m.id, { goal: String(gid) });
            moved++;
          }
        }
      }
      return { moved };
    },

    fin_recurring_list() {
      return getFm().recurrents();
    },

    fin_recurring_save(id: string, fields: unknown) {
      const fm = getFm();
      const rid = String(id || "");
      if (rid && !fm.recurrents().some((r) => r.id === rid)) {
        throw new ApiError("Ese recurrente ya no existe.");
      }
      const f = fields && typeof fields === "object" ? (fields as Record<string, unknown>) : {};
      const type = String(f.type ?? GASTO);
      if (!(MOVEMENT_TYPES as readonly string[]).includes(type)) {
        throw new ApiError("Tipo inválido.");
      }
      const amount_cents = cents(f.amount_cents);
      if (!amount_cents) throw new ApiError("Escribe un importe mayor que cero.");
      const rule = Recurrence.parse(oneLine(f.rule, 60)).toString();
      if (!rule) throw new ApiError("Regla de repetición inválida.");
      const startD = optDate(f.start);
      const endD = optDate(f.end);
      const accountId = String(f.account_id || "").trim();
      if (accountId && !fm.getAccount(accountId)) {
        throw new ApiError("Esa cuenta no existe.");
      }
      const saved = fm.saveRecurrent({
        id: rid,
        type,
        amount_cents,
        what: oneLine(f.what, 120),
        category: String(f.category || ""),
        goal: String(f.goal || ""),
        ...("account_id" in f ? { account_id: accountId } : {}),
        rule,
        start: startD ? todayIso(startD) : todayIso(),
        end: endD ? todayIso(endD) : "",
        archived: Boolean(f.archived),
      });
      if (!saved) throw new ApiError("Ese recurrente ya no existe.");
      return saved;
    },

    fin_recurring_delete(rid: string) {
      getFm().deleteRecurrent(String(rid));
      return { ok: true };
    },

    fin_recurring_run(today: string) {
      const day = optDate(today);
      return { created: getFm().runRecurrents(day ? todayIso(day) : todayIso()) };
    },

    fin_budget_get() {
      return { month_budget_cents: getFm().budgetMonth() };
    },

    fin_budget_set(amount: unknown) {
      return { month_budget_cents: getFm().setBudgetMonth(cents(amount, true)) };
    },

    fin_budget_overview(day = "") {
      const fm = getFm();
      const d = day ? finDate(day) : new Date();
      return computeBudgetOverview(fm, todayIso(d));
    },

    fin_wealth_forecast(opts?: unknown) {
      const fm = getFm();
      const raw = opts && typeof opts === "object" && !Array.isArray(opts)
        ? (opts as Record<string, unknown>)
        : {};
      const todayD = raw.today ? finDate(String(raw.today)) : new Date();
      const months = clampInt(raw.months ?? 12, 2, 36, 12);
      const horizon_days = clampInt(raw.horizon_days ?? 30, 7, 180, 30);
      const account_id = String(raw.account_id || "").trim();
      if (account_id && !fm.getAccount(account_id)) {
        throw new ApiError("Esa cuenta no existe.");
      }
      const extra_debt_cents =
        raw.extra_debt_cents !== undefined && raw.extra_debt_cents !== null && raw.extra_debt_cents !== ""
          ? cents(raw.extra_debt_cents, true)
          : 0;
      const debt_overrides: Record<string, DebtOverride> = {};
      if (raw.debt_overrides && typeof raw.debt_overrides === "object" && !Array.isArray(raw.debt_overrides)) {
        for (const [k, v] of Object.entries(raw.debt_overrides as Record<string, unknown>)) {
          if (!v || typeof v !== "object" || Array.isArray(v)) continue;
          const entry = v as Record<string, unknown>;
          const ov: DebtOverride = {};
          if ("apr_bps" in entry && entry.apr_bps !== undefined && entry.apr_bps !== null && entry.apr_bps !== "") {
            ov.apr_bps = clampInt(entry.apr_bps, 0, 50000, 0);
          }
          if (
            "min_payment_cents" in entry &&
            entry.min_payment_cents !== undefined &&
            entry.min_payment_cents !== null &&
            entry.min_payment_cents !== ""
          ) {
            ov.min_payment_cents = cents(entry.min_payment_cents, true);
          }
          if (ov.apr_bps !== undefined || ov.min_payment_cents !== undefined) {
            debt_overrides[String(k)] = ov;
          }
        }
      }
      return computeWealthForecast(fm, {
        today: todayIso(todayD),
        months,
        horizon_days,
        account_id,
        extra_debt_cents,
        debt_overrides,
      });
    },

    fin_alerts_set(enabled: unknown) {
      return { alerts_enabled: getFm().setAlertsEnabled(enabled === true) };
    },

    fin_currency_set(currency: unknown) {
      const code = oneLine(currency, 8).toUpperCase().trim();
      if (!/^[A-Z]{2,8}$/.test(code)) {
        throw new ApiError("Código de moneda inválido (ej. USD, EUR, COP, ARS).");
      }
      return { currency: getFm().setCurrency(code) };
    },

    fin_fx_rates_set(rates: unknown) {
      if (!rates || typeof rates !== "object" || Array.isArray(rates)) {
        throw new ApiError("Tasas de cambio inválidas.");
      }
      const fm = getFm();
      const base = fm.currency().toUpperCase().trim();
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(rates as Record<string, unknown>)) {
        const code = oneLine(k, 8).toUpperCase().trim();
        if (!/^[A-Z]{2,8}$/.test(code) || code === base) continue;
        const rate = Number(v);
        if (!Number.isFinite(rate) || rate <= 0) {
          throw new ApiError(`Tasa inválida para ${code}. Debe ser un número mayor que 0.`);
        }
        clean[code] = rate;
      }
      return { base_currency: base, fx_rates: fm.setFxRates(clean) };
    },

    fin_executive_dashboard(day = "") {
      const fm = getFm();
      const d = day ? finDate(day) : new Date();
      return computeExecutiveDashboard(fm, todayIso(d));
    },

    /**
     * Búsqueda en todo el historial (el buscador de Periodo solo ve el rango
     * cargado). Página de 100 + total para corte explícito.
     */
    fin_search(query: string, kind = "", category = "", offset = 0, accountId = "", tag = "") {
      const fm = getFm();
      const q = String(query ?? "").trim();
      const k = String(kind || "");
      const acc = String(accountId || "").trim();
      const tg = String(tag || "").trim();
      if (k && !(MOVEMENT_TYPES as readonly string[]).includes(k)) {
        throw new ApiError("Tipo inválido.");
      }
      if (!q && !k && !category && !acc && !tg) {
        return { total: 0, movements: [] as Array<Record<string, unknown>> };
      }
      const all: Array<[Date, Record<string, any>]> = [];
      for (const d of fm.allDays()) {
        for (const m of fm.day(d)) all.push([d, m]);
      }
      const found = fm.search(all, q, k, String(category || ""), acc, tg);
      const start = Math.max(0, Math.floor(Number(offset) || 0));
      return { total: found.length, movements: pairs(found.slice(start, start + 100)) };
    },

    /**
     * Importación por lotes de movimientos bancarios validados.
     * Agrupa escrituras por día para persistencia atómica y rápida.
     */
    fin_import_batch(items: unknown) {
      if (!Array.isArray(items)) {
        throw new ApiError("Se esperaba una lista de movimientos.");
      }
      if (items.length === 0) {
        return { imported: 0, movements: [] };
      }
      if (items.length > 5000) {
        throw new ApiError("El lote excede el límite de 5.000 movimientos.");
      }

      const fm = getFm();
      const prepared = items.map((raw, idx) => {
        if (!raw || typeof raw !== "object") {
          throw new ApiError(`Movimiento en índice ${idx} inválido.`);
        }
        const r = raw as Record<string, unknown>;
        const d = finDate(String(r.date || ""));
        const type = String(r.type || GASTO);
        if (!(MOVEMENT_TYPES as readonly string[]).includes(type)) {
          throw new ApiError(`Tipo inválido en índice ${idx}: ${type}`);
        }
        const amountCents = cents(r.amount_cents);
        const what = oneLine(r.what, 140);
        const category = String(r.category || "");
        const goal = String(r.goal || "");
        const accountId = String(r.account_id || "").trim();
        const toAccountId = String(r.to_account_id || "").trim();
        const tags = sanitizeTags(r.tags);
        const splits = sanitizeSplits(r.splits);
        const reason = oneLine(r.reason, 140);
        const time = optTime(r.time);
        const currency = String(r.currency || "");

        return {
          date: todayIso(d),
          type,
          amountCents,
          fields: {
            what,
            ...(category ? { category } : {}),
            ...(goal ? { goal } : {}),
            ...(accountId ? { account_id: accountId } : {}),
            ...(toAccountId ? { to_account_id: toAccountId } : {}),
            ...(tags.length > 0 ? { tags } : {}),
            ...(splits.length > 0 ? { splits } : {}),
            ...(reason ? { reason } : {}),
            ...(time ? { time } : {}),
            ...(currency ? { currency } : {}),
          },
        };
      });

      const saved = fm.addBatch(prepared);
      return {
        imported: saved.length,
        movements: saved,
      };
    },

    /**
     * Exportación de todo el historial sin límite de rango de fechas,
     * para backups, reportes y cierres contables.
     */
    fin_export_all() {
      const fm = getFm();
      const movements = fm.allMovements();
      const categories = fm.categories(null, true);
      const goals = fm.goals();
      const accounts = fm.accounts(true);
      return {
        movements,
        categories,
        goals,
        accounts,
        currency: fm.currency() || "USD",
        total_count: movements.length,
      };
    },

    /**
     * Reglas de auto-categorización para importación bancaria y carga rápida.
     */
    fin_rules_get() {
      return { rules: getFm().rules() };
    },

    fin_rules_save(fields: unknown) {
      if (!fields || typeof fields !== "object") {
        throw new ApiError("Datos de regla inválidos.");
      }
      const f = fields as Record<string, unknown>;
      const pattern = oneLine(f.pattern, 80).toLowerCase().trim();
      if (!pattern) {
        throw new ApiError("El patrón de búsqueda es obligatorio.");
      }
      const category = String(f.category || "").trim();
      if (!category) {
        throw new ApiError("La categoría es obligatoria.");
      }
      const type = f.type ? String(f.type) : undefined;
      if (type && !(MOVEMENT_TYPES as readonly string[]).includes(type)) {
        throw new ApiError("Tipo inválido.");
      }
      const fm = getFm();
      const hasAccount = "account_id" in f;
      const accountId = hasAccount ? String(f.account_id || "").trim() : "";
      if (hasAccount && accountId && !fm.getAccount(accountId)) {
        throw new ApiError("Esa cuenta no existe.");
      }
      const hasTags = "tags" in f;
      return fm.saveRule({
        id: String(f.id || ""),
        pattern,
        category,
        ...(type ? { type } : {}),
        ...(hasAccount ? { account_id: accountId } : {}),
        ...(hasTags ? { tags: sanitizeTags(f.tags) } : {}),
      });
    },

    fin_rules_delete(id: string) {
      const ok = getFm().deleteRule(String(id));
      if (!ok) {
        throw new ApiError("Esa regla ya no existe.");
      }
      return { ok: true };
    },

    /**
     * Detección de duplicados para importación CSV.
     * Evalúa si en la misma fecha existe un movimiento con idéntico importe y tipo/concepto compatible.
     */
    fin_find_duplicates(candidates: unknown) {
      if (!Array.isArray(candidates)) {
        throw new ApiError("Se esperaba una lista de candidatos.");
      }
      const fm = getFm();
      const matchedExistingIds = new Set<string>();
      const duplicates: Array<{
        index: number;
        existingId: string;
        existingWhat: string;
        existingAmountCents: number;
        existingDate: string;
        existingType: string;
        reason: string;
      }> = [];

      // Agrupamos candidatos válidos por día para evitar leer el mismo archivo múltiples veces
      const byDay = new Map<string, Array<{ index: number; amount_cents: number; what: string; type: string }>>();
      candidates.forEach((raw, idx) => {
        if (!raw || typeof raw !== "object") return;
        const r = raw as Record<string, unknown>;
        let dateStr = "";
        try {
          const d = finDate(String(r.date || ""));
          dateStr = todayIso(d);
        } catch {
          return;
        }
        let amt = 0;
        try {
          amt = cents(r.amount_cents);
        } catch {
          return;
        }
        if (amt <= 0) return;
        const what = String(r.what || "").trim();
        const type = String(r.type || GASTO);

        const list = byDay.get(dateStr) ?? [];
        list.push({ index: idx, amount_cents: amt, what, type });
        byDay.set(dateStr, list);
      });

      for (const [dateStr, items] of byDay.entries()) {
        let d: Date;
        try {
          d = finDate(dateStr);
        } catch {
          continue;
        }
        const existingMovements = fm.day(d);
        if (existingMovements.length === 0) continue;

        for (const cand of items) {
          const candNorm = cand.what.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

          const found = existingMovements.find((ex) => {
            if (matchedExistingIds.has(ex.id)) return false;
            if (ex.amount_cents !== cand.amount_cents) return false;

            // Mismo tipo
            const sameType = ex.type === cand.type;
            // O coincidencia en concepto
            const exNorm = (ex.what || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
            const textMatch =
              (candNorm && exNorm && (candNorm.includes(exNorm) || exNorm.includes(candNorm))) ||
              (candNorm.length >= 3 && exNorm.length >= 3 && candNorm.slice(0, 5) === exNorm.slice(0, 5));

            return sameType || textMatch;
          });

          if (found) {
            matchedExistingIds.add(found.id);
            duplicates.push({
              index: cand.index,
              existingId: found.id,
              existingWhat: found.what || "Movimiento",
              existingAmountCents: found.amount_cents,
              existingDate: dateStr,
              existingType: found.type,
              reason: `Mismo importe (${(found.amount_cents / 100).toFixed(2)}) y fecha en el Vault`,
            });
          }
        }
      }

      return { duplicates };
    },
  };
}
