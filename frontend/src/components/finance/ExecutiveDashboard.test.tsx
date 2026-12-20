// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinExecutiveDashboard, FinMeta } from "../../lib/types";

const finExecutiveDashboard = vi.fn<(day?: string) => Promise<FinExecutiveDashboard>>();
const finFxRatesSet = vi.fn<(rates: Record<string, number>) => Promise<unknown>>(async (rates) => ({
  base_currency: "USD",
  fx_rates: rates,
}));
const finCurrencySet = vi.fn<(currency: string) => Promise<{ currency: string }>>(async (currency) => ({ currency }));
const finWealthForecast = vi.fn<(opts?: unknown) => Promise<unknown>>();

vi.mock("../../lib/bridge", () => ({
  api: {
    finExecutiveDashboard: (day?: string) => finExecutiveDashboard(day),
    finFxRatesSet: (rates: Record<string, number>) => finFxRatesSet(rates),
    finCurrencySet: (currency: string) => finCurrencySet(currency),
    finWealthForecast: (opts?: unknown) => finWealthForecast(opts),
    finMeta: vi.fn(),
    finSidebar: vi.fn(),
    finRecurringRun: vi.fn(async () => ({ created: 0 })),
  },
}));

import { useFinance } from "../../store/finance";
import { ExecutiveDashboard } from "./ExecutiveDashboard";

const META: FinMeta = {
  types: ["gasto", "ingreso", "ahorro", "retiro", "transferencia"],
  type_labels: {
    gasto: "Gasto",
    ingreso: "Ingreso",
    ahorro: "Ahorro",
    retiro: "Retiro",
    transferencia: "Transferencia",
  },
  type_colours: {
    gasto: "#f2555a",
    ingreso: "#4ade80",
    ahorro: "#eab308",
    retiro: "#ff9632",
    transferencia: "#38bdf8",
  },
  goal_statuses: ["Activa", "En pausa", "Cumplida"],
  currency: "USD",
  categories: [],
  goals: [],
  accounts: [],
  account_types: ["efectivo", "banco", "tarjeta_credito", "ahorro", "inversion", "billetera"],
  tags: ["mensual"],
};

const DASH: FinExecutiveDashboard = {
  today: "2026-06-15",
  month: "2026-06",
  base_currency: "USD",
  fx_rates: { EUR: 1.1 },
  savings: {
    month_income_cents: 300000,
    month_expense_cents: 180000,
    month_net_saved_cents: 120000,
    month_explicit_saved_cents: 50000,
    month_savings_rate_pct: 40,
    avg3m_savings_rate_pct: 32.5,
  },
  runway: {
    liquid_assets_cents: 1080000,
    avg_monthly_burn_cents: 180000,
    runway_months: 6,
    status: "strong",
  },
  multi_currency: {
    consolidated_assets_cents: 1190000,
    consolidated_liabilities_cents: 0,
    consolidated_net_worth_cents: 1190000,
    by_currency: [
      {
        currency: "USD",
        account_count: 1,
        native_assets_cents: 1080000,
        native_liabilities_cents: 0,
        native_net_cents: 1080000,
        converted_net_cents: 1080000,
        rate: 1,
        missing_rate: false,
      },
      {
        currency: "EUR",
        account_count: 1,
        native_assets_cents: 100000,
        native_liabilities_cents: 0,
        native_net_cents: 100000,
        converted_net_cents: 110000,
        rate: 1.1,
        missing_rate: false,
      },
      {
        currency: "ARS",
        account_count: 1,
        native_assets_cents: 50000,
        native_liabilities_cents: 0,
        native_net_cents: 50000,
        converted_net_cents: 50000,
        rate: 1,
        missing_rate: true,
      },
    ],
    missing_currencies: ["ARS"],
  },
  top_merchants: [
    {
      merchant: "Supermercado",
      total_cents: 90000,
      count: 3,
      share_pct: 50,
      primary_category_id: "comida",
    },
  ],
  anomalies: [
    {
      id: "spike:comida",
      kind: "category_spike",
      severity: "high",
      title: "Pico en Comida",
      detail: "2.3x sobre el promedio de los últimos 3 meses",
      amount_cents: 90000,
      baseline_cents: 39000,
      ratio: 2.3,
      category_id: "comida",
    },
  ],
  active_rules_count: 4,
};

describe("ExecutiveDashboard view (Resumen ejecutivo)", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    finExecutiveDashboard.mockReset();
    finFxRatesSet.mockClear();
    finCurrencySet.mockClear();
    finWealthForecast.mockReset();
    finWealthForecast.mockRejectedValue(new Error("no history"));
    finExecutiveDashboard.mockResolvedValue(DASH);
    useFinance.setState({
      meta: META,
      loaded: true,
      version: 1,
      view: "resumen",
      changed: vi.fn(async () => undefined),
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    host.remove();
    vi.unstubAllGlobals();
  });

  it("shows the net-worth hero with its trend and delta when history loads, and degrades without it", async () => {
    finWealthForecast.mockResolvedValue({
      net_worth_history: {
        has_accounts: true,
        months: 12,
        points: [
          { month: "2026-10", label: "Oct", assets_cents: 100, liabilities_cents: 0, net_worth_cents: 100 },
          { month: "2026-11", label: "Nov", assets_cents: 120, liabilities_cents: 0, net_worth_cents: 120 },
          { month: "2026-12", label: "Dic", assets_cents: 150, liabilities_cents: 0, net_worth_cents: 150 },
        ],
        current_net_worth_cents: 150,
        delta_cents: 50,
        delta_pct: 50,
        prev_month_delta_cents: 30,
      },
    });
    await act(async () => {
      root.render(<ExecutiveDashboard />);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(host.querySelector("[data-networth-trend]")).not.toBeNull();
    expect(host.textContent).toContain("▲");
    expect(host.textContent).toContain("Flujo del mes");
  });

  it("renders the hero without a trend curve when history is unavailable", async () => {
    await act(async () => {
      root.render(<ExecutiveDashboard />);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(host.textContent).toContain("Patrimonio consolidado");
    expect(host.querySelector("[data-networth-trend]")).toBeNull();
  });

  it("renders KPI tiles, anomalies, top merchants, and multi-currency missing rate banner", async () => {
    await act(async () => {
      root.render(<ExecutiveDashboard />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const text = host.textContent ?? "";
    expect(text).toContain("Resumen ejecutivo");
    expect(text).toContain("40%");
    expect(text).toContain("6 m");
    expect(text).toContain("Pico en Comida");
    expect(text).toContain("Alta");
    expect(text).toContain("Supermercado (3)");
    expect(host.querySelector("[data-missing-fx-banner]")).not.toBeNull();
    expect(text).toContain("ARS");
    expect(text).toContain("4");
  });

  it("opens FX rate editor and saves updated rates", async () => {
    await act(async () => {
      root.render(<ExecutiveDashboard />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const fxBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Tasas de cambio"),
    )!;
    await act(async () => {
      fxBtn.click();
    });

    const arsInput = host.querySelector('input[aria-label="Tasa ARS"]') as HTMLInputElement;
    expect(arsInput).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(arsInput, "0.001");
      arsInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const saveBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Guardar tasas"),
    )!;
    await act(async () => {
      saveBtn.click();
      await Promise.resolve();
    });

    expect(finFxRatesSet).toHaveBeenCalledWith({ EUR: 1.1, ARS: 0.001 });
  });

  it("renders calm empty states when there are no anomalies or merchants", async () => {
    finExecutiveDashboard.mockResolvedValue({
      ...DASH,
      anomalies: [],
      top_merchants: [],
      multi_currency: { ...DASH.multi_currency, missing_currencies: [] },
    });

    await act(async () => {
      root.render(<ExecutiveDashboard />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const text = host.textContent ?? "";
    expect(text).toContain("Sin gastos inusuales detectados este mes.");
    expect(text).toContain("Aún no hay gastos con detalle este mes.");
    expect(host.querySelector("[data-missing-fx-banner]")).toBeNull();
  });
});
