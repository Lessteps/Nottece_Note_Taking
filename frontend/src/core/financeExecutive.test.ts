import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { computeExecutiveDashboard } from "./financeExecutive.js";
import { FinanceManager } from "./financeManager.js";
import { matchAutoRule } from "./financeRules.js";
import { suggestCategory } from "../lib/csvParser.js";

describe("financeExecutive & financeRules (Phase 5)", () => {
  let tmpDir: string;
  let fm: FinanceManager;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_fin_p5_"));
    fm = new FinanceManager(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("manages FX rates without wiping budget/currency and converts accurately", () => {
    fm.setCurrency("USD");
    fm.setBudgetMonth(120000);
    const saved = fm.setFxRates({ eur: 1.1, USD: 99, bad: -2, cop: 0.00025 });
    expect(saved).toEqual({ EUR: 1.1, COP: 0.00025 });
    expect(fm.currency()).toBe("USD");
    expect(fm.budgetMonth()).toBe(120000);

    expect(fm.convertToBase(10000, "USD")).toEqual({ converted_cents: 10000, rate: 1, missing_rate: false });
    expect(fm.convertToBase(10000, "EUR")).toEqual({ converted_cents: 11000, rate: 1.1, missing_rate: false });
    expect(fm.convertToBase(10000, "ARS")).toEqual({ converted_cents: 10000, rate: 1, missing_rate: true });

    // Switching base currency must clear stale FX rates denominated in the old base
    fm.setCurrency("EUR");
    expect(fm.fxRates()).toEqual({});
    expect(fm.budgetMonth()).toBe(120000);
    expect(fm.convertToBase(10000, "COP").missing_rate).toBe(true);
  });

  it("uses matchAutoRule in CSV suggestCategory (longest match and type filtering)", () => {
    const cats = [
      { id: "transporte", name: "Transporte" },
      { id: "comida", name: "Comida" },
    ];
    const rules = [
      { pattern: "uber", category: "transporte", type: "gasto" as const },
      { pattern: "uber eats", category: "comida", type: "gasto" as const },
    ];
    expect(suggestCategory("Pedido Uber Eats", cats, rules, "gasto").category).toBe("comida");
    expect(suggestCategory("Reembolso Uber Eats", cats, rules, "ingreso").matchedRule).toBe(false);
  });

  it("matches longest auto-rule pattern respecting type and persists/clears account_id & tags", () => {
    const r1 = fm.saveRule({ pattern: "Uber", category: "transporte", type: "gasto" });
    expect("account_id" in r1).toBe(false);
    expect("tags" in r1).toBe(false);

    const r2 = fm.saveRule({
      pattern: "Uber Eats",
      category: "comida",
      type: "gasto",
      account_id: "visa",
      tags: ["Delivery", "#noche"],
    });
    expect(r2.account_id).toBe("visa");
    expect(r2.tags).toEqual(["delivery", "noche"]);

    const rules = fm.rules() as any;
    expect(matchAutoRule(rules, "Pedido Uber Eats cena", "gasto")?.category).toBe("comida");
    expect(matchAutoRule(rules, "Viaje Uber aeropuerto", "gasto")?.category).toBe("transporte");
    expect(matchAutoRule(rules, "Reembolso Uber", "ingreso")).toBeNull();

    const cleared = fm.saveRule({
      id: r2.id,
      pattern: "Uber Eats",
      category: "comida",
      type: "gasto",
      account_id: "",
      tags: [],
    });
    expect("account_id" in cleared).toBe(false);
    expect("tags" in cleared).toBe(false);
  });

  it("computes savings rate, emergency runway, multi-currency consolidation, merchants, and anomalies", () => {
    fm.setCurrency("USD");
    fm.setFxRates({ EUR: 1.1 });

    const food = fm.createCategory("Comida", "gasto", "🍔", "#f97316", 50000);
    const tech = fm.createCategory("Tech", "gasto", "💻", "#38bdf8", 0);

    const usdBank = fm.createAccount("USD Bank", "banco", { currency: "USD", initial_balance_cents: 600000 });
    fm.createAccount("EUR Savings", "ahorro", { currency: "EUR", initial_balance_cents: 100000 });
    fm.createAccount("ARS Wallet", "billetera", { currency: "ARS", initial_balance_cents: 50000 });

    // Prior 3 months: ~$100,000 burn/mo across small transactions
    for (const m of ["2026-03", "2026-04", "2026-05"]) {
      fm.add(`${m}-01`, "ingreso", 200000, { what: "Salario", account_id: usdBank.id });
      fm.add(`${m}-05`, "gasto", 20000, { category: food.id, what: "Super", account_id: usdBank.id });
      fm.add(`${m}-12`, "gasto", 20000, { category: food.id, what: "Super", account_id: usdBank.id });
    }

    // Current month (2026-06): income 200000, food spike (80000 vs 40000 avg -> 2x), large tx (70000)
    fm.add("2026-06-01", "ingreso", 200000, { what: "Salario", account_id: usdBank.id });
    fm.add("2026-06-03", "gasto", 40000, { category: food.id, what: "Supermercado", account_id: usdBank.id });
    fm.add("2026-06-07", "gasto", 40000, { category: food.id, what: "supermercado", account_id: usdBank.id });
    fm.add("2026-06-10", "gasto", 70000, { category: tech.id, what: "Monitor", account_id: usdBank.id });

    fm.saveRule({ pattern: "super", category: food.id, type: "gasto" });

    const dash = computeExecutiveDashboard(fm, "2026-06-15");
    expect(dash.base_currency).toBe("USD");
    expect(dash.savings.month_income_cents).toBe(200000);
    expect(dash.savings.month_expense_cents).toBe(150000);
    expect(dash.savings.month_savings_rate_pct).toBe(25);
    expect(dash.savings.avg3m_savings_rate_pct).toBeGreaterThan(25);

    // Multi-currency consolidation: USD (600k + 200k*4 - 40k*3 - 150k = 1,130k) + EUR (110k) + ARS (50k fallback)
    expect(dash.multi_currency.missing_currencies).toEqual(["ARS"]);
    expect(dash.multi_currency.by_currency.map((c) => c.currency)).toEqual(["USD", "ARS", "EUR"]);
    expect(dash.runway.status).toBe("strong");
    expect(dash.runway.runway_months).toBeGreaterThan(6);

    // Top merchants merged case-insensitively
    expect(dash.top_merchants[0]!.merchant.toLowerCase()).toBe("supermercado");
    expect(dash.top_merchants[0]!.total_cents).toBe(80000);
    expect(dash.top_merchants[0]!.count).toBe(2);

    // Both category spike (Comida 2x) and large transaction (Monitor 3.5x) flagged
    expect(dash.anomalies.some((a) => a.kind === "category_spike" && a.category_id === food.id)).toBe(true);
    expect(dash.anomalies.some((a) => a.kind === "large_transaction")).toBe(true);
    expect(dash.active_rules_count).toBe(1);
  });
});
