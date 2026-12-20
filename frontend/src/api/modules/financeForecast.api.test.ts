import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../../core/errors.js";
import { buildFinanceCoachPrompt } from "../../core/financeCoachPrompt.js";
import { AppState } from "../appState.js";
import { financeApi } from "./finance.js";
import { financeCoachApi } from "./financeCoach.js";

describe("financeApi — Phase 4 wealth forecast, account APR/min, and Coach context", () => {
  let tmpDir: string;
  let app: AppState;
  let api: ReturnType<typeof financeApi>;
  let coach: ReturnType<typeof financeCoachApi>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_fin_p4_api_"));
    app = new AppState(tmpDir);
    api = financeApi(app);
    coach = financeCoachApi(app);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("persists and clears apr_bps and min_payment_cents on credit cards", () => {
    const card = api.fin_account_save("", {
      name: "Visa Oro",
      type: "tarjeta_credito",
      initial_balance_cents: -150000,
      credit_limit_cents: 500000,
      apr_bps: 2800,
      min_payment_cents: 7500,
    })!;
    expect(card.apr_bps).toBe(2800);
    expect(card.min_payment_cents).toBe(7500);

    const cleared = api.fin_account_save(card.id, {
      apr_bps: 0,
      min_payment_cents: 0,
    })!;
    expect("apr_bps" in cleared).toBe(false);
    expect("min_payment_cents" in cleared).toBe(false);
  });

  it("returns wealth forecast with overrides, cash flow filter, and Coach summaries", () => {
    const bank = api.fin_account_save("", {
      name: "Banco",
      type: "banco",
      initial_balance_cents: 100000,
    })!;
    const cardA = api.fin_account_save("", {
      name: "Card A",
      type: "tarjeta_credito",
      initial_balance_cents: -100000,
      apr_bps: 600,
      min_payment_cents: 5000,
    })!;
    const cardB = api.fin_account_save("", {
      name: "Card B",
      type: "tarjeta_credito",
      initial_balance_cents: -300000,
      apr_bps: 2400,
      min_payment_cents: 10000,
    })!;

    api.fin_recurring_save("", {
      type: "gasto",
      amount_cents: 40000,
      what: "Servicios",
      account_id: bank.id,
      rule: "monthly:10",
      start: "2026-01-01",
    });

    expect(() => api.fin_wealth_forecast({ account_id: "missing" })).toThrow(ApiError);

    const fc = api.fin_wealth_forecast({
      today: "2026-05-01",
      months: 6,
      horizon_days: 90,
      extra_debt_cents: 15000,
      debt_overrides: {
        [cardB.id]: { apr_bps: 3000 },
      },
    });
    expect(fc.net_worth_history.points).toHaveLength(6);
    expect(fc.cash_flow.horizon_days).toBe(90);
    expect(fc.cash_flow.starting_balance_cents).toBe(100000);
    expect(fc.debt_plan.debts.find((d) => d.account_id === cardB.id)?.apr_bps).toBe(3000);
    expect(fc.debt_plan.interest_saved_cents).toBeGreaterThan(0);
    expect(fc.debt_plan.avalanche.payoff_order.map((p) => p.account_id)).toContain(cardA.id);

    const ctx = coach.fin_coach_context();
    expect(ctx.cashFlow30d).toBeDefined();
    expect(ctx.debtSummary?.total_debt_cents).toBe(400000);
  });

  it("flags unpayable debt in Coach context and prompt instead of reporting 1 month", () => {
    api.fin_account_save("", {
      name: "Trap Card",
      type: "tarjeta_credito",
      initial_balance_cents: -1000000,
      apr_bps: 3600,
      min_payment_cents: 1000,
    });

    const ctx = coach.fin_coach_context();
    expect(ctx.debtSummary?.unpayable).toBe(true);
    const prompt = buildFinanceCoachPrompt(ctx);
    expect(prompt).toContain("impagable");
    expect(prompt).not.toContain("Avalancha: 1 meses");
  });
});
