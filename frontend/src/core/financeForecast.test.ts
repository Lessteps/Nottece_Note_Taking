import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  computeCashFlowForecast,
  computeDebtPayoffPlan,
  computeNetWorthHistory,
  computeWealthForecast,
  simulateDebtStrategy,
} from "./financeForecast.js";
import { FinanceManager, sanitizeAccount } from "./financeManager.js";

describe("financeForecast", () => {
  let tmpDir: string;
  let fm: FinanceManager;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_fin_p4_"));
    fm = new FinanceManager(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("omits apr_bps and min_payment_cents when zero/unset and persists positive values", () => {
    const legacy = sanitizeAccount({ id: "a1", name: "Banco", type: "banco" });
    expect("apr_bps" in legacy).toBe(false);
    expect("min_payment_cents" in legacy).toBe(false);

    const card = fm.createAccount("Visa", "tarjeta_credito", {
      initial_balance_cents: -100000,
      credit_limit_cents: 300000,
      apr_bps: 2400,
      min_payment_cents: 5000,
    });
    expect(card.apr_bps).toBe(2400);
    expect(card.min_payment_cents).toBe(5000);

    const cleared = fm.updateAccount(card.id, { apr_bps: 0, min_payment_cents: 0 })!;
    expect("apr_bps" in cleared).toBe(false);
    expect("min_payment_cents" in cleared).toBe(false);
  });

  it("computes historical net worth across year boundary matching accountBalances()", () => {
    const empty = computeNetWorthHistory(fm, "2026-02-15", 6);
    expect(empty.has_accounts).toBe(false);
    expect(empty.points).toHaveLength(6);
    expect(empty.current_net_worth_cents).toBe(0);

    const bank = fm.createAccount("Banco", "banco", { initial_balance_cents: 100000 });
    const card = fm.createAccount("Visa", "tarjeta_credito", { initial_balance_cents: -20000 });
    fm.createAccount("Oculta", "ahorro", { initial_balance_cents: 500000, include_in_net_worth: false });
    fm.createAccount("Vieja", "efectivo", { initial_balance_cents: 300000, archived: true });

    fm.add("2025-11-10", "ingreso", 50000, { account_id: bank.id, what: "Sueldo Nov" });
    fm.add("2025-12-20", "gasto", 10000, { account_id: card.id, what: "Regalo" });
    // Transfer should not change net worth
    fm.add("2026-01-05", "transferencia", 15000, {
      account_id: bank.id,
      to_account_id: card.id,
      what: "Pago Visa",
    });
    fm.add("2026-02-02", "gasto", 5000, { account_id: bank.id, what: "Cafe" });

    const history = computeNetWorthHistory(fm, "2026-02-15", 4);
    expect(history.has_accounts).toBe(true);
    expect(history.points.map((p) => p.month)).toEqual([
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
    // 2025-11: bank 150000, card -20000 -> 130000
    expect(history.points[0]!.net_worth_cents).toBe(130000);
    // 2025-12: bank 150000, card -30000 -> 120000
    expect(history.points[1]!.net_worth_cents).toBe(120000);
    // 2026-01: transfer keeps net worth at 120000 (bank 135000, card -15000)
    expect(history.points[2]!.net_worth_cents).toBe(120000);
    // 2026-02: bank 130000, card -15000 -> 115000
    expect(history.points[3]!.net_worth_cents).toBe(115000);
    expect(history.delta_cents).toBe(-15000);
    expect(history.prev_month_delta_cents).toBe(-5000);

    const live = fm.accountBalances(false);
    expect(history.current_net_worth_cents).toBe(live.summary.net_worth_cents);
  });

  it("simulates Avalanche vs Snowball with freed minimum rollover and unpayable guard", () => {
    const debts = [
      { account_id: "small", name: "Small Low APR", debt_cents: 100000, apr_bps: 600, min_payment_cents: 5000 },
      { account_id: "big", name: "Big High APR", debt_cents: 500000, apr_bps: 2800, min_payment_cents: 15000 },
    ];

    const avalanche = simulateDebtStrategy(debts, 20000, "avalanche", "2026-05-01");
    const snowball = simulateDebtStrategy(debts, 20000, "snowball", "2026-05-01");

    expect(avalanche.unpayable).toBe(false);
    expect(snowball.unpayable).toBe(false);
    expect(avalanche.total_interest_cents).toBeLessThan(snowball.total_interest_cents);
    expect(snowball.payoff_order[0]!.account_id).toBe("small");
    expect(avalanche.payoff_order[0]!.account_id).toBe("big");

    // 0% APR terminates cleanly
    const zeroApr = simulateDebtStrategy(
      [{ account_id: "z", name: "Zero", debt_cents: 10000, apr_bps: 0, min_payment_cents: 5000 }],
      0,
      "avalanche",
      "2026-05-01",
    );
    expect(zeroApr.months_to_free).toBe(2);
    expect(zeroApr.total_interest_cents).toBe(0);

    // Unpayable guard prevents infinite loop
    const unpayable = simulateDebtStrategy(
      [{ account_id: "u", name: "Trap", debt_cents: 1000000, apr_bps: 3600, min_payment_cents: 1000 }],
      0,
      "avalanche",
      "2026-05-01",
    );
    expect(unpayable.unpayable).toBe(true);
    expect(unpayable.payoff_date).toBeNull();

    // Plan integration with estimated minimum payment
    fm.createAccount("Visa", "tarjeta_credito", { initial_balance_cents: -200000, apr_bps: 2400 });
    const plan = computeDebtPayoffPlan(fm, "2026-05-01", 10000);
    expect(plan.debts).toHaveLength(1);
    expect(plan.debts[0]!.min_payment_estimated).toBe(true);
    expect(plan.total_debt_cents).toBe(200000);
  });

  it("projects 30/90-day cash flow strictly after today with account filtering and negative alert", () => {
    const bank = fm.createAccount("Banco", "banco", { initial_balance_cents: 50000 });
    const wallet = fm.createAccount("Efectivo", "efectivo", { initial_balance_cents: 10000 });
    const visa = fm.createAccount("Visa", "tarjeta_credito", { initial_balance_cents: -20000 });
    const oldAcc = fm.createAccount("Vieja", "banco", { initial_balance_cents: 9000, archived: true });

    // Rule due TODAY should NOT be counted in future cash flow
    fm.saveRecurrent({
      type: "gasto",
      amount_cents: 30000,
      what: "Hoy",
      rule: "monthly:1",
      start: "2026-01-01",
      account_id: bank.id,
    });
    // Recurring rules on a credit card or archived account must NOT affect consolidated liquid cash flow
    fm.saveRecurrent({
      type: "gasto",
      amount_cents: 2500,
      what: "Netflix TC",
      rule: "monthly:8",
      start: "2026-01-01",
      account_id: visa.id,
    });
    fm.saveRecurrent({
      type: "gasto",
      amount_cents: 4000,
      what: "Cargo cuenta archivada",
      rule: "monthly:9",
      start: "2026-01-01",
      account_id: oldAcc.id,
    });
    // Rent due on the 10th pushes consolidated balance negative (-20000 on 2026-05-10)
    fm.saveRecurrent({
      type: "gasto",
      amount_cents: 80000,
      what: "Arriendo",
      rule: "monthly:10",
      start: "2026-01-01",
      account_id: bank.id,
    });
    // Salary due on the 15th recovers balance (+120000)
    fm.saveRecurrent({
      type: "ingreso",
      amount_cents: 120000,
      what: "Salario",
      rule: "monthly:15",
      start: "2026-01-01",
      account_id: bank.id,
    });

    const cf30 = computeCashFlowForecast(fm, "2026-05-01", 30);
    expect(cf30.starting_balance_cents).toBe(60000); // bank + wallet, excludes card
    expect(cf30.goes_negative).toBe(true);
    expect(cf30.first_negative_date).toBe("2026-05-10");
    expect(cf30.lowest_balance_cents).toBe(-20000);
    expect(cf30.ending_balance_cents).toBe(100000); // 60k - 80k + 120k (excludes card & archived rules)
    expect(cf30.events.some((e) => e.date === "2026-05-01")).toBe(false);
    expect(cf30.events.some((e) => e.title === "Netflix TC")).toBe(false);
    expect(cf30.events.some((e) => e.title === "Cargo cuenta archivada")).toBe(false);
    expect(cf30.per_account).toHaveLength(2);

    const cfArchived = computeCashFlowForecast(fm, "2026-05-01", 30, oldAcc.id);
    expect(cfArchived.starting_balance_cents).toBe(9000);
    expect(cfArchived.ending_balance_cents).toBe(5000);

    const cfWallet = computeCashFlowForecast(fm, "2026-05-01", 30, wallet.id);
    expect(cfWallet.starting_balance_cents).toBe(10000);
    expect(cfWallet.ending_balance_cents).toBe(10000);
    expect(cfWallet.goes_negative).toBe(false);

    const cf90 = computeWealthForecast(fm, { today: "2026-05-01", horizon_days: 90 });
    expect(cf90.cash_flow.horizon_days).toBe(90);
    expect(cf90.cash_flow.points).toHaveLength(91);
  });
});
