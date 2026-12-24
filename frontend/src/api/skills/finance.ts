import {
  answer, block, counted, dayOf, dayOrToday, inPeriod, lines, listed, numberOf, objectOf, periodOf, pick, repeatLabel, requiredNumber, requiredText,
  says, textOf, unknownAction, type AssistantSkill, type Proposal,
} from "../../core/assistantSkill.js";
import { ApiError } from "../../core/errors.js";
import { todayIso } from "../../core/dates.js";
import { totals } from "../../core/financeManager.js";
import { LAYOUT } from "../../core/vaultFormat.js";
import { formatMoney } from "../../lib/money.js";
import type { AppState } from "../appState.js";
import { financeApi } from "../modules/finance.js";

const RECENT_DAYS = 14;
const SHOWN = 25;
const TYPES: Record<string, string> = { gasto: "Gasto", ingreso: "Ingreso", ahorro: "Ahorro", retiro: "Retiro", transferencia: "Transferencia" };
const SUMS: Record<string, string> = { ingreso: "ingresos", gasto: "gastos", ahorro: "ahorrado", retiro: "retirado de los ahorros", transferencia: "pasado entre cuentas" };

type Movement = Record<string, any> & { id: string; type: string; amount_cents: number };

const cents = (value: unknown, what = "El importe"): number => {
  const n = Math.round(requiredNumber(value, what, { max: 1e11 }) * 100);
  if (n <= 0) throw new ApiError(`${what} debe ser mayor que cero.`);
  return n;
};
const isoOf = (d: Date): string => todayIso(d);
const daysAgo = (n: number): Date => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};

/** The app's repeat rule for a frequency in words, starting on a day. */
function ruleOf(frequency: string, start: string): string {
  const day = new Date(`${start}T12:00:00`);
  switch (frequency) {
    case "diaria": return "daily";
    case "semanal": return `weekly:${(day.getDay() + 6) % 7}`;
    case "quincenal": return "every:15";
    case "mensual": return `monthly:${day.getDate()}`;
    case "anual": return "every:365";
    default: throw new ApiError(`No se entiende la frecuencia «${frequency.slice(0, 40)}».`);
  }
}

export function financeSkill(app: AppState): AssistantSkill {
  const api = financeApi(app);
  const fm = () => {
    const m = app.mgrs().finances;
    m.ensureDefaults();
    return m;
  };
  const categories = () => fm().categories() as Array<Record<string, any> & { id: string; name: string }>;
  const goals = () => fm().goals(true) as Array<Record<string, any> & { id: string; name: string }>;
  const accounts = () => fm().accounts() as Array<Record<string, any> & { id: string; name: string }>;
  const categoryOf = (wanted: unknown, kind?: string) => pick(categories().filter((c) => !kind || c.kind === kind), wanted, "categoría");

  /** The one movement of a day a proposal means. An id is enough; without it, what it was and how much must leave only one. */
  const movementOf = (p: Proposal): { day: string; mov: Movement } => {
    const id = textOf(p.movement_id ?? p.id);
    // The id says when it was written, which is almost always its day.
    const day = dayOf(p.day ?? p.date) || (/^mv(\d{4})(\d{2})(\d{2})-/.exec(id)?.slice(1).join("-") ?? todayIso());
    const list = fm().day(new Date(`${day}T12:00:00`)) as Movement[];
    if (id) {
      const at = [day, ...(fm().allDays() as Date[]).map(isoOf)].find((d) => fm().day(d).some((m) => m.id === id));
      if (!at) throw new ApiError("No se encontró ese movimiento.");
      return { day: at, mov: fm().day(at).find((m) => m.id === id) as Movement };
    }
    const what = textOf(p.what).toLowerCase();
    const amount = numberOf(p.amount, "El importe");
    if (!what && !amount) throw new ApiError("No dice qué movimiento es: falta su descripción o su importe.");
    const found = list.filter((m) => {
      const own = String(m.what ?? "").toLowerCase().trim();
      return (!what || (own !== "" && (own.includes(what) || what.includes(own)))) && (!amount || Math.abs(m.amount_cents - Math.round(amount * 100)) < 50);
    });
    if (found.length !== 1) throw new ApiError(found.length ? `Hay ${found.length} movimientos que coinciden el ${day}. Dile cuál es.` : `No se encontró ese movimiento el ${day}.`);
    return { day, mov: found[0]! };
  };
  const nameOf = (m: Movement): string => `${m.what || TYPES[m.type] || "Movimiento"} · ${formatMoney(m.amount_cents)}`;

  return {
    id: "finanzas",
    name: "Finanzas",
    fence: "finance-action",
    writes: [LAYOUT.finance_dir],
    context() {
      const m = fm();
      const now = new Date();
      const [month] = m.compareMonth(now.getFullYear(), now.getMonth() + 1);
      const names = new Map(categories().map((c) => [c.id, c.name]));
      const recent = (m.range(daysAgo(RECENT_DAYS), now) as Array<[Date, Movement]>).sort(([a], [b]) => b.getTime() - a.getTime());
      const budget = m.budgetMonth();
      const list = (label: string, all: string[]): string => `${label}: ${all.length ? all.join(", ") : "ninguna"}.`;
      return [
        `Moneda: ${m.currency() || "$"}. Este mes: ingresos ${formatMoney(month?.ingreso ?? 0)}, gastos ${formatMoney(month?.gasto ?? 0)}, ahorro ${formatMoney(month?.ahorro ?? 0)}${budget ? `, presupuesto ${formatMoney(budget)}` : ""}.`,
        list("Categorías de gasto", categories().filter((c) => c.kind === "gasto").map((c) => c.name)),
        list("Categorías de ingreso", categories().filter((c) => c.kind === "ingreso").map((c) => c.name)),
        list("Cuentas", accounts().map((a) => a.name)),
        list("Metas de ahorro", goals().map((g) => `${g.name} (${formatMoney(m.saved(g.id))} de ${formatMoney(g.target_cents)})`)),
        recent.length ? `Movimientos de los últimos ${RECENT_DAYS} días:\n${recent.slice(0, SHOWN).map(([d, x]) =>
          `- [${x.id}] ${isoOf(d)} ${TYPES[x.type] ?? x.type} ${nameOf(x)}${x.category ? ` · ${names.get(x.category) ?? ""}` : ""}`).join("\n")}` : `Sin movimientos en los últimos ${RECENT_DAYS} días.`,
      ].join("\n");
    },
    asks: [
      "Totales y movimientos de cualquier fecha. Todo es opcional: sin fechas es todo el historial; \"category\" y \"account\" son nombres exactos; \"type\" es \"gasto\", \"ingreso\", \"ahorro\", \"retiro\" o \"transferencia\"; \"text\" busca en la descripción:",
      block("finance-consulta", { from: "2026-03-01", to: "2026-03-31", category: "Comida", text: "super" }),
    ].join("\n"),
    ask(q) {
      const m = fm();
      const period = periodOf(q);
      const category = textOf(q.category) ? pick(categories(), q.category, "categoría") : null;
      const account = textOf(q.account) ? pick(accounts(), q.account, "cuenta") : null;
      const type = textOf(q.type).toLowerCase();
      const names = new Map(categories().map((c) => [c.id, c.name]));
      const accountNames = new Map(accounts().map((a) => [a.id, a.name]));
      const found = (m.allDays() as Date[]).filter((d) => inPeriod(isoOf(d), period)).flatMap((d) =>
        (m.day(d) as Movement[]).filter((x) =>
          (!type || x.type === type)
          && (!category || x.category === category.id || (x.splits ?? []).some((s: Proposal) => s.category === category.id))
          && (!account || x.account_id === account.id || x.to_account_id === account.id)
          && says(q.text, x.what, x.reason, ...(x.tags ?? []))).map((x): [Date, Movement] => [d, x]));
      if (!found.length) return "No hay movimientos así.";
      found.sort(([a], [b]) => b.getTime() - a.getTime());

      // A split movement counts in each category only with its part.
      const spent = (rows: Array<[Date, Movement]>, kind: keyof typeof TYPES): Array<[string, number]> =>
        Object.entries(m.byCategory(rows, kind) as Record<string, number>).filter(([id]) => !category || id === category.id).sort((a, b) => b[1] - a[1]);
      const sums = (rows: Array<[Date, Movement]>): string => {
        const all = totals(rows.map(([, x]) => x));
        const part = (kind: string): number => (category ? spent(rows, kind).reduce((n, [, c]) => n + c, 0) : all[kind] ?? 0);
        return Object.entries(SUMS).map(([kind, label]) => [label, part(kind)] as const).filter(([, n]) => n).map(([label, n]) => `${label} ${formatMoney(n)}`).join(", ") || "sin importes";
      };
      const byMonth = new Map<string, Array<[Date, Movement]>>();
      for (const row of found) byMonth.set(isoOf(row[0]).slice(0, 7), [...(byMonth.get(isoOf(row[0]).slice(0, 7)) ?? []), row]);
      const kinds = (["gasto", "ingreso"] as const).flatMap((kind) => {
        const list = spent(found, kind);
        return list.length && !category ? [`${TYPES[kind]}s por categoría: ${list.map(([id, n]) => `${names.get(id) ?? "Sin categoría"} ${formatMoney(n)}`).join(", ")}.`] : [];
      });
      return answer(
        `${counted(found.length, "movimiento", "movimientos")} entre ${isoOf(found.at(-1)![0])} y ${isoOf(found[0]![0])}. ${category ? `En ${category.name}` : "Totales"}: ${sums(found)}.`,
        ...kinds,
        byMonth.size > 1 && listed("Por mes", [...byMonth].map(([month, rows]) => `${month}: ${sums(rows)}`), 36),
        listed("Movimientos, del más reciente al más antiguo", found.map(([d, x]) =>
          `[${x.id}] ${isoOf(d)} ${TYPES[x.type] ?? x.type} ${nameOf(x)}${x.category ? ` · ${names.get(x.category) ?? ""}` : ""}${x.account_id ? ` · ${accountNames.get(x.account_id) ?? ""}` : ""}${x.reason ? ` · ${textOf(x.reason, 80)}` : ""}`), 80),
      );
    },
    guide: [
      "Los importes son números sin puntos de miles ni símbolos. Registrar un gasto o un ingreso (\"category\" es una de la lista; \"account\" es opcional):",
      block("finance-action", { action: "add_movement", movement: { type: "gasto", amount: 15000, what: "Supermercado", category: "Comida", date: "2026-01-30" } }),
      "Guardar dinero para una meta de ahorro (con \"type\": \"retiro\" en add_movement y \"goal\", sacarlo):",
      block("finance-action", { action: "add_saving", saving: { goal_name: "nombre exacto de la meta", amount: 25000, date: "2026-01-30" } }),
      "Corregir un movimiento, con su id y solo lo que cambia:",
      block("finance-action", { action: "edit_movement", target: { movement_id: "id del movimiento", day: "2026-01-29" }, changes: { amount: 14500, category: "Comida" } }),
      "Borrar un movimiento, solo si lo pide:",
      block("finance-action", { action: "remove_movement", movement: { movement_id: "id del movimiento", day: "2026-01-29" } }),
      "Pasar dinero entre sus cuentas:",
      block("finance-action", { action: "transfer", transfer: { from: "cuenta de origen", to: "cuenta de destino", amount: 50000, date: "2026-01-30" } }),
      "Programar algo que se repite (\"frequency\": \"diaria\", \"semanal\", \"quincenal\", \"mensual\" o \"anual\"; \"start\" es la primera fecha):",
      block("finance-action", { action: "create_recurring", recurring: { what: "Alquiler", amount: 200000, type: "gasto", frequency: "mensual", category: "Casa", start: "2026-02-05" } }),
      "Fijar el presupuesto del mes, o el tope de una categoría:",
      block("finance-action", { action: "set_budget", budget: 80000 }),
      block("finance-action", { action: "set_category_budget", category_budget: { category: "Comida", budget: 90000 } }),
      "Crear una categoría (\"kind\": \"gasto\" o \"ingreso\") o una meta de ahorro:",
      block("finance-action", { action: "create_category", category: { name: "Mascotas", kind: "gasto", budget: 50000 } }),
      block("finance-action", { action: "create_goal", goal: { name: "Viaje", target: 1200000, deadline: "2026-12-01" } }),
      "Borrar, solo si lo pide, una categoría, una meta de ahorro, un gasto programado o una cuenta (una cuenta con movimientos se archiva):",
      block("finance-action", { action: "delete_category", category: "nombre exacto" }),
      block("finance-action", { action: "delete_goal", goal: "nombre exacto" }),
      block("finance-action", { action: "delete_recurring", recurring: "nombre exacto" }),
      block("finance-action", { action: "delete_account", account: "nombre exacto" }),
    ].join("\n"),
    prepare(p) {
      switch (p.action) {
        case "add_movement": {
          const m = objectOf(p.movement, p);
          const type = textOf(m.type) || "gasto";
          if (!Object.hasOwn(TYPES, type)) throw new ApiError(`El tipo «${type.slice(0, 40)}» no existe.`);
          const amount = cents(m.amount);
          const day = dayOrToday(m.date);
          const what = textOf(m.what) || TYPES[type]!;
          const takesCategory = type === "gasto" || type === "ingreso";
          const wanted = takesCategory ? textOf(m.category) : "";
          // A category that is not there must not lose the expense: it is saved without one, and the card says so.
          const category = wanted ? categories().find((c) => c.kind === type && (c.id === wanted || c.name.toLowerCase().trim() === wanted.toLowerCase())) : undefined;
          const goal = !takesCategory && textOf(m.goal) ? pick(goals(), m.goal, "meta de ahorro") : null;
          const account = textOf(m.account) ? pick(accounts(), m.account, "cuenta") : null;
          return {
            title: `${TYPES[type]} de ${formatMoney(amount)}`,
            lines: lines(["Qué", what], ["Categoría", category?.name ?? (wanted ? `Sin categoría («${wanted}» no existe)` : "")], ["Meta", goal?.name], ["Cuenta", account?.name], ["Fecha", day]),
            run: () => void api.fin_add(day, { type, amount_cents: amount, what, category: category?.id ?? "", goal: goal?.id ?? "", account_id: account?.id ?? "" }),
          };
        }
        case "add_saving": {
          const s = objectOf(p.saving, p);
          const goal = pick(goals(), s.goal_id ?? s.goal_name ?? s.goal, "meta de ahorro");
          const amount = cents(s.amount);
          const day = dayOrToday(s.date);
          return {
            title: `Ahorro de ${formatMoney(amount)}`,
            lines: lines(["Meta", goal.name], ["Fecha", day]),
            run: () => void api.fin_add(day, { type: "ahorro", amount_cents: amount, what: `Ahorro ${goal.name}`, goal: goal.id }),
          };
        }
        case "edit_movement": {
          const { day, mov } = movementOf(objectOf(p.target));
          const c = objectOf(p.changes);
          const amount = numberOf(c.amount, "El importe") === null ? null : cents(c.amount);
          const what = textOf(c.what);
          const moved = dayOf(c.date);
          const split = Array.isArray(mov.splits) && mov.splits.length > 0;
          if (amount === null && !what && !moved && !textOf(c.category)) throw new ApiError("La propuesta no dice qué cambiar.");
          if (split && (amount !== null || textOf(c.category))) throw new ApiError("Este movimiento está dividido en categorías. Edítalo desde el Diario.");
          if (textOf(c.category) && mov.type !== "gasto" && mov.type !== "ingreso") throw new ApiError("Solo los gastos e ingresos tienen categoría.");
          const category = textOf(c.category) ? categoryOf(c.category, mov.type) : null;
          return {
            title: "Corregir movimiento",
            lines: lines(["Movimiento", `${nameOf(mov)} · ${day}`], ["Nuevo importe", amount === null ? "" : formatMoney(amount)], ["Nueva descripción", what], ["Nueva categoría", category?.name], ["Nueva fecha", moved]),
            // Saving rewrites the whole movement: everything it had goes along.
            run: () => void api.fin_update(day, mov.id, {
              type: mov.type, amount_cents: amount ?? mov.amount_cents, what: what || (mov.what ?? ""), reason: mov.reason ?? "", time: mov.time ?? "",
              category: category?.id ?? mov.category ?? "", goal: mov.goal ?? "", account_id: mov.account_id ?? "", to_account_id: mov.to_account_id ?? "",
              tags: mov.tags ?? [], attachments: mov.attachments ?? [], ...(split ? { splits: mov.splits } : {}),
            }, moved && moved !== day ? moved : ""),
          };
        }
        case "remove_movement": {
          const { day, mov } = movementOf(objectOf(p.movement, p));
          return { title: "Borrar movimiento", danger: true, lines: lines(["Movimiento", nameOf(mov)], ["Fecha", day]), run: () => void api.fin_delete(day, mov.id) };
        }
        case "transfer": {
          const t = objectOf(p.transfer, p);
          const from = pick(accounts(), t.from, "cuenta de origen");
          const to = pick(accounts(), t.to, "cuenta de destino");
          if (from.id === to.id) throw new ApiError("La cuenta de origen y la de destino son la misma.");
          const amount = cents(t.amount);
          const day = dayOrToday(t.date);
          return {
            title: `Transferencia de ${formatMoney(amount)}`,
            lines: lines(["Desde", from.name], ["Hacia", to.name], ["Fecha", day]),
            run: () => void api.fin_add(day, { type: "transferencia", amount_cents: amount, what: textOf(t.what) || `Transferencia ${from.name} a ${to.name}`, account_id: from.id, to_account_id: to.id }),
          };
        }
        case "create_recurring": {
          const r = objectOf(p.recurring, p);
          const what = requiredText(r.what, "Falta decir qué se repite.", 120);
          const amount = cents(r.amount);
          const type = textOf(r.type) === "ingreso" ? "ingreso" : "gasto";
          const frequency = textOf(r.frequency).toLowerCase() || "mensual";
          const start = dayOrToday(r.start);
          const rule = ruleOf(frequency, start);
          const category = textOf(r.category) ? categories().find((c) => c.kind === type && c.name.toLowerCase().trim() === textOf(r.category).toLowerCase()) : undefined;
          return {
            title: `${TYPES[type]} que se repite`,
            lines: lines(["Qué", what], ["Importe", formatMoney(amount)], ["Se repite", repeatLabel(rule)], ["Categoría", category?.name], ["Desde", start]),
            run: () => void api.fin_recurring_save("", { type, amount_cents: amount, what, category: category?.id ?? "", rule, start }),
          };
        }
        case "set_budget": {
          const amount = cents(p.budget, "El presupuesto");
          const now = fm().budgetMonth();
          return { title: "Presupuesto del mes", lines: lines(["Ahora", now ? formatMoney(now) : "Sin presupuesto"], ["Nuevo", formatMoney(amount)]), run: () => void api.fin_budget_set(amount) };
        }
        case "set_category_budget": {
          const b = objectOf(p.category_budget, p);
          const category = categoryOf(b.category);
          const amount = Math.round(requiredNumber(b.budget, "El tope") * 100);
          return {
            title: "Tope de una categoría",
            lines: lines(["Categoría", category.name], ["Nuevo tope del mes", amount ? formatMoney(amount) : "Sin tope"]),
            run: () => void api.fin_category_save(category.id, { ...category, budget_month_cents: amount }),
          };
        }
        case "create_category": {
          const c = objectOf(p.category, p);
          const name = requiredText(c.name, "La categoría necesita un nombre.", 60);
          const kind = textOf(c.kind) === "ingreso" ? "ingreso" : "gasto";
          if (fm().categories(null, true).some((x) => x.kind === kind && x.name.toLowerCase() === name.toLowerCase())) throw new ApiError(`Ya existe la categoría «${name}».`);
          const budget = Math.round((numberOf(c.budget, "El tope") ?? 0) * 100);
          return {
            title: "Nueva categoría",
            lines: lines(["Categoría", name], ["Para", kind === "gasto" ? "Gastos" : "Ingresos"], ["Tope del mes", budget ? formatMoney(budget) : ""]),
            run: () => void api.fin_category_save("", { name, kind, icon: "", colour: /^#[0-9a-f]{6}$/i.test(textOf(c.colour)) ? textOf(c.colour) : "#4f46e5", budget_month_cents: budget }),
          };
        }
        case "create_goal": {
          const g = objectOf(p.goal, p);
          const name = requiredText(g.name, "La meta necesita un nombre.", 120);
          const target = cents(g.target, "El objetivo");
          const deadline = dayOf(g.deadline);
          return {
            title: "Nueva meta de ahorro",
            lines: lines(["Meta", name], ["Objetivo", formatMoney(target)], ["Fecha límite", deadline]),
            run: () => void api.fin_goal_save("", {
              name, icon: "", target_cents: target, suggested_cents: 0, start: todayIso(), deadline, colour: "#38bdf8", show_in_daily: true,
              cadence: { mode: "rule", rule: "daily" }, status: "Activa", notes: "",
            }),
          };
        }
        case "delete_category": {
          const c = pick(categories(), textOf(p.category) || objectOf(p.category).name, "categoría");
          return { title: "Borrar categoría", danger: true, lines: lines(["Categoría", c.name], ["Para", TYPES[c.kind]]), run: () => void api.fin_category_delete(c.id) };
        }
        case "delete_goal": {
          const g = pick(goals(), textOf(p.goal) || objectOf(p.goal).name, "meta de ahorro");
          return {
            title: "Borrar meta de ahorro", danger: true, lines: lines(["Meta", g.name], ["Ahorrado", formatMoney(fm().saved(g.id))], ["Objetivo", formatMoney(g.target_cents)]),
            run: () => void api.fin_goal_delete(g.id),
          };
        }
        case "delete_recurring": {
          const list = fm().recurrents().map((x) => ({ ...x, id: String(x.id), name: String(x.what || TYPES[x.type]) }) as Movement & { name: string });
          const x = pick(list, textOf(p.recurring) || objectOf(p.recurring).what, "movimiento programado");
          return {
            title: "Borrar movimiento programado", danger: true, lines: lines(["Concepto", x.name], ["Importe", formatMoney(x.amount_cents)], ["Se repite", repeatLabel(String(x.rule ?? ""))]),
            run: () => void api.fin_recurring_delete(x.id),
          };
        }
        case "delete_account": {
          const a = pick(accounts(), p.account, "cuenta");
          const used = fm().isAccountReferenced(a.id);
          return {
            title: used ? "Archivar cuenta" : "Borrar cuenta", danger: true, lines: lines(["Cuenta", a.name], used && ["Movimientos", "Se conservan"]),
            run: () => void api.fin_account_delete(a.id),
          };
        }
        default: return unknownAction(p.action);
      }
    },
  };
}
