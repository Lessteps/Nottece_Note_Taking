import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../../core/errors.js";
import { AppState } from "../appState.js";
import { financeApi } from "./finance.js";
import { financeCoachApi } from "./financeCoach.js";

describe("financeApi — Phase 3 smart budgets, rollover, and recurring accounts", () => {
  let tmpDir: string;
  let app: AppState;
  let api: ReturnType<typeof financeApi>;
  let coach: ReturnType<typeof financeCoachApi>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_fin_p3_api_"));
    app = new AppState(tmpDir);
    api = financeApi(app);
    coach = financeCoachApi(app);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("persists rollover on categories, enriches fin_month_extras, and returns fin_budget_overview", () => {
    const food = api.fin_category_save("", {
      name: "Comida",
      kind: "gasto",
      icon: "🍔",
      colour: "#f97316",
      budget_month_cents: 30000,
      rollover: true,
    })!;
    expect(food.rollover).toBe(true);

    // Previous month spend 20000 of 30000 -> +10000 rollover
    api.fin_add("2026-04-12", { type: "gasto", amount_cents: 20000, category: food.id, what: "Super" });
    api.fin_add("2026-05-03", { type: "gasto", amount_cents: 5000, category: food.id, what: "Almuerzo" });

    const extras = api.fin_month_extras(2026, 5);
    const row = extras.budgets.find((b) => b.category.id === food.id)!;
    expect(row.rollover_cents).toBe(10000);
    expect(row.effective_budget_cents).toBe(40000);

    const overview = api.fin_budget_overview("2026-05-10");
    expect(overview.safe_to_spend.basis).toBe("category_budgets");
    expect(overview.safe_to_spend.ceiling_cents).toBe(40000);
    expect(overview.envelopes[0]?.remaining_cents).toBe(35000);

    // Toggle rollover off removes the key from disk
    const updated = api.fin_category_save(food.id, {
      name: "Comida",
      icon: "🍔",
      colour: "#f97316",
      budget_month_cents: 30000,
      rollover: false,
    })!;
    expect("rollover" in updated).toBe(false);
  });

  it("validates account_id on recurrents and includes safeToSpend in Coach context", () => {
    expect(() =>
      api.fin_recurring_save("", {
        type: "gasto",
        amount_cents: 1000,
        what: "Netflix",
        account_id: "missing-account",
        rule: "monthly:15",
      }),
    ).toThrow(ApiError);

    const bank = api.fin_account_save("", {
      name: "Banco",
      type: "banco",
      colour: "#22c55e",
      initial_balance_cents: 200000,
    })!;

    const rec = api.fin_recurring_save("", {
      type: "gasto",
      amount_cents: 1500,
      what: "Netflix",
      account_id: bank.id,
      rule: "monthly:15",
      start: "2026-01-01",
    });
    expect(rec.account_id).toBe(bank.id);

    const cleared = api.fin_recurring_save(rec.id, {
      type: "gasto",
      amount_cents: 1500,
      what: "Netflix",
      account_id: "",
      rule: "monthly:15",
      start: "2026-01-01",
    });
    expect("account_id" in cleared).toBe(false);

    api.fin_budget_set(100000);
    const ctx = coach.fin_coach_context();
    expect(ctx.safeToSpend?.basis).toBe("month_budget");
    expect(typeof ctx.upcomingDueCount).toBe("number");
  });
});
