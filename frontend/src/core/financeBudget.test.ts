import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  computeBudgetOverview,
  computeCategoryRollover,
  computeEnvelopes,
  computeSafeToSpend,
  computeUpcomingObligations,
} from "./financeBudget";
import { FinanceManager, GASTO, INGRESO } from "./financeManager";

describe("Finance Phase 3 — Smart Budgets, Rollover & Upcoming Obligations", () => {
  let tempDir: string;
  let fm: FinanceManager;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-finance-budget-"));
    fm = new FinanceManager(tempDir);
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("computes category rollover cleanly across months and clamps overspend to 0", () => {
    const food = fm.createCategory("Comida", GASTO, "🍔", "#f97316", 30000, true);
    // Fresh category with no history -> 0 rollover
    expect(computeCategoryRollover(fm, food.id, 30000, 2026, 3)).toBe(0);

    // Jan (year wrap from 2025-12): spend 22000 of 30000 -> +8000 carry
    fm.add("2025-12-10", GASTO, 22000, { category: food.id });
    expect(computeCategoryRollover(fm, food.id, 30000, 2026, 1)).toBe(8000);

    // Jan 2026: spend 20000 of 30000 (carry 8000 + 10000 = 18000)
    fm.add("2026-01-15", GASTO, 20000, { category: food.id });
    expect(computeCategoryRollover(fm, food.id, 30000, 2026, 2)).toBe(18000);

    // Feb 2026: spend 60000 (overspends budget + carry) -> clamp carry to 0
    fm.add("2026-02-05", GASTO, 30000, { category: food.id });
    fm.add("2026-02-20", GASTO, 30000, {
      splits: [{ category: food.id, amount_cents: 30000 }],
    });
    expect(computeCategoryRollover(fm, food.id, 30000, 2026, 3)).toBe(0);

    // Envelopes expose effective budget
    fm.add("2026-03-02", GASTO, 5000, { category: food.id });
    const env = computeEnvelopes(fm, 2026, 3).find((e) => e.category.id === food.id)!;
    expect(env.rollover_cents).toBe(0);
    expect(env.effective_budget_cents).toBe(30000);
    expect(env.used_cents).toBe(5000);
    expect(env.remaining_cents).toBe(25000);
  });

  it("computes Safe-to-Spend across all 4 bases and tight/over statuses", () => {
    // No budget, no income -> unconfigured
    expect(computeSafeToSpend(fm, "2026-04-21").basis).toBe("none");
    expect(computeSafeToSpend(fm, "2026-04-21").status).toBe("unconfigured");

    // Income fallback
    fm.add("2026-04-01", INGRESO, 100000);
    expect(computeSafeToSpend(fm, "2026-04-21").basis).toBe("income");

    // Category budgets override income
    const rent = fm.createCategory("Renta", GASTO, "🏠", "#38bdf8", 50000);
    expect(computeSafeToSpend(fm, "2026-04-21").basis).toBe("category_budgets");

    // Month budget overrides category budgets
    fm.setBudgetMonth(100000);
    fm.add("2026-04-10", GASTO, 40000, { category: rent.id });
    fm.saveRecurrent({
      type: GASTO,
      amount_cents: 10000,
      what: "Netflix",
      rule: "monthly:25",
      start: "2026-01-01",
    });

    // April has 30 days; on Apr 21 there are 10 days left (21..30)
    // remaining = 100000 - 40000 - 10000 = 50000 -> 5000/day
    const s = computeSafeToSpend(fm, "2026-04-21");
    expect(s.basis).toBe("month_budget");
    expect(s.days_remaining).toBe(10);
    expect(s.spent_so_far_cents).toBe(40000);
    expect(s.committed_upcoming_cents).toBe(10000);
    expect(s.safe_month_cents).toBe(50000);
    expect(s.safe_today_cents).toBe(5000);
    expect(s.status).toBe("ok");

    // Tight (< 15% of 100000)
    fm.add("2026-04-21", GASTO, 40000);
    expect(computeSafeToSpend(fm, "2026-04-21").status).toBe("tight");

    // Over (< 0)
    fm.add("2026-04-21", GASTO, 20000);
    expect(computeSafeToSpend(fm, "2026-04-21").status).toBe("over");
  });

  it("computes upcoming obligations, annualized totals, short-month card clamping, and preserves recurrent account_id", () => {
    const bank = fm.createAccount("Banco", "banco", { initial_balance_cents: 200000 });
    fm.createAccount("Visa", "tarjeta_credito", {
      initial_balance_cents: -45000,
      credit_limit_cents: 100000,
      cutoff_day: 31, // clamps to Feb 28 in 2026!
      due_day: 25,
    });
    fm.saveRecurrent({
      type: GASTO,
      amount_cents: 1500,
      what: "Spotify",
      account_id: bank.id,
      rule: "monthly:24",
      start: "2026-01-01",
    });

    const { upcoming, fixed_summary } = computeUpcomingObligations(fm, "2026-02-22", 10);
    expect(fixed_summary.monthly_expense_cents).toBe(1500);
    expect(fixed_summary.annual_expense_cents).toBe(18000);

    const recItem = upcoming.find((u) => u.kind === "recurring")!;
    expect(recItem.date).toBe("2026-02-24");
    expect(recItem.account_id).toBe(bank.id);

    const dueItem = upcoming.find((u) => u.kind === "card_due")!;
    expect(dueItem.date).toBe("2026-02-25");
    expect(dueItem.urgent).toBe(true);
    expect(dueItem.amount_cents).toBe(45000);

    const cutoffItem = upcoming.find((u) => u.kind === "card_cutoff")!;
    expect(cutoffItem.date).toBe("2026-02-28");

    // Materialize recurrent and check account_id preserved
    const created = fm.runRecurrents("2026-02-25");
    expect(created).toBeGreaterThanOrEqual(1);
    const feb24 = fm.day("2026-02-24").find((m) => m.what === "Spotify");
    expect(feb24?.account_id).toBe(bank.id);

    const overview = computeBudgetOverview(fm, "2026-02-22");
    expect(overview.upcoming.length).toBeGreaterThanOrEqual(3);
  });
});
