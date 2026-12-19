import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { todayIso } from "../../core/dates.js";
import { ApiError } from "../../core/errors.js";
import { AppState } from "../appState.js";
import { financeApi } from "./finance.js";
import { financeCoachApi } from "./financeCoach.js";

describe("financeApi — Phase 1 accounts, transfers, splits, tags", () => {
  let tmpDir: string;
  let app: AppState;
  let api: ReturnType<typeof financeApi>;
  let coach: ReturnType<typeof financeCoachApi>;
  let today: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_fin_p1_api_"));
    app = new AppState(tmpDir);
    api = financeApi(app);
    coach = financeCoachApi(app);
    today = todayIso();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("manages accounts, balances, reconciliation, and deletion policy", () => {
    const bank = api.fin_account_save("", {
      name: "Banco",
      type: "banco",
      colour: "#22c55e",
      initial_balance_cents: 100000,
    })!;
    const card = api.fin_account_save("", {
      name: "Visa",
      type: "tarjeta_credito",
      colour: "#f97316",
      initial_balance_cents: -20000,
      credit_limit_cents: 100000,
      cutoff_day: 15,
      due_day: 5,
    })!;

    expect(api.fin_meta().accounts).toHaveLength(2);
    expect(api.fin_meta().account_types).toContain("tarjeta_credito");

    // Transfer from bank to card
    api.fin_add(today, {
      type: "transferencia",
      amount_cents: 10000,
      account_id: bank.id,
      to_account_id: card.id,
      what: "Pago tarjeta",
      tags: ["#Tarjeta", "mensual"],
    });

    const bal = api.fin_accounts();
    expect(bal.summary).toEqual({
      assets_cents: 90000,
      liabilities_cents: 10000,
      net_worth_cents: 80000,
      account_count: 2,
    });
    expect(api.fin_sidebar().accounts_summary).toEqual(bal.summary);
    expect(api.fin_account_movements(card.id)).toHaveLength(1);
    expect(api.fin_tags()).toEqual(["mensual", "tarjeta"]);

    // Reconcile bank balance upward
    const rec = api.fin_account_reconcile(bank.id, 95000, today);
    expect(rec.movement?.type).toBe("ingreso");
    expect(rec.movement?.amount_cents).toBe(5000);

    // Deleting referenced account archives it
    expect(api.fin_account_delete(bank.id)).toEqual({ action: "archived" });
    expect(api.fin_accounts(false).accounts).toHaveLength(1);

    // Deleting unreferenced account removes it
    const temp = api.fin_account_save("", { name: "Temp", type: "efectivo" })!;
    expect(api.fin_account_delete(temp.id)).toEqual({ action: "deleted" });
  });

  it("validates transfers, splits, and extended search filters", () => {
    const food = api.fin_category_save("", { name: "Comida", kind: "gasto", icon: "🍔", colour: "#f97316" })!;
    const home = api.fin_category_save("", { name: "Hogar", kind: "gasto", icon: "🏠", colour: "#38bdf8" })!;
    const acc = api.fin_account_save("", { name: "Billetera", type: "efectivo" })!;

    expect(() =>
      api.fin_add(today, {
        type: "transferencia",
        amount_cents: 1000,
        account_id: acc.id,
        to_account_id: acc.id,
      }),
    ).toThrow(ApiError);

    expect(() =>
      api.fin_add(today, {
        type: "gasto",
        amount_cents: 10000,
        splits: [{ category: food.id, amount_cents: 4000 }],
      }),
    ).toThrow(ApiError);

    api.fin_add(today, {
      type: "gasto",
      amount_cents: 10000,
      account_id: acc.id,
      what: "Super",
      tags: ["semana"],
      splits: [
        { category: food.id, amount_cents: 6000, note: "Frutas" },
        { category: home.id, amount_cents: 4000, note: "Jabón" },
      ],
    });

    expect(api.fin_search("", "", "", 0, acc.id, "").total).toBe(1);
    expect(api.fin_search("", "", "", 0, "", "semana").total).toBe(1);
    expect(api.fin_search("jabón", "", "", 0, "", "").total).toBe(1);
    expect(api.fin_search("", "", home.id, 0, "", "").total).toBe(1);

    const exported = api.fin_export_all();
    expect(exported.accounts).toHaveLength(1);

    const ctx = coach.fin_coach_context();
    expect(ctx.accounts).toHaveLength(1);
    expect(ctx.netWorth?.liabilities_cents).toBe(10000);
    expect(ctx.categories.find((c) => c.name === "Comida")?.spent_cents).toBe(6000);
    expect(ctx.categories.find((c) => c.name === "Hogar")?.spent_cents).toBe(4000);

    // Regression S3: clearing splits via fin_update and changing split movement type to ahorro
    const created = api.fin_search("", "", "", 0, acc.id, "").movements[0]!;
    const cleared = api.fin_update(today, String(created.id), {
      type: "gasto",
      amount_cents: 8000,
      category: food.id,
      splits: [],
    });
    expect("splits" in cleared).toBe(false);

    // Re-add splits then convert to ahorro without passing splits
    api.fin_update(today, String(created.id), {
      type: "gasto",
      amount_cents: 8000,
      splits: [
        { category: food.id, amount_cents: 5000 },
        { category: home.id, amount_cents: 3000 },
      ],
    });
    const converted = api.fin_update(today, String(created.id), {
      type: "ahorro",
      amount_cents: 8000,
      goal: "",
    });
    expect(converted.type).toBe("ahorro");
    expect("splits" in converted).toBe(false);
  });
});
