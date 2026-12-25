/**
 * Finanzas: daily movements, categories, and savings goals kept apart from Metas.
 * Ported from notevault_app/core/finance_manager.py.
 *
 *     .notevault/finanzas/
 *     ├── categorias/<cat-id>.json          one category per file
 *     ├── metas/<fgoal-id>.json             one savings goal per file
 *     ├── AAAA/MM/AAAA-MM-DD.json           the day's movements
 *     └── adjuntos/AAAA/MM/<mov-id>-<n>.png invoices and references
 *
 * Amounts are integer cents everywhere, on disk and in memory; formatting
 * happens only when showing them. Balance = ingresos - gastos - ahorros + retiros.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { addDays, parseIsoDate, todayIso, weekday } from "./dates";
import { formatMoney, format_money } from "./num";
import { removeModuleAttachment } from "./moduleAttachments";
import { Recurrence } from "./recurrence";
import { Occurrence } from "./scheduleFormat";
import { loadJson, MtimeCache, newId, parseDay, slug, toTrash, writeJson } from "./store";
import {
  CATEGORY_KEYS,
  DEFAULT_CURRENCY,
  FINANCE_ACCOUNT_KEYS,
  FINANCE_ACCOUNT_TYPES,
  FINANCE_GOAL_KEYS,
  FINANCE_GOAL_STATUSES,
  isSyncConflict,
  LAYOUT,
  MOVEMENT_KEYS,
  MOVEMENT_TYPES,
} from "./vaultFormat";

export const [GASTO, INGRESO, AHORRO, RETIRO, TRANSFERENCIA] = MOVEMENT_TYPES;
export const [G_ACTIVE, G_PAUSED, G_DONE] = FINANCE_GOAL_STATUSES;

export const TYPE_LABELS: Record<string, string> = {
  [GASTO]: "Gasto",
  [INGRESO]: "Ingreso",
  [AHORRO]: "Ahorro",
  [RETIRO]: "Retiro",
  [TRANSFERENCIA]: "Transferencia",
};

export const TYPE_COLOURS: Record<string, string> = {
  [GASTO]: "#f2555a",
  [INGRESO]: "#4ade80",
  [AHORRO]: "#eab308",
  [RETIRO]: "#ff9632",
  [TRANSFERENCIA]: "#38bdf8",
};

/**
 * Categorías con las que nace un vault. Vacío a propósito: las suyas las
 * creas tú en Finanzas › Categorías. Antes sembraba 9 gastos y 3 ingresos, y
 * quien no usaba la mitad terminaba con selectores llenos de cosas suyas.
 * Añade aquí una entrada `[nombre, icono, color, tipo]` solo si *de verdad*
 * quieres que toda vault nueva la reciba.
 */
export const DEFAULT_CATEGORIES: readonly [string, string, string, string][] = [];

export { formatMoney, format_money };

export interface FinanceTotals {
  gasto: number;
  ingreso: number;
  ahorro: number;
  retiro: number;
  transferencia: number;
  balance: number;
  neto: number;
  disponible: number;
  [key: string]: number;
}

export function emptyTotals(): FinanceTotals {
  return {
    [GASTO]: 0,
    [INGRESO]: 0,
    [AHORRO]: 0,
    [RETIRO]: 0,
    [TRANSFERENCIA]: 0,
    balance: 0,
    neto: 0,
    disponible: 0,
  };
}
export const empty_totals = emptyTotals;

export function totals(movements: Iterable<Record<string, any>>): FinanceTotals {
  const out = emptyTotals();
  for (const m of movements) {
    const t = m?.type as string;
    if (t && t in out && t !== "balance" && t !== "neto" && t !== "disponible") {
      (out as Record<string, number>)[t] = ((out as Record<string, number>)[t] ?? 0) + Math.trunc(Number(m.amount_cents || 0));
    }
  }
  out.neto = out[INGRESO] - out[GASTO];
  out.disponible = out.neto - out[AHORRO] + out[RETIRO];
  out.balance = out.neto;
  return out;
}

function cleanInt(v: unknown, defaultValue = 0): number {
  if (typeof v === "boolean") return defaultValue;
  const n = typeof v === "number" ? Math.trunc(v) : parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) ? n : defaultValue;
}

export function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const cleaned = String(item ?? "")
      .trim()
      .replace(/^#+/, "")
      .trim()
      .toLowerCase()
      .slice(0, 40);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 20) break;
  }
  return out;
}

export function sanitizeSplits(
  raw: unknown,
): Array<{ category: string; amount_cents: number; note?: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ category: string; amount_cents: number; note?: string }> = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    const amount_cents = Math.abs(cleanInt(s.amount_cents));
    if (amount_cents <= 0) continue;
    const entry: { category: string; amount_cents: number; note?: string } = {
      category: String(s.category ?? "").trim(),
      amount_cents,
    };
    const note = s.note !== null && s.note !== undefined ? String(s.note).trim() : "";
    if (note) entry.note = note;
    out.push(entry);
  }
  return out;
}

/** Line items read from a scanned receipt, kept on the movement so they can be consulted later. */
export interface ReceiptLineItem {
  name: string;
  amount_cents: number;
  category?: string;
}

const MAX_RECEIPT_ITEMS = 60;

export function sanitizeReceiptItems(raw: unknown): ReceiptLineItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ReceiptLineItem[] = [];
  for (const item of raw) {
    if (out.length >= MAX_RECEIPT_ITEMS) break;
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const name = String(r.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!name) continue;
    const entry: ReceiptLineItem = { name, amount_cents: Math.abs(cleanInt(r.amount_cents)) };
    const category = String(r.category ?? "").trim();
    if (category) entry.category = category;
    out.push(entry);
  }
  return out;
}

export function sanitizeAccount(
  raw: Record<string, any>,
  fallbackId = "",
): Record<string, any> {
  const r = raw && typeof raw === "object" ? raw : {};
  const rawType = String(r.type || "banco");
  const type = (FINANCE_ACCOUNT_TYPES as readonly string[]).includes(rawType) ? rawType : "banco";
  const order = r.order;
  const cutoff = cleanInt(r.cutoff_day);
  const due = cleanInt(r.due_day);
  const rawApr = cleanInt(r.apr_bps);
  const apr_bps = rawApr > 0 ? Math.min(50000, rawApr) : 0;
  const rawMin = cleanInt(r.min_payment_cents);
  const min_payment_cents = rawMin > 0 ? rawMin : 0;
  return {
    id: String(r.id || fallbackId),
    name: String(r.name || "Cuenta").trim() || "Cuenta",
    type,
    icon: String(r.icon || ""),
    colour: String(r.colour || "#38bdf8"),
    currency: String(r.currency || DEFAULT_CURRENCY).toUpperCase().trim() || DEFAULT_CURRENCY,
    initial_balance_cents: cleanInt(r.initial_balance_cents),
    credit_limit_cents: Math.abs(cleanInt(r.credit_limit_cents)),
    cutoff_day: cutoff >= 1 && cutoff <= 31 ? cutoff : 0,
    due_day: due >= 1 && due <= 31 ? due : 0,
    ...(apr_bps > 0 ? { apr_bps } : {}),
    ...(min_payment_cents > 0 ? { min_payment_cents } : {}),
    include_in_net_worth: r.include_in_net_worth !== false,
    order: typeof order === "number" && !Number.isNaN(order) ? order : 0,
    archived: Boolean(r.archived),
    notes: String(r.notes || ""),
    created: String(r.created || ""),
  };
}

function validateMovementInvariants(mov: Record<string, any>): void {
  const type = mov.type;
  if (type === TRANSFERENCIA) {
    const fromId = String(mov.account_id || "").trim();
    const toId = String(mov.to_account_id || "").trim();
    if (!fromId || !toId) {
      throw new Error("Una transferencia requiere cuenta de origen y cuenta de destino.");
    }
    if (fromId === toId) {
      throw new Error("La cuenta de origen y destino no pueden ser la misma.");
    }
    delete mov.category;
    delete mov.goal;
    delete mov.splits;
  } else {
    delete mov.to_account_id;
  }

  if (Array.isArray(mov.splits) && mov.splits.length > 0) {
    if (type !== GASTO && type !== INGRESO) {
      throw new Error("Solo los gastos e ingresos pueden dividirse en categorías.");
    }
    const sum = mov.splits.reduce(
      (acc: number, s: { amount_cents?: number }) => acc + Math.abs(cleanInt(s.amount_cents)),
      0,
    );
    if (sum !== mov.amount_cents) {
      throw new Error("La suma de las divisiones debe coincidir con el monto total.");
    }
  }
}

export function sanitizeMovement(raw: Record<string, any>): Record<string, any> {
  const r = raw && typeof raw === "object" ? raw : {};
  const out: Record<string, any> = {
    id: String(r.id || newId("mv")),
    type: (MOVEMENT_TYPES as readonly string[]).includes(r.type) ? r.type : GASTO,
    amount_cents: Math.abs(cleanInt(r.amount_cents)),
    currency: String(r.currency || DEFAULT_CURRENCY),
  };
  for (const key of ["category", "goal", "account_id", "to_account_id", "what", "reason", "time"]) {
    const value = r[key];
    if (value !== null && value !== undefined && value !== "") {
      out[key] = String(value);
    }
  }
  const tags = sanitizeTags(r.tags);
  if (tags.length > 0) {
    out.tags = tags;
  }
  const splits = sanitizeSplits(r.splits);
  if (splits.length > 0) {
    out.splits = splits;
  }
  const receiptItems = sanitizeReceiptItems(r.receipt_items);
  if (receiptItems.length > 0) {
    out.receipt_items = receiptItems;
  }
  const atts = Array.isArray(r.attachments) ? r.attachments : [];
  out.attachments = atts.filter(Boolean).map(String);
  if (r.created) {
    out.created = String(r.created);
  }
  for (const [key, value] of Object.entries(r)) {
    if (!(key in out) && !(MOVEMENT_KEYS as readonly string[]).includes(key)) {
      out[key] = value;
    }
  }
  return out;
}
export const sanitize_movement = sanitizeMovement;

export function sanitizeCategory(
  raw: Record<string, any>,
  fallbackId = "",
): Record<string, any> {
  const r = raw && typeof raw === "object" ? raw : {};
  const order = r.order;
  return {
    id: String(r.id || fallbackId),
    name: String(r.name || "Categoría"),
    icon: String(r.icon || ""),
    colour: String(r.colour || "#616161"),
    kind: r.kind === INGRESO ? INGRESO : GASTO,
    budget_month_cents: cleanInt(r.budget_month_cents),
    order: typeof order === "number" && !Number.isNaN(order) ? order : 0,
    archived: Boolean(r.archived),
    ...(r.rollover ? { rollover: true } : {}),
  };
}
export const sanitize_category = sanitizeCategory;

export function sanitizeGoal(raw: Record<string, any>, fallbackId = ""): Record<string, any> {
  const r = raw && typeof raw === "object" ? raw : {};
  let cadence = r.cadence && typeof r.cadence === "object" ? r.cadence : {};
  if (cadence.mode === "period" && (cadence.period === "week" || cadence.period === "month")) {
    cadence = { mode: "period", period: cadence.period };
  } else {
    const rule = Recurrence.parse(cadence.rule).toString() || "daily";
    cadence = { mode: "rule", rule };
  }

  return {
    id: String(r.id || fallbackId),
    name: String(r.name || "Meta de ahorro"),
    icon: String(r.icon || ""),
    colour: String(r.colour || "#33b679"),
    target_cents: Math.abs(cleanInt(r.target_cents)),
    currency: String(r.currency || DEFAULT_CURRENCY),
    start: r.start instanceof Date ? todayIso(r.start) : String(r.start || ""),
    deadline: r.deadline instanceof Date ? todayIso(r.deadline) : String(r.deadline || ""),
    show_in_daily: Boolean(r.show_in_daily),
    cadence,
    suggested_cents: Math.abs(cleanInt(r.suggested_cents)),
    status: (FINANCE_GOAL_STATUSES as readonly string[]).includes(r.status)
      ? r.status
      : G_ACTIVE,
    created: String(r.created || ""),
    notes: String(r.notes || ""),
  };
}
export const sanitize_goal = sanitizeGoal;

/** 6 hex deterministas: el id del movimiento generado es estable e idempotente. */
function hash6(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(16).padStart(8, "0").slice(0, 6);
}

export function sanitizeRecurrent(raw: Record<string, any>, fallbackId = ""): Record<string, any> {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    id: String(r.id || fallbackId),
    type: (MOVEMENT_TYPES as readonly string[]).includes(r.type) ? r.type : GASTO,
    amount_cents: Math.abs(cleanInt(r.amount_cents)),
    what: String(r.what || ""),
    category: String(r.category || ""),
    goal: String(r.goal || ""),
    ...(r.account_id ? { account_id: String(r.account_id) } : {}),
    rule: Recurrence.parse(r.rule).toString() || "daily",
    start: parseDay(r.start) || todayIso(),
    end: parseDay(r.end) || "",
    archived: Boolean(r.archived),
    last: parseDay(r.last) || "",
  };
}

export class FinanceManager {
  vaultRoot: string;
  dir: string;
  _days = new MtimeCache<Record<string, any>[]>();

  constructor(vaultRoot: string) {
    this.vaultRoot = path.resolve(vaultRoot);
    this.dir = path.join(this.vaultRoot, LAYOUT.finance_dir);
  }

  dayPath(d: Date | string): string {
    const dStr = typeof d === "string" ? d : todayIso(d);
    const [year, month] = dStr.split("-");
    return path.join(this.vaultRoot, LAYOUT.finance_dir, year!, month!, `${dStr}.json`);
  }
  day_path(d: Date | string): string {
    return this.dayPath(d);
  }

  categoryPath(cid: string): string {
    return path.join(this.vaultRoot, LAYOUT.finance_category.replace("{id}", cid));
  }
  category_path(cid: string): string {
    return this.categoryPath(cid);
  }

  goalPath(gid: string): string {
    return path.join(this.vaultRoot, LAYOUT.finance_goal.replace("{id}", gid));
  }
  goal_path(gid: string): string {
    return this.goalPath(gid);
  }

  accountPath(aid: string): string {
    return path.join(this.vaultRoot, LAYOUT.finance_account.replace("{id}", aid));
  }

  // ── Accounts ──────────────────────────────────────────────────────────

  accounts(includeArchived = false): Record<string, any>[] {
    const folder = path.dirname(this.accountPath("x"));
    const out: Record<string, any>[] = [];
    if (fs.existsSync(folder) && fs.statSync(folder).isDirectory()) {
      const files = fs.readdirSync(folder).filter((f) => f.endsWith(".json")).sort();
      for (const name of files) {
        if (isSyncConflict(name)) continue;
        const p = path.join(folder, name);
        const data = loadJson<Record<string, any>>(p);
        if (data && typeof data === "object") {
          out.push(sanitizeAccount(data, path.parse(name).name));
        }
      }
    }
    const filtered = out.filter((a) => includeArchived || !a.archived);
    filtered.sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
    return filtered;
  }

  accountMap(): Record<string, Record<string, any>> {
    const map: Record<string, Record<string, any>> = {};
    for (const a of this.accounts(true)) {
      map[a.id] = a;
    }
    return map;
  }

  getAccount(aid: string): Record<string, any> | null {
    const data = loadJson<Record<string, any>>(this.accountPath(aid));
    return data && typeof data === "object" ? sanitizeAccount(data, aid) : null;
  }

  _saveAccount(acc: Record<string, any>): void {
    writeJson(this.accountPath(acc.id), sanitizeAccount(acc));
  }

  createAccount(
    name: string,
    type = "banco",
    fields: Record<string, any> = {},
  ): Record<string, any> {
    const existing = new Set(this.accounts(true).map((a) => a.id));
    const base = slug(name) || "cuenta";
    let aid = base;
    let n = 2;
    while (existing.has(aid)) {
      aid = `${base}-${n}`;
      n += 1;
    }
    const all = this.accounts(true);
    const maxOrder = all.length > 0 ? Math.max(...all.map((a) => a.order)) : 0;
    const acc = sanitizeAccount({
      ...fields,
      id: aid,
      name: name.trim() || "Cuenta",
      type,
      currency: fields.currency || this.currency(),
      order: typeof fields.order === "number" ? fields.order : maxOrder + 1,
      created: fields.created || todayIso(),
    });
    this._saveAccount(acc);
    return acc;
  }

  updateAccount(aid: string, fields: Record<string, any>): Record<string, any> | null {
    const acc = this.getAccount(aid);
    if (!acc) return null;
    for (const [k, v] of Object.entries(fields)) {
      if ((FINANCE_ACCOUNT_KEYS as readonly string[]).includes(k) && k !== "id") {
        acc[k] = v;
      }
    }
    this._saveAccount(acc);
    return this.getAccount(aid);
  }

  archiveAccount(aid: string, archived = true): Record<string, any> | null {
    return this.updateAccount(aid, { archived });
  }

  isAccountReferenced(aid: string): boolean {
    const id = String(aid);
    for (const d of this.allDays()) {
      for (const m of this.day(d)) {
        if (m.account_id === id || m.to_account_id === id) {
          return true;
        }
      }
    }
    for (const r of this.recurrents()) {
      if (r.account_id === id || r.to_account_id === id) {
        return true;
      }
    }
    return false;
  }

  deleteAccount(aid: string): { action: "archived" | "deleted" | "missing" } {
    const id = String(aid);
    if (!this.getAccount(id)) {
      return { action: "missing" };
    }
    if (this.isAccountReferenced(id)) {
      this.archiveAccount(id, true);
      return { action: "archived" };
    }
    const moved = toTrash(this.vaultRoot, this.accountPath(id), "finanzas-cuentas");
    return { action: moved !== null ? "deleted" : "missing" };
  }

  accountBalances(includeArchived = false): {
    accounts: Array<Record<string, any>>;
    summary: {
      assets_cents: number;
      liabilities_cents: number;
      net_worth_cents: number;
      account_count: number;
    };
  } {
    const allAccounts = this.accounts(true);
    const balances = new Map<string, number>();
    for (const acc of allAccounts) {
      balances.set(acc.id, cleanInt(acc.initial_balance_cents));
    }

    for (const d of this.allDays()) {
      for (const m of this.day(d)) {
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
    }

    const enriched: Array<Record<string, any>> = allAccounts
      .filter((acc) => includeArchived || !acc.archived)
      .map((acc) => {
        const balance_cents = balances.get(acc.id) ?? 0;
        const isCard = acc.type === "tarjeta_credito";
        const debt_cents = isCard ? Math.max(0, -balance_cents) : 0;
        const limit = Math.abs(cleanInt(acc.credit_limit_cents));
        const available_credit_cents = isCard && limit > 0 ? Math.max(0, limit - debt_cents) : 0;
        const utilization = isCard && limit > 0 ? Math.round((debt_cents / limit) * 1000) / 1000 : 0;
        return {
          ...acc,
          balance_cents,
          debt_cents,
          available_credit_cents,
          utilization,
        };
      });

    let assets_cents = 0;
    let liabilities_cents = 0;
    for (const acc of enriched) {
      if (acc.archived || !acc.include_in_net_worth) continue;
      if (acc.balance_cents >= 0) {
        assets_cents += acc.balance_cents;
      } else {
        liabilities_cents += -acc.balance_cents;
      }
    }

    return {
      accounts: enriched,
      summary: {
        assets_cents,
        liabilities_cents,
        net_worth_cents: assets_cents - liabilities_cents,
        account_count: enriched.filter((a) => !a.archived).length,
      },
    };
  }

  reconcileAccount(
    aid: string,
    actualBalanceCents: number,
    day: Date | string = todayIso(),
  ): Record<string, any> | null {
    const { accounts } = this.accountBalances(true);
    const acc = accounts.find((a) => a.id === String(aid));
    if (!acc) {
      throw new Error("Cuenta no encontrada.");
    }
    const target = cleanInt(actualBalanceCents);
    const delta = target - acc.balance_cents;
    if (delta === 0) return null;
    const type = delta > 0 ? INGRESO : GASTO;
    return this.add(day, type, Math.abs(delta), {
      account_id: acc.id,
      currency: acc.currency || this.currency(),
      what: "Ajuste de conciliación",
      reason: `Conciliación de ${acc.name}`,
      tags: ["conciliacion"],
    });
  }

  accountMovements(aid: string, limit = 100): Array<Record<string, any>> {
    const id = String(aid);
    const out: Array<Record<string, any>> = [];
    for (const d of this.allDays()) {
      const dStr = todayIso(d);
      for (const m of this.day(d)) {
        if (m.account_id === id || m.to_account_id === id) {
          out.push({ ...m, date: dStr });
        }
      }
    }
    out.sort((a, b) => {
      const dc = String(b.date || "").localeCompare(String(a.date || ""));
      if (dc !== 0) return dc;
      return String(b.created || b.id).localeCompare(String(a.created || a.id));
    });
    return limit > 0 ? out.slice(0, limit) : out;
  }

  allTags(): string[] {
    const set = new Set<string>();
    for (const d of this.allDays()) {
      for (const m of this.day(d)) {
        if (Array.isArray(m.tags)) {
          for (const t of m.tags) {
            if (t) set.add(String(t));
          }
        }
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  // ── Categories ────────────────────────────────────────────────────────

  categories(kind?: string | null, includeArchived = false): Record<string, any>[] {
    const folder = path.dirname(this.categoryPath("x"));
    const out: Record<string, any>[] = [];
    if (fs.existsSync(folder) && fs.statSync(folder).isDirectory()) {
      const files = fs.readdirSync(folder).filter((f) => f.endsWith(".json")).sort();
      for (const name of files) {
        if (isSyncConflict(name)) continue;
        const p = path.join(folder, name);
        const data = loadJson<Record<string, any>>(p);
        if (data && typeof data === "object") {
          out.push(sanitizeCategory(data, path.parse(name).name));
        }
      }
    }
    const filtered = out.filter(
      (c) => (includeArchived || !c.archived) && (kind == null || c.kind === kind),
    );
    filtered.sort((a, b) => {
      const kindA = a.kind !== GASTO ? 1 : 0;
      const kindB = b.kind !== GASTO ? 1 : 0;
      if (kindA !== kindB) return kindA - kindB;
      if (a.order !== b.order) return a.order - b.order;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
    return filtered;
  }

  categoryMap(): Record<string, Record<string, any>> {
    const map: Record<string, Record<string, any>> = {};
    for (const c of this.categories(null, true)) {
      map[c.id] = c;
    }
    return map;
  }
  category_map(): Record<string, Record<string, any>> {
    return this.categoryMap();
  }

  ensureDefaults(): boolean {
    if (this.categories(null, true).length > 0) {
      return false;
    }
    // Sin catálogo por defecto no hay nada que sembrar: no se dice que sí.
    if (DEFAULT_CATEGORIES.length === 0) {
      return false;
    }
    let n = 1;
    for (const [name, icon, colour, kind] of DEFAULT_CATEGORIES) {
      this._saveCategory(
        sanitizeCategory({
          id: slug(name),
          name,
          icon,
          colour,
          kind,
          order: n,
        }),
      );
      n += 1;
    }
    return true;
  }
  ensure_defaults(): boolean {
    return this.ensureDefaults();
  }

  _saveCategory(cat: Record<string, any>): void {
    writeJson(this.categoryPath(cat.id), sanitizeCategory(cat));
  }
  _save_category(cat: Record<string, any>): void {
    this._saveCategory(cat);
  }

  createCategory(
    name: string,
    kind: string = GASTO,
    icon = "",
    colour = "#616161",
    budgetMonthCents = 0,
    rollover = false,
  ): Record<string, any> {
    const existing = new Set(this.categories(null, true).map((c) => c.id));
    const base = slug(name);
    let cid = base;
    let n = 2;
    while (existing.has(cid)) {
      cid = `${base}-${n}`;
      n += 1;
    }
    const currentCats = this.categories(kind, true);
    const maxOrder = currentCats.length > 0 ? Math.max(...currentCats.map((c) => c.order)) : 0;
    const order = maxOrder + 1;
    const cat = sanitizeCategory({
      id: cid,
      name: name.trim() || "Categoría",
      icon,
      colour,
      kind,
      order,
      budget_month_cents: budgetMonthCents,
      ...(rollover ? { rollover: true } : {}),
    });
    const clean = sanitizeCategory(cat);
    this._saveCategory(clean);
    return clean;
  }
  create_category(
    name: string,
    kind: string = GASTO,
    icon = "",
    colour = "#616161",
    budgetMonthCents = 0,
  ): Record<string, any> {
    return this.createCategory(name, kind, icon, colour, budgetMonthCents);
  }

  updateCategory(cid: string, fields: Record<string, any>): Record<string, any> | null {
    const cat = this.categoryMap()[cid];
    if (!cat) return null;
    for (const [k, v] of Object.entries(fields)) {
      if ((CATEGORY_KEYS as readonly string[]).includes(k) && k !== "id") {
        cat[k] = v;
      }
    }
    const clean = sanitizeCategory(cat);
    this._saveCategory(clean);
    return clean;
  }
  update_category(cid: string, fields: Record<string, any>): Record<string, any> | null {
    return this.updateCategory(cid, fields);
  }

  archiveCategory(cid: string, archived = true): Record<string, any> | null {
    return this.updateCategory(cid, { archived });
  }
  archive_category(cid: string, archived = true): Record<string, any> | null {
    return this.archiveCategory(cid, archived);
  }

  /**
   * Borra la categoría moviendo su fichero a la papelera del vault. Los
   * movimientos que la usaban se quedan apuntando a un id que ya no existe y
   * se muestran como «Sin categoría»; no se reasignan ni se borran.
   */
  deleteCategory(cid: string): boolean {
    return toTrash(this.vaultRoot, this.categoryPath(String(cid)), "finanzas-categorias") !== null;
  }
  delete_category(cid: string): boolean {
    return this.deleteCategory(cid);
  }

  /**
   * Sube o baja la categoría dentro de su tipo (gastos / ingresos).
   * Intercambia el `order` con la vecina: no renumera la lista entera.
   * Devuelve false si no existe o si ya está en el borde.
   */
  moveCategory(cid: string, delta: number): boolean {
    const cat = this.categoryMap()[String(cid)];
    if (!cat || delta !== 1 && delta !== -1) return false;
    const siblings = this.categories(cat.kind as string, true);
    const i = siblings.findIndex((c) => c.id === cat.id);
    const j = i + delta;
    if (i === -1 || j < 0 || j >= siblings.length) return false;
    const other = siblings[j]!;
    const orderA = cat.order;
    const orderB = other.order;
    // Si el borde comparte order (los creados a mano pueden), renumera el tramo.
    if (orderA === orderB) {
      const ordered = [...siblings].sort((x, y) => x.order - y.order);
      ordered.forEach((c, n) => this.updateCategory(c.id, { order: n + 1 }));
      this.updateCategory(cat.id, { order: j + 1 });
      this.updateCategory(other.id, { order: i + 1 });
      return true;
    }
    this.updateCategory(cat.id, { order: orderB });
    this.updateCategory(other.id, { order: orderA });
    return true;
  }
  move_category(cid: string, delta: number): boolean {
    return this.moveCategory(cid, delta);
  }

  // ── Movements ─────────────────────────────────────────────────────────

  private _loadDay(p: string | null): Record<string, any>[] {
    if (!p) return [];
    const data = loadJson<Record<string, any>>(p, {});
    const movs = data?.movements;
    if (Array.isArray(movs)) {
      return movs.filter((m) => m && typeof m === "object").map(sanitizeMovement);
    }
    return [];
  }

  day(d: Date | string): Record<string, any>[] {
    const p = this.dayPath(d);
    const list = this._days.get(p, (path) => this._loadDay(path));
    return list.map((m) => ({
      ...m,
      attachments: [...(m.attachments || [])],
      ...(Array.isArray(m.tags) ? { tags: [...m.tags] } : {}),
      ...(Array.isArray(m.splits) ? { splits: m.splits.map((s: Record<string, any>) => ({ ...s })) } : {}),
    }));
  }

  _saveDay(d: Date | string, movements: Record<string, any>[]): void {
    const p = this.dayPath(d);
    this._days.forget(p);
    if (!movements.length) {
      if (fs.existsSync(p)) {
        fs.rmSync(p, { force: true });
      }
      return;
    }
    writeJson(p, {
      movements: movements.map(sanitizeMovement),
    });
  }
  _save_day(d: Date | string, movements: Record<string, any>[]): void {
    this._saveDay(d, movements);
  }

  add(
    d: Date | string,
    type: string,
    amountCents: number,
    fields: Record<string, any> = {},
  ): Record<string, any> {
    const nowStr = todayIso();
    const mov = sanitizeMovement({
      ...fields,
      type,
      amount_cents: amountCents,
      created: fields.created || `${nowStr}T${new Date().toTimeString().slice(0, 5)}`,
    });
    validateMovementInvariants(mov);
    const movements = this.day(d);
    movements.push(mov);
    this._saveDay(d, movements);
    if (mov.goal) {
      this.refreshGoalStatus(mov.goal);
    }
    return mov;
  }

  addBatch(
    items: Array<{
      date: Date | string;
      type: string;
      amountCents: number;
      fields?: Record<string, any>;
    }>,
  ): Array<Record<string, any>> {
    if (!items.length) return [];
    const byDay = new Map<string, Array<{ type: string; amountCents: number; fields?: Record<string, any> }>>();
    for (const item of items) {
      const dStr = typeof item.date === "string" ? item.date : todayIso(item.date);
      const list = byDay.get(dStr) ?? [];
      list.push({ type: item.type, amountCents: item.amountCents, fields: item.fields });
      byDay.set(dStr, list);
    }

    const createdMovements: Array<Record<string, any>> = [];
    const goalsToRefresh = new Set<string>();
    const nowStr = todayIso();

    for (const [dStr, dayItems] of byDay.entries()) {
      const d = parseIsoDate(dStr) || new Date();
      const movements = this.day(d);
      for (const it of dayItems) {
        const mov = sanitizeMovement({
          ...(it.fields || {}),
          type: it.type,
          amount_cents: it.amountCents,
          created: it.fields?.created || `${nowStr}T${new Date().toTimeString().slice(0, 5)}`,
        });
        validateMovementInvariants(mov);
        movements.push(mov);
        createdMovements.push({ ...mov, date: dStr });
        if (mov.goal) {
          goalsToRefresh.add(mov.goal);
        }
      }
      this._saveDay(d, movements);
    }

    for (const gid of goalsToRefresh) {
      this.refreshGoalStatus(gid);
    }

    return createdMovements;
  }

  allMovements(): Array<Record<string, any>> {
    const out: Array<Record<string, any>> = [];
    for (const d of this.allDays()) {
      const dStr = todayIso(d);
      for (const m of this.day(d)) {
        out.push({ ...m, date: dStr });
      }
    }
    return out;
  }

  get(d: Date | string, mid: string): Record<string, any> | null {
    return this.day(d).find((m) => m.id === mid) ?? null;
  }

  update(
    d: Date | string,
    mid: string,
    fields: Record<string, any> = {},
  ): Record<string, any> | null {
    const movements = this.day(d);
    for (let i = 0; i < movements.length; i++) {
      const m = movements[i]!;
      if (m.id === mid) {
        const { id: _ignored, ...cleanFields } = fields;
        Object.assign(m, cleanFields);
        for (const key of ["category", "goal", "account_id", "to_account_id", "what", "reason", "time"]) {
          if (m[key] === null || m[key] === undefined || m[key] === "") {
            delete m[key];
          }
        }
        if (m.tags !== undefined && (!Array.isArray(m.tags) || m.tags.length === 0)) {
          delete m.tags;
        }
        if (m.splits !== undefined && (!Array.isArray(m.splits) || m.splits.length === 0)) {
          delete m.splits;
        }
        const sanitized = sanitizeMovement(m);
        validateMovementInvariants(sanitized);
        movements[i] = sanitized;
        this._saveDay(d, movements);
        const goalsToRefresh = new Set([fields.goal, m.goal].filter(Boolean));
        for (const gid of goalsToRefresh) {
          this.refreshGoalStatus(gid);
        }
        return movements[i]!;
      }
    }
    return null;
  }

  move(mid: string, oldD: Date | string, newD: Date | string): Record<string, any> | null {
    const oldStr = typeof oldD === "string" ? oldD : todayIso(oldD);
    const newStr = typeof newD === "string" ? newD : todayIso(newD);
    if (oldStr === newStr) {
      return this.get(oldStr, mid);
    }
    const movements = this.day(oldStr);
    const mov = movements.find((m) => m.id === mid);
    if (!mov) return null;

    const target = this.day(newStr);
    target.push(mov);
    this._saveDay(newStr, target);
    this._saveDay(
      oldStr,
      movements.filter((m) => m.id !== mid),
    );
    return mov;
  }

  delete(d: Date | string, mid: string): boolean {
    const movements = this.day(d);
    const mov = movements.find((m) => m.id === mid);
    if (!mov) return false;
    for (const ref of mov.attachments || []) {
      removeModuleAttachment(this.vaultRoot, ref, "finanzas-adjuntos");
    }
    this._saveDay(
      d,
      movements.filter((m) => m.id !== mid),
    );
    if (mov.goal) {
      this.refreshGoalStatus(mov.goal);
    }
    return true;
  }

  // ── Ranges ────────────────────────────────────────────────────────────

  range(first: Date | string, last: Date | string): [Date, Record<string, any>][] {
    const out: [Date, Record<string, any>][] = [];
    const start = typeof first === "string" ? parseIsoDate(first) || new Date() : first;
    const end = typeof last === "string" ? parseIsoDate(last) || new Date() : last;

    let d = start;
    while (d.getTime() <= end.getTime()) {
      const p = this.dayPath(d);
      if (fs.existsSync(p)) {
        for (const m of this.day(d)) {
          out.push([new Date(d), m]);
        }
      }
      d = addDays(d, 1);
    }
    return out;
  }

  allDays(): Date[] {
    if (!fs.existsSync(this.dir) || !fs.statSync(this.dir).isDirectory()) {
      return [];
    }
    const days: Date[] = [];
    try {
      const years = fs.readdirSync(this.dir).filter((y) => /^\d{4}$/.test(y));
      for (const y of years) {
        const yPath = path.join(this.dir, y);
        if (!fs.statSync(yPath).isDirectory()) continue;
        const months = fs.readdirSync(yPath).filter((m) => /^\d{2}$/.test(m));
        for (const m of months) {
          const mPath = path.join(yPath, m);
          if (!fs.statSync(mPath).isDirectory()) continue;
          const files = fs.readdirSync(mPath).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
          for (const f of files) {
            const dateStr = path.parse(f).name;
            const parsed = parseIsoDate(dateStr);
            if (parsed) days.push(parsed);
          }
        }
      }
    } catch {
      return [];
    }
    days.sort((a, b) => a.getTime() - b.getTime());
    return days;
  }
  all_days(): Date[] {
    return this.allDays();
  }

  static weekBounds(d: Date | string): [Date, Date] {
    const dateObj = typeof d === "string" ? parseIsoDate(d) || new Date() : d;
    const monday = addDays(dateObj, -weekday(dateObj));
    return [monday, addDays(monday, 6)];
  }
  static week_bounds(d: Date | string): [Date, Date] {
    return FinanceManager.weekBounds(d);
  }

  static monthBounds(year: number, month: number): [Date, Date] {
    const daysIn = new Date(year, month, 0).getDate();
    return [new Date(year, month - 1, 1), new Date(year, month - 1, daysIn)];
  }
  static month_bounds(year: number, month: number): [Date, Date] {
    return FinanceManager.monthBounds(year, month);
  }

  week(d: Date | string): [Date, Record<string, any>][] {
    const [start, end] = FinanceManager.weekBounds(d);
    return this.range(start, end);
  }

  month(year: number, month: number): [Date, Record<string, any>][] {
    const [start, end] = FinanceManager.monthBounds(year, month);
    return this.range(start, end);
  }

  year(year: number): [Date, Record<string, any>][] {
    return this.range(new Date(year, 0, 1), new Date(year, 11, 31));
  }

  // ── Sums ──────────────────────────────────────────────────────────────

  static byCategory(
    pairs: [Date, Record<string, any>][],
    kind: string = GASTO,
  ): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [, m] of pairs) {
      if (m.type === kind) {
        if (Array.isArray(m.splits) && m.splits.length > 0) {
          for (const s of m.splits) {
            const key = s.category || "";
            out[key] = (out[key] || 0) + Math.abs(cleanInt(s.amount_cents));
          }
        } else {
          const key = m.category || "";
          out[key] = (out[key] || 0) + (m.amount_cents || 0);
        }
      }
    }
    return out;
  }

  byCategory(
    pairs: [Date, Record<string, any>][],
    kind: string = GASTO,
  ): Record<string, number> {
    return FinanceManager.byCategory(pairs, kind);
  }
  by_category(
    pairs: [Date, Record<string, any>][],
    kind = GASTO,
  ): Record<string, number> {
    return FinanceManager.byCategory(pairs, kind);
  }

  static byDay(
    pairs: [Date, Record<string, any>][],
    first: Date,
    last: Date,
  ): [Date, FinanceTotals][] {
    const days = new Map<string, Record<string, any>[]>();
    for (const [d, m] of pairs) {
      const k = todayIso(d);
      if (!days.has(k)) days.set(k, []);
      days.get(k)!.push(m);
    }
    const out: [Date, FinanceTotals][] = [];
    let cur = new Date(first);
    while (cur.getTime() <= last.getTime()) {
      const k = todayIso(cur);
      out.push([new Date(cur), totals(days.get(k) || [])]);
      cur = addDays(cur, 1);
    }
    return out;
  }
  static by_day(
    pairs: [Date, Record<string, any>][],
    first: Date,
    last: Date,
  ): [Date, FinanceTotals][] {
    return FinanceManager.byDay(pairs, first, last);
  }

  byMonth(year: number): [number, FinanceTotals][] {
    const pairs = this.year(year);
    const result: [number, FinanceTotals][] = [];
    for (let m = 1; m <= 12; m++) {
      const movs = pairs.filter(([d]) => d.getMonth() + 1 === m).map(([, mv]) => mv);
      result.push([m, totals(movs)]);
    }
    return result;
  }
  by_month(year: number): [number, FinanceTotals][] {
    return this.byMonth(year);
  }

  budgetUsed(year: number, month: number): [Record<string, any>, number, number][] {
    const spent = FinanceManager.byCategory(this.month(year, month), GASTO);
    const out: [Record<string, any>, number, number][] = [];
    for (const c of this.categories(GASTO, true)) {
      const used = spent[c.id] || 0;
      if (c.budget_month_cents || used) {
        out.push([c, used, c.budget_month_cents || 0]);
      }
    }
    return out;
  }
  budget_used(year: number, month: number): [Record<string, any>, number, number][] {
    return this.budgetUsed(year, month);
  }

  compareMonth(year: number, month: number): [FinanceTotals, FinanceTotals] {
    const prevY = month === 1 ? year - 1 : year;
    const prevM = month === 1 ? 12 : month - 1;
    const thisTot = totals(this.month(year, month).map(([, m]) => m));
    const prevTot = totals(this.month(prevY, prevM).map(([, m]) => m));
    return [thisTot, prevTot];
  }
  compare_month(year: number, month: number): [FinanceTotals, FinanceTotals] {
    return this.compareMonth(year, month);
  }

  // ── Savings goals ─────────────────────────────────────────────────────

  goals(includeDone = true): Record<string, any>[] {
    const folder = path.dirname(this.goalPath("x"));
    const out: Record<string, any>[] = [];
    if (fs.existsSync(folder) && fs.statSync(folder).isDirectory()) {
      const files = fs.readdirSync(folder).filter((f) => f.endsWith(".json")).sort();
      for (const name of files) {
        if (isSyncConflict(name)) continue;
        const p = path.join(folder, name);
        const data = loadJson<Record<string, any>>(p);
        if (data && typeof data === "object") {
          out.push(sanitizeGoal(data, path.parse(name).name));
        }
      }
    }
    const filtered = includeDone ? out : out.filter((g) => g.status !== G_DONE);
    const orderMap: Record<string, number> = { [G_ACTIVE]: 0, [G_PAUSED]: 1, [G_DONE]: 2 };
    filtered.sort((a, b) => {
      const ordA = orderMap[a.status] ?? 0;
      const ordB = orderMap[b.status] ?? 0;
      if (ordA !== ordB) return ordA - ordB;
      const deadA = a.deadline || "9999";
      const deadB = b.deadline || "9999";
      if (deadA !== deadB) return deadA.localeCompare(deadB);
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
    return filtered;
  }

  getGoal(gid: string): Record<string, any> | null {
    const data = loadJson<Record<string, any>>(this.goalPath(gid));
    return data && typeof data === "object" ? sanitizeGoal(data, gid) : null;
  }
  get_goal(gid: string): Record<string, any> | null {
    return this.getGoal(gid);
  }

  _saveGoal(goal: Record<string, any>): void {
    writeJson(this.goalPath(goal.id), sanitizeGoal(goal));
  }
  _save_goal(goal: Record<string, any>): void {
    this._saveGoal(goal);
  }

  createGoal(name: string, targetCents: number, fields: Record<string, any> = {}): Record<string, any> {
    const today = todayIso();
    const goal = sanitizeGoal({
      start: today,
      created: today,
      show_in_daily: true,
      ...fields,
      id: fields.id || newId("f"),
      name: name.trim() || "Meta de ahorro",
      target_cents: targetCents,
    });
    this._saveGoal(goal);
    return goal;
  }
  create_goal(name: string, targetCents: number, fields: Record<string, any> = {}): Record<string, any> {
    return this.createGoal(name, targetCents, fields);
  }

  updateGoal(gid: string, fields: Record<string, any>): Record<string, any> | null {
    const goal = this.getGoal(gid);
    if (!goal) return null;
    for (const [k, v] of Object.entries(fields)) {
      if ((FINANCE_GOAL_KEYS as readonly string[]).includes(k) && k !== "id") {
        goal[k] = v;
      }
    }
    this._saveGoal(goal);
    return this.getGoal(gid);
  }
  update_goal(gid: string, fields: Record<string, any>): Record<string, any> | null {
    return this.updateGoal(gid, fields);
  }

  deleteGoal(gid: string): void {
    toTrash(this.vaultRoot, this.goalPath(gid), "finanzas-metas");
  }
  delete_goal(gid: string): void {
    this.deleteGoal(gid);
  }

  // ── Recurrents ──────────────────────────────────────────────────────
  // Gastos/ingresos que se materializan solos (arriendo, salario...).
  // Un solo fichero: son pocos y viajan juntos por Syncthing.

  // ── Presupuesto global mensual ──────────────────────────────────────

  settingsPath(): string {
    return path.join(this.vaultRoot, LAYOUT.finance_settings);
  }

  /** Tope mensual de gasto. 0 = sin definir. */
  budgetMonth(): number {
    const data = loadJson<{ month_budget_cents?: unknown }>(this.settingsPath());
    return Math.abs(cleanInt(data?.month_budget_cents));
  }

  setBudgetMonth(cents: number): number {
    const v = Math.abs(cleanInt(cents));
    const existing = loadJson<Record<string, any>>(this.settingsPath()) || {};
    writeJson(this.settingsPath(), { ...existing, month_budget_cents: v });
    return v;
  }

  /** Desktop alerts for bills due soon and a projected negative balance. On unless explicitly turned off. */
  alertsEnabled(): boolean {
    const data = loadJson<{ alerts_enabled?: unknown }>(this.settingsPath());
    return data?.alerts_enabled !== false;
  }

  setAlertsEnabled(enabled: boolean): boolean {
    const existing = loadJson<Record<string, any>>(this.settingsPath()) || {};
    writeJson(this.settingsPath(), { ...existing, alerts_enabled: Boolean(enabled) });
    return Boolean(enabled);
  }

  currency(): string {
    const data = loadJson<{ currency?: unknown }>(this.settingsPath());
    return String(data?.currency || DEFAULT_CURRENCY);
  }

  setCurrency(curr: string): string {
    const c = String(curr || DEFAULT_CURRENCY).toUpperCase().trim();
    const existing = loadJson<Record<string, any>>(this.settingsPath()) || {};
    const prev = String(existing.currency || DEFAULT_CURRENCY).toUpperCase().trim();
    const next: Record<string, any> = { ...existing, currency: c };
    if (c !== prev) {
      // Drop stale FX rates denominated in the previous base currency.
      delete next.fx_rates;
    }
    writeJson(this.settingsPath(), next);
    return c;
  }

  fxRates(): Record<string, number> {
    const data = loadJson<{ fx_rates?: unknown }>(this.settingsPath());
    const raw = data && data.fx_rates && typeof data.fx_rates === "object" && !Array.isArray(data.fx_rates)
      ? (data.fx_rates as Record<string, unknown>)
      : {};
    const base = this.currency().toUpperCase().trim();
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) {
      const code = String(k || "").toUpperCase().trim();
      const rate = Number(v);
      if (!/^[A-Z]{2,8}$/.test(code) || code === base) continue;
      if (!Number.isFinite(rate) || rate <= 0) continue;
      out[code] = rate;
    }
    return out;
  }

  setFxRates(rates: Record<string, number>): Record<string, number> {
    const base = this.currency().toUpperCase().trim();
    const clean: Record<string, number> = {};
    if (rates && typeof rates === "object" && !Array.isArray(rates)) {
      for (const [k, v] of Object.entries(rates)) {
        const code = String(k || "").toUpperCase().trim();
        const rate = Number(v);
        if (!/^[A-Z]{2,8}$/.test(code) || code === base) continue;
        if (!Number.isFinite(rate) || rate <= 0) continue;
        clean[code] = rate;
      }
    }
    const existing = loadJson<Record<string, any>>(this.settingsPath()) || {};
    writeJson(this.settingsPath(), { ...existing, fx_rates: clean });
    return clean;
  }

  convertToBase(
    amountCents: number,
    fromCurrency: string,
    rates?: Record<string, number>,
  ): { converted_cents: number; rate: number; missing_rate: boolean } {
    const amt = cleanInt(amountCents);
    const base = this.currency().toUpperCase().trim();
    const from = String(fromCurrency || base).toUpperCase().trim() || base;
    if (from === base) {
      return { converted_cents: amt, rate: 1, missing_rate: false };
    }
    const map = rates ?? this.fxRates();
    const rate = map[from];
    if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
      return { converted_cents: Math.round(amt * rate), rate, missing_rate: false };
    }
    return { converted_cents: amt, rate: 1, missing_rate: true };
  }

  recurrentsPath(): string {
    return path.join(this.vaultRoot, LAYOUT.finance_recurring);
  }

  recurrents(): Record<string, any>[] {
    const data = loadJson<{ recurrents?: unknown }>(this.recurrentsPath());
    const raw = data && Array.isArray(data.recurrents) ? data.recurrents : [];
    return raw.map((r) => sanitizeRecurrent(r as Record<string, any>));
  }

  _saveRecurrents(list: Record<string, any>[]): void {
    writeJson(this.recurrentsPath(), { recurrents: list.map((r) => sanitizeRecurrent(r, r.id)) });
  }

  saveRecurrent(fields: Record<string, any>): Record<string, any> {
    const list = this.recurrents();
    const id = String(fields.id || "");
    if (id) {
      const i = list.findIndex((r) => r.id === id);
      if (i === -1) return null as unknown as Record<string, any>;
      list[i] = sanitizeRecurrent({ ...list[i], ...fields, id });
      this._saveRecurrents(list);
      return list[i]!;
    }
    const r = sanitizeRecurrent({ ...fields, id: newId("rc") });
    list.push(r);
    this._saveRecurrents(list);
    return r;
  }

  deleteRecurrent(rid: string): void {
    const list = this.recurrents().filter((r) => r.id !== String(rid));
    this._saveRecurrents(list);
  }

  // ── Reglas de Auto-Categorización ────────────────────────────────────

  rulesPath(): string {
    return path.join(this.vaultRoot, LAYOUT.finance_rules);
  }

  rules(): Record<string, any>[] {
    const data = loadJson<{ rules?: unknown }>(this.rulesPath());
    const raw = data && Array.isArray(data.rules) ? data.rules : [];
    return raw.map((r: any) => {
      const account_id = String(r.account_id || "").trim();
      const tags = sanitizeTags(r.tags);
      return {
        id: String(r.id || ""),
        pattern: String(r.pattern || "").toLowerCase().trim(),
        category: String(r.category || "").trim(),
        ...(r.type ? { type: String(r.type) } : {}),
        ...(account_id ? { account_id } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        created: r.created || todayIso(),
      };
    });
  }

  _saveRules(list: Record<string, any>[]): void {
    writeJson(this.rulesPath(), { rules: list });
  }

  saveRule(fields: Record<string, any>): Record<string, any> {
    const list = this.rules();
    const id = String(fields.id || "");
    const pattern = String(fields.pattern || "").toLowerCase().trim();
    const category = String(fields.category || "").trim();
    const type = fields.type ? String(fields.type) : undefined;
    const hasAccount = "account_id" in fields;
    const hasTags = "tags" in fields;
    const account_id = hasAccount ? String(fields.account_id || "").trim() : undefined;
    const tags = hasTags ? sanitizeTags(fields.tags) : undefined;
    if (!pattern || !category) {
      throw new Error("Patrón y categoría requeridos.");
    }
    const buildMerged = (prev: Record<string, any>) => {
      const nextAccount = hasAccount ? account_id : String(prev.account_id || "").trim();
      const nextTags = hasTags ? tags : sanitizeTags(prev.tags);
      return {
        id: prev.id,
        pattern,
        category,
        ...(type ? { type } : {}),
        ...(nextAccount ? { account_id: nextAccount } : {}),
        ...(nextTags && nextTags.length > 0 ? { tags: nextTags } : {}),
        created: prev.created || todayIso(),
      };
    };
    if (id) {
      const i = list.findIndex((r) => r.id === id);
      if (i === -1) return null as unknown as Record<string, any>;
      list[i] = buildMerged(list[i]!);
      this._saveRules(list);
      return list[i]!;
    }
    const existingIndex = list.findIndex((r) => r.pattern.toLowerCase() === pattern);
    if (existingIndex !== -1) {
      list[existingIndex] = buildMerged(list[existingIndex]!);
      this._saveRules(list);
      return list[existingIndex]!;
    }
    const r = {
      id: newId("rl"),
      pattern,
      category,
      ...(type ? { type } : {}),
      ...(account_id ? { account_id } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
      created: todayIso(),
    };
    list.push(r);
    this._saveRules(list);
    return r;
  }

  deleteRule(id: string): boolean {
    const list = this.rules();
    const filtered = list.filter((r) => r.id !== String(id));
    if (filtered.length === list.length) return false;
    this._saveRules(filtered);
    return true;
  }

  /**
   * Crea los movimientos vencidos hasta hoy. Idempotente: el id deriva del
   * recurrente y la fecha, así que repetir no duplica. `last` evita releer
   * años; el primer run no resucita más de 62 días.
   */
  runRecurrents(todayStr: string): number {
    const todayD = parseIsoDate(todayStr) ?? new Date();
    const today = todayIso(todayD);
    const backstop = todayIso(addDays(todayD, -62));
    const list = this.recurrents();
    let created = 0;
    let touched = false;
    for (const r of list) {
      if (r.archived) continue;
      const start: string = r.start || today;
      if (start > today) continue;
      const floor = r.last && r.last >= start ? todayIso(addDays(parseIsoDate(r.last) ?? todayD, 1)) : start;
      let d = floor < backstop ? backstop : floor;
      if (d < start) d = start;
      const end: string = r.end || "";
      const rule = Recurrence.parse(r.rule);
      const startD = parseIsoDate(start) ?? todayD;
      const endD = end ? (parseIsoDate(end) ?? undefined) : undefined;
      for (; d <= today; d = todayIso(addDays(parseIsoDate(d) ?? todayD, 1))) {
        if (end && d > end) break;
        const dd = parseIsoDate(d) ?? todayD;
        if (!rule.occursOn(dd, startD, endD)) continue;
        const id = `mv${d.replace(/-/g, "")}-${hash6(`${r.id}:${d}`)}`;
        if (this.get(d, id)) continue;
        this.add(d, r.type, r.amount_cents, {
          id,
          what: r.what,
          category: r.category || undefined,
          goal: r.goal || undefined,
          ...(r.account_id ? { account_id: r.account_id } : {}),
          reason: "Automático",
        });
        created++;
      }
      if (r.last !== today) {
        r.last = today;
        touched = true;
      }
    }
    if (touched) this._saveRecurrents(list);
    return created;
  }

  goalMovements(gid: string): [Date, Record<string, any>][] {
    const out: [Date, Record<string, any>][] = [];
    for (const d of this.allDays()) {
      for (const m of this.day(d)) {
        if (m.goal === gid && (m.type === AHORRO || m.type === RETIRO)) {
          out.push([d, m]);
        }
      }
    }
    return out;
  }
  goal_movements(gid: string): [Date, Record<string, any>][] {
    return this.goalMovements(gid);
  }

  saved(gid: string): number {
    let total = 0;
    for (const [, m] of this.goalMovements(gid)) {
      total += m.type === AHORRO ? m.amount_cents : -m.amount_cents;
    }
    return total;
  }

  refreshGoalStatus(gid: string): void {
    const goal = this.getGoal(gid);
    if (!goal || !goal.target_cents || goal.status === G_PAUSED) return;
    const reached = this.saved(gid) >= goal.target_cents;
    const status = reached ? G_DONE : G_ACTIVE;
    if (status !== goal.status) {
      goal.status = status;
      this._saveGoal(goal);
    }
  }
  refresh_goal_status(gid: string): void {
    this.refreshGoalStatus(gid);
  }

  history(gid: string): {
    days: [Date, number, Record<string, any>[]][];
    months: [string, number][];
  } {
    const daysMap = new Map<string, { date: Date; movs: Record<string, any>[] }>();
    for (const [d, m] of this.goalMovements(gid)) {
      const k = todayIso(d);
      if (!daysMap.has(k)) daysMap.set(k, { date: d, movs: [] });
      daysMap.get(k)!.movs.push(m);
    }
    const sortedKeys = Array.from(daysMap.keys()).sort();
    const rows: [Date, number, Record<string, any>[]][] = [];
    const monthsMap = new Map<string, number>();

    for (const k of sortedKeys) {
      const item = daysMap.get(k)!;
      let net = 0;
      for (const m of item.movs) {
        net += m.type === AHORRO ? m.amount_cents : -m.amount_cents;
      }
      rows.push([item.date, net, item.movs]);
      const monthKey = k.slice(0, 7);
      monthsMap.set(monthKey, (monthsMap.get(monthKey) || 0) + net);
    }

    const months = Array.from(monthsMap.entries()).sort(([a], [b]) => a.localeCompare(b));
    return { days: rows, months };
  }

  _period(goal: Record<string, any>, d: Date): [Date, Date] {
    if (goal.cadence?.period === "week") {
      return FinanceManager.weekBounds(d);
    }
    return FinanceManager.monthBounds(d.getFullYear(), d.getMonth() + 1);
  }

  dueChecks(d: Date | string): [Record<string, any>, boolean, string[]][] {
    const dateObj = typeof d === "string" ? parseIsoDate(d) || new Date() : d;
    const out: [Record<string, any>, boolean, string[]][] = [];

    for (const goal of this.goals(false)) {
      if (!goal.show_in_daily || goal.status !== G_ACTIVE) continue;
      const startStr = goal.start ? parseDay(goal.start) : null;
      const startDate = startStr ? parseIsoDate(startStr) : null;
      if (startDate && dateObj.getTime() < startDate.getTime()) continue;

      const cadence = goal.cadence;
      let first: Date;
      let last: Date;
      if (cadence?.mode === "period") {
        [first, last] = this._period(goal, dateObj);
      } else {
        if (!Recurrence.parse(cadence?.rule).occursOn(dateObj, startDate)) {
          continue;
        }
        first = last = dateObj;
      }

      const ids = this.range(first, last)
        .filter(([, m]) => m.goal === goal.id && m.type === AHORRO)
        .map(([, m]) => m.id);

      out.push([goal, ids.length > 0, ids]);
    }
    return out;
  }
  due_checks(d: Date | string): [Record<string, any>, boolean, string[]][] {
    return this.dueChecks(d);
  }

  pace(
    gid: string,
    today?: Date | null,
  ): {
    saved: number;
    remaining: number;
    per_day: number | null;
    per_week: number | null;
    per_month: number | null;
    days_left: number | null;
  } {
    const todayObj = today || new Date();
    const todayMidnight = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate());
    const goal = this.getGoal(gid);
    const saved = this.saved(gid);
    const remaining = goal ? Math.max(0, goal.target_cents - saved) : 0;
    const out: {
      saved: number;
      remaining: number;
      per_day: number | null;
      per_week: number | null;
      per_month: number | null;
      days_left: number | null;
    } = {
      saved,
      remaining,
      per_day: null,
      per_week: null,
      per_month: null,
      days_left: null,
    };

    const deadlineStr = goal?.deadline ? parseDay(goal.deadline) : null;
    const deadline = deadlineStr ? parseIsoDate(deadlineStr) : null;
    if (deadline) {
      const msDiff = deadline.getTime() - todayMidnight.getTime();
      const days = Math.round(msDiff / 86400000) + 1;
      out.days_left = days - 1;
      if (days > 0 && remaining > 0) {
        out.per_day = Math.ceil(remaining / days);
        out.per_week = Math.ceil((remaining * 7) / days);
        out.per_month = Math.ceil((remaining * 30) / days);
      }
    }
    return out;
  }

  projection(gid: string, today?: Date | null): Date | null {
    const todayObj = today || new Date();
    const todayMidnight = new Date(todayObj.getFullYear(), todayObj.getMonth(), todayObj.getDate());
    const goal = this.getGoal(gid);
    if (!goal) return null;
    const remaining = goal.target_cents - this.saved(gid);
    if (remaining <= 0) return todayMidnight;

    const first = addDays(todayMidnight, -29);
    let recent = 0;
    for (const [d, m] of this.goalMovements(gid)) {
      if (d.getTime() >= first.getTime()) {
        recent += m.type === AHORRO ? m.amount_cents : -m.amount_cents;
      }
    }
    if (recent <= 0) return null;
    const daysAhead = Math.ceil((remaining * 30) / recent);
    return addDays(todayMidnight, daysAhead);
  }

  generalSavings(): number {
    let total = 0;
    for (const d of this.allDays()) {
      for (const m of this.day(d)) {
        if (!m.goal) {
          if (m.type === AHORRO) total += m.amount_cents;
          else if (m.type === RETIRO) total -= m.amount_cents;
        }
      }
    }
    return total;
  }
  general_savings(): number {
    return this.generalSavings();
  }

  search(
    pairs: [Date, Record<string, any>][],
    query = "",
    kind = "",
    category = "",
    accountId = "",
    tag = "",
  ): [Date, Record<string, any>][] {
    const q = (query || "").trim().toLowerCase();
    const normTag = (tag || "").trim().replace(/^#+/, "").trim().toLowerCase();
    const accId = (accountId || "").trim();
    const out: [Date, Record<string, any>][] = [];
    for (const [d, m] of pairs) {
      if (kind && m.type !== kind) continue;
      if (category) {
        const matchesDirect = (m.category || "") === category;
        const matchesSplit =
          Array.isArray(m.splits) && m.splits.some((s: any) => (s.category || "") === category);
        if (!matchesDirect && !matchesSplit) continue;
      }
      if (accId && m.account_id !== accId && m.to_account_id !== accId) continue;
      if (normTag) {
        const tags = Array.isArray(m.tags) ? m.tags : [];
        if (!tags.includes(normTag)) continue;
      }
      if (q) {
        const tagsText = Array.isArray(m.tags) ? m.tags.join(" ") : "";
        const splitsText = Array.isArray(m.splits)
          ? m.splits.map((s: any) => s.note || "").join(" ")
          : "";
        const text = `${m.what || ""} ${m.reason || ""} ${tagsText} ${splitsText}`.toLowerCase();
        if (!text.includes(q)) continue;
      }
      out.push([d, m]);
    }
    return out;
  }
}

export class FinanceCalendarSource {
  prefix = "saving:";
  manager: FinanceManager;

  constructor(manager: FinanceManager) {
    this.manager = manager;
  }

  occurrences(first: Date, last: Date): Record<string, Occurrence[]> {
    const today = new Date();
    const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const out: Record<string, Occurrence[]> = {};

    const minDate = addDays(todayMidnight, -31);
    const maxDate = addDays(todayMidnight, 62);

    let d = first > minDate ? first : minDate;
    const end = last < maxDate ? last : maxDate;

    while (d.getTime() <= end.getTime()) {
      const dIso = todayIso(d);
      for (const [goal, checked] of this.manager.dueChecks(d)) {
        if (goal.cadence?.mode === "period") {
          const firstDayOfPeriod = this.manager._period(goal, d)[0];
          if (dIso !== todayIso(firstDayOfPeriod)) {
            continue;
          }
        }
        if (!out[dIso]) out[dIso] = [];
        out[dIso]!.push(
          new Occurrence(
            `${this.prefix}${goal.id}`,
            `Ahorro ${goal.name}`,
            "saving",
            new Date(d),
            null,
            null,
            goal.colour,
            [{ type: "finance_goal", id: goal.id }],
            checked,
            "finanzas",
            false,
          ),
        );
      }
      d = addDays(d, 1);
    }
    return out;
  }

  setDone(d: Date, occurrenceId: string, done: boolean): void {
    const gid = occurrenceId.startsWith(this.prefix)
      ? occurrenceId.slice(this.prefix.length)
      : occurrenceId.replace(/^[^:]+:/, "");
    const goal = this.manager.getGoal(gid);
    if (!goal) return;
    if (done) {
      this.manager.add(d, AHORRO, goal.suggested_cents, {
        goal: gid,
        what: `Ahorro ${goal.name}`,
      });
    } else {
      for (const m of this.manager.day(d)) {
        if (m.goal === gid && m.type === AHORRO) {
          this.manager.delete(d, m.id);
        }
      }
    }
  }
  set_done(d: Date, occurrenceId: string, done: boolean): void {
    this.setDone(d, occurrenceId, done);
  }
}
