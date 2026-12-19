import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AHORRO,
  FinanceManager,
  GASTO,
  INGRESO,
  RETIRO,
  sanitizeTags,
  totals,
  TRANSFERENCIA,
} from "./financeManager";

const D1 = new Date(2026, 8, 10);
const D2 = new Date(2026, 8, 14);

describe("Finance Phase 1 — Accounts, Transfers, Credit Cards, Splits, Tags", () => {
  let tempDir: string;
  let fm: FinanceManager;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-finance-acc-test-"));
    fm = new FinanceManager(tempDir);
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("persists accounts under .notevault/finanzas/cuentas and supports CRUD", () => {
    const bank = fm.createAccount("Banco Principal", "banco", {
      icon: "🏦",
      colour: "#22c55e",
      initial_balance_cents: 100000,
    });
    const cash = fm.createAccount("Efectivo", "efectivo", {
      initial_balance_cents: 5000,
    });

    expect(fs.existsSync(fm.accountPath(bank.id))).toBe(true);
    expect(fm.accounts()).toHaveLength(2);
    expect(fm.getAccount(cash.id)?.name).toBe("Efectivo");

    const updated = fm.updateAccount(bank.id, { name: "Banco Ahorros", notes: "Cuenta nómina" });
    expect(updated?.name).toBe("Banco Ahorros");
    expect(updated?.notes).toBe("Cuenta nómina");

    // Duplicate name gets unique slug id
    const dup = fm.createAccount("Efectivo", "efectivo");
    expect(dup.id).not.toBe(cash.id);
  });

  it("deletes unreferenced accounts to trash and archives referenced ones", () => {
    const unused = fm.createAccount("Temporal", "billetera");
    const used = fm.createAccount("Banco", "banco");

    fm.add(D1, GASTO, 2500, { account_id: used.id, what: "Café" });

    expect(fm.deleteAccount(unused.id)).toEqual({ action: "deleted" });
    expect(fs.existsSync(fm.accountPath(unused.id))).toBe(false);
    expect(fm.getAccount(unused.id)).toBeNull();

    expect(fm.deleteAccount(used.id)).toEqual({ action: "archived" });
    expect(fm.getAccount(used.id)?.archived).toBe(true);
    expect(fm.accounts(false)).toHaveLength(0);
    expect(fm.accounts(true)).toHaveLength(1);
    expect(fm.deleteAccount("nonexistent")).toEqual({ action: "missing" });
  });

  it("computes balances, credit card metrics, and net worth accurately", () => {
    const bank = fm.createAccount("Banco", "banco", { initial_balance_cents: 200000 });
    const card = fm.createAccount("Visa", "tarjeta_credito", {
      initial_balance_cents: -30000,
      credit_limit_cents: 100000,
      cutoff_day: 15,
      due_day: 5,
    });
    const excluded = fm.createAccount("Fondo Terceros", "ahorro", {
      initial_balance_cents: 500000,
      include_in_net_worth: false,
    });

    fm.add(D1, INGRESO, 50000, { account_id: bank.id, what: "Pago" });
    fm.add(D1, GASTO, 10000, { account_id: bank.id, what: "Mercado" });
    fm.add(D1, AHORRO, 20000, { account_id: bank.id, what: "Reserva" });
    fm.add(D1, RETIRO, 5000, { account_id: bank.id, what: "Retiro" });
    fm.add(D2, GASTO, 20000, { account_id: card.id, what: "Cena" });
    // Pay $150 toward card from bank
    fm.add(D2, TRANSFERENCIA, 15000, { account_id: bank.id, to_account_id: card.id, what: "Pago Visa" });

    const { accounts, summary } = fm.accountBalances();
    const bankBal = accounts.find((a) => a.id === bank.id)!;
    const cardBal = accounts.find((a) => a.id === card.id)!;
    const exclBal = accounts.find((a) => a.id === excluded.id)!;

    // bank: 200000 + 50000 - 10000 - 20000 + 5000 - 15000 = 210000
    expect(bankBal.balance_cents).toBe(210000);
    // card: -30000 - 20000 + 15000 = -35000
    expect(cardBal.balance_cents).toBe(-35000);
    expect(cardBal.debt_cents).toBe(35000);
    expect(cardBal.available_credit_cents).toBe(65000);
    expect(cardBal.utilization).toBe(0.35);
    expect(exclBal.balance_cents).toBe(500000);

    // Net worth excludes `excluded`
    expect(summary).toEqual({
      assets_cents: 210000,
      liabilities_cents: 35000,
      net_worth_cents: 175000,
      account_count: 3,
    });
  });

  it("enforces transfer invariants and keeps totals unaffected", () => {
    const a = fm.createAccount("A", "banco", { initial_balance_cents: 10000 });
    const b = fm.createAccount("B", "efectivo", { initial_balance_cents: 2000 });

    expect(() => fm.add(D1, TRANSFERENCIA, 1000, { account_id: a.id })).toThrow();
    expect(() => fm.add(D1, TRANSFERENCIA, 1000, { account_id: a.id, to_account_id: a.id })).toThrow();

    const tr = fm.add(D1, TRANSFERENCIA, 3000, {
      account_id: a.id,
      to_account_id: b.id,
      category: "should-strip",
      goal: "should-strip",
      splits: [{ category: "x", amount_cents: 3000 }],
      what: "Retiro cajero",
    });

    expect(tr.category).toBeUndefined();
    expect(tr.goal).toBeUndefined();
    expect(tr.splits).toBeUndefined();

    const t = totals(fm.day(D1));
    expect(t.transferencia).toBe(3000);
    expect(t.gasto).toBe(0);
    expect(t.ingreso).toBe(0);
    expect(t.neto).toBe(0);
    expect(t.disponible).toBe(0);
    expect(t.balance).toBe(0);

    expect(fm.accountMovements(a.id)).toHaveLength(1);
    expect(fm.accountMovements(b.id)).toHaveLength(1);
  });

  it("reconciles account balances with adjustment movements", () => {
    const bank = fm.createAccount("Banco", "banco", { initial_balance_cents: 10000 });
    const card = fm.createAccount("Card", "tarjeta_credito", { initial_balance_cents: -20000 });

    expect(fm.reconcileAccount(bank.id, 10000, D1)).toBeNull();

    const up = fm.reconcileAccount(bank.id, 12500, D1);
    expect(up?.type).toBe(INGRESO);
    expect(up?.amount_cents).toBe(2500);
    expect(up?.tags).toEqual(["conciliacion"]);

    const down = fm.reconcileAccount(card.id, -23000, D2);
    expect(down?.type).toBe(GASTO);
    expect(down?.amount_cents).toBe(3000);

    const { accounts } = fm.accountBalances();
    expect(accounts.find((a) => a.id === bank.id)?.balance_cents).toBe(12500);
    expect(accounts.find((a) => a.id === card.id)?.balance_cents).toBe(-23000);
  });

  it("validates split transactions and distributes byCategory/budgetUsed without double counting", () => {
    const food = fm.createCategory("Comida", GASTO, "🍔", "#f97316", 50000);
    const home = fm.createCategory("Hogar", GASTO, "🏠", "#38bdf8", 30000);

    expect(() =>
      fm.add(D1, GASTO, 10000, {
        splits: [{ category: food.id, amount_cents: 6000 }],
      }),
    ).toThrow();

    expect(() =>
      fm.add(D1, AHORRO, 10000, {
        splits: [{ category: food.id, amount_cents: 10000 }],
      }),
    ).toThrow();

    const m = fm.add(D1, GASTO, 15000, {
      category: food.id,
      what: "Supermercado",
      splits: [
        { category: food.id, amount_cents: 10000, note: "Frutas" },
        { category: home.id, amount_cents: 5000, note: "Detergente" },
      ],
    });

    expect(m.splits).toHaveLength(2);
    const byCat = FinanceManager.byCategory(fm.month(2026, 9), GASTO);
    expect(byCat[food.id]).toBe(10000);
    expect(byCat[home.id]).toBe(5000);

    const budgets = fm.budgetUsed(2026, 9);
    const foodBudget = budgets.find(([c]) => c.id === food.id);
    const homeBudget = budgets.find(([c]) => c.id === home.id);
    expect(foodBudget?.[1]).toBe(10000);
    expect(homeBudget?.[1]).toBe(5000);
  });

  it("normalizes tags, lists allTags, and filters in search", () => {
    const bank = fm.createAccount("Banco", "banco");
    expect(sanitizeTags([" #Viaje ", "viaje", "COMIDA", "", "#"])).toEqual(["viaje", "comida"]);

    fm.add(D1, GASTO, 4000, {
      account_id: bank.id,
      what: "Taxi",
      tags: ["#Viaje", "Trabajo"],
    });
    fm.add(D2, GASTO, 10000, {
      what: "Compra",
      splits: [{ category: "otros", amount_cents: 10000, note: "Detergente eco" }],
      tags: ["casa"],
    });

    expect(fm.allTags()).toEqual(["casa", "trabajo", "viaje"]);
    const pairs = fm.month(2026, 9);
    expect(fm.search(pairs, "", "", "", bank.id, "")).toHaveLength(1);
    expect(fm.search(pairs, "", "", "", "", "#trabajo")).toHaveLength(1);
    expect(fm.search(pairs, "detergente", "", "", "", "")).toHaveLength(1);
    expect(fm.search(pairs, "", "", "otros", "", "")).toHaveLength(1);
  });

  it("omits new optional fields for legacy movements", () => {
    const m = fm.add(D1, GASTO, 500, { what: "Legacy", tags: [], splits: [] });
    const raw = JSON.parse(fs.readFileSync(fm.dayPath(D1), "utf-8")).movements[0];
    expect(raw.id).toBe(m.id);
    expect("account_id" in raw).toBe(false);
    expect("to_account_id" in raw).toBe(false);
    expect("tags" in raw).toBe(false);
    expect("splits" in raw).toBe(false);
  });
});
