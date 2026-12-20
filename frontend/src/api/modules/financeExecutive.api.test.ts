import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { todayIso } from "../../core/dates.js";
import { ApiError } from "../../core/errors.js";
import { buildFinanceCoachPrompt } from "../../core/financeCoachPrompt.js";
import { AppState } from "../appState.js";
import { financeApi } from "./finance.js";
import { financeCoachApi } from "./financeCoach.js";

const mockSendMultimodalChat = vi.fn();
const mockSendChat = vi.fn();

vi.mock("../appConfig.js", async () => {
  const actual = await vi.importActual<typeof import("../appConfig.js")>("../appConfig.js");
  return {
    ...actual,
    AppConfig: {
      ...actual.AppConfig,
      get_ai_config: () => ({
        provider: "openai",
        model: "gpt-4o",
        api_key: "sk-test",
        base_url: "https://api.openai.com/v1",
      }),
    },
  };
});

vi.mock("../../core/aiClient.js", async () => {
  const actual = await vi.importActual<typeof import("../../core/aiClient.js")>("../../core/aiClient.js");
  return {
    ...actual,
    supportsImageInput: () => true,
    sendMultimodalChat: (...args: unknown[]) => mockSendMultimodalChat(...args),
    sendChat: (...args: unknown[]) => mockSendChat(...args),
  };
});

import { financeReceiptApi } from "./financeReceipt.js";

describe("financeApi — Phase 5 executive dashboard, FX rates, and universal auto-rules", () => {
  let tmpDir: string;
  let app: AppState;
  let api: ReturnType<typeof financeApi>;
  let coach: ReturnType<typeof financeCoachApi>;
  let receipts: ReturnType<typeof financeReceiptApi>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_fin_p5_api_"));
    app = new AppState(tmpDir);
    api = financeApi(app);
    coach = financeCoachApi(app);
    receipts = financeReceiptApi(app);
    mockSendMultimodalChat.mockReset();
    mockSendChat.mockReset();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("validates currency & FX rates and serves executive dashboard", () => {
    expect(() => api.fin_currency_set("123")).toThrow(ApiError);
    expect(() => api.fin_fx_rates_set({ EUR: -1 })).toThrow(ApiError);

    expect(api.fin_currency_set("usd")).toEqual({ currency: "USD" });
    expect(api.fin_fx_rates_set({ eur: 1.12, USD: 5 })).toEqual({
      base_currency: "USD",
      fx_rates: { EUR: 1.12 },
    });

    const bank = api.fin_account_save("", { name: "USD Bank", type: "banco", currency: "USD", initial_balance_cents: 500000 })!;
    api.fin_account_save("", { name: "EUR Cash", type: "efectivo", currency: "EUR", initial_balance_cents: 100000 });
    const today = todayIso();
    const curMonthPrefix = today.slice(0, 7);
    api.fin_add(`${curMonthPrefix}-01`, { type: "ingreso", amount_cents: 300000, what: "Sueldo", account_id: bank.id });
    api.fin_add(`${curMonthPrefix}-04`, { type: "gasto", amount_cents: 150000, what: "Arriendo", account_id: bank.id });

    const dash = api.fin_executive_dashboard(`${curMonthPrefix}-15`);
    expect(dash.base_currency).toBe("USD");
    expect(dash.savings.month_savings_rate_pct).toBe(50);
    // USD 500k + 300k - 150k = 650k; EUR 100k * 1.12 = 112k -> 762k
    expect(dash.multi_currency.consolidated_net_worth_cents).toBe(762000);

    const ctx = coach.fin_coach_context();
    expect(ctx.executive).toBeDefined();
    expect(buildFinanceCoachPrompt(ctx)).toContain("Indicadores ejecutivos");
  });

  it("persists/clears account_id & tags on rules and applies them to scanned receipts", async () => {
    const bank = api.fin_account_save("", { name: "Banco", type: "banco", initial_balance_cents: 200000 })!;
    const food = api.fin_category_save("", { name: "Comida", kind: "gasto", icon: "🍔", colour: "#f97316" })!;
    const other = api.fin_category_save("", { name: "Otros", kind: "gasto", icon: "📦", colour: "#64748b" })!;

    expect(() =>
      api.fin_rules_save({ pattern: "uber eats", category: food.id, account_id: "missing" }),
    ).toThrow(ApiError);

    const saved = api.fin_rules_save({
      pattern: "uber eats",
      category: food.id,
      type: "gasto",
      account_id: bank.id,
      tags: ["Delivery", "#cena"],
    });
    expect(saved.account_id).toBe(bank.id);
    expect(saved.tags).toEqual(["delivery", "cena"]);

    // Scanned receipt gets explicit rule category, account, and merged tags
    mockSendMultimodalChat.mockResolvedValue(
      JSON.stringify({
        merchant: "Uber Eats Bogotá",
        date: "2026-06-15",
        time: "20:30",
        total: 25.5,
        currency: "USD",
        type: "gasto",
        suggested_category_id: other.id,
        suggested_account_id: "",
        tags: ["recibo"],
        items: [],
        confidence: "high",
        notes: "",
      }),
    );

    const scanned = await receipts.fin_receipt_scan("data:image/png;base64,iVBORw0KGgo=");
    expect(scanned.suggested_category_id).toBe(food.id);
    expect(scanned.suggested_account_id).toBe(bank.id);
    expect(scanned.tags).toEqual(["recibo", "delivery", "cena"]);

    // Clearing optional rule fields omits keys on disk
    const cleared = api.fin_rules_save({
      id: saved.id,
      pattern: "uber eats",
      category: food.id,
      type: "gasto",
      account_id: "",
      tags: [],
    });
    expect("account_id" in cleared).toBe(false);
    expect("tags" in cleared).toBe(false);
  });

  it("converts foreign-currency scanned receipts via fx_rates or flags fx_missing", async () => {
    api.fin_currency_set("USD");
    const food = api.fin_category_save("", { name: "Comida", kind: "gasto", icon: "🍔", colour: "#f97316" })!;

    // 1. Missing rate -> preserves raw amount and flags fx_missing
    mockSendMultimodalChat.mockResolvedValueOnce(
      JSON.stringify({
        merchant: "Almuerzo Bogotá",
        date: "2026-06-15",
        time: "13:00",
        total: 40000,
        currency: "COP",
        type: "gasto",
        suggested_category_id: food.id,
        suggested_account_id: "",
        tags: [],
        items: [{ name: "Corrientazo", amount: 40000, category_id: food.id }],
        confidence: "high",
        notes: "",
      }),
    );

    const missing = await receipts.fin_receipt_scan("data:image/png;base64,iVBORw0KGgo=");
    expect(missing.fx_missing).toBe(true);
    expect(missing.original_currency).toBe("COP");
    expect(missing.original_total_cents).toBe(4000000);
    expect(missing.total_cents).toBe(4000000);
    expect(missing.currency).toBe("COP");

    // 2. With FX rate configured (1 COP = 0.00025 USD) -> converts total and items
    api.fin_fx_rates_set({ COP: 0.00025 });
    mockSendMultimodalChat.mockResolvedValueOnce(
      JSON.stringify({
        merchant: "Almuerzo Bogotá",
        date: "2026-06-15",
        time: "13:00",
        total: 40000,
        currency: "COP",
        type: "gasto",
        suggested_category_id: food.id,
        suggested_account_id: "",
        tags: [],
        items: [{ name: "Corrientazo", amount: 40000, category_id: food.id }],
        confidence: "high",
        notes: "",
      }),
    );

    const converted = await receipts.fin_receipt_scan("data:image/png;base64,iVBORw0KGgo=");
    expect(converted.fx_missing).toBe(false);
    expect(converted.fx_rate_applied).toBe(0.00025);
    expect(converted.currency).toBe("USD");
    expect(converted.total_cents).toBe(1000);
    expect(converted.items[0]?.amount_cents).toBe(1000);
    expect(converted.original_currency).toBe("COP");
    expect(converted.original_total_cents).toBe(4000000);
  });
});
