// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinMeta, FinWealthForecast } from "../../lib/types";

const finWealthForecast = vi.fn<(opts?: Record<string, unknown>) => Promise<FinWealthForecast>>();

vi.mock("../../lib/bridge", () => ({
  api: {
    finWealthForecast: (opts?: Record<string, unknown>) => finWealthForecast(opts),
    finMeta: vi.fn(),
    finSidebar: vi.fn(),
    finRecurringRun: vi.fn(async () => ({ created: 0 })),
  },
}));

import { useFinance } from "../../store/finance";
import { Forecast } from "./Forecast";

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
  accounts: [
    {
      id: "banco",
      name: "Banco Principal",
      type: "banco",
      icon: "🏦",
      colour: "#22c55e",
      currency: "USD",
      initial_balance_cents: 100000,
      credit_limit_cents: 0,
      cutoff_day: 0,
      due_day: 0,
      include_in_net_worth: true,
      order: 1,
      archived: false,
      notes: "",
      created: "2026-01-01",
    },
    {
      id: "visa",
      name: "Visa",
      type: "tarjeta_credito",
      icon: "💳",
      colour: "#f97316",
      currency: "USD",
      initial_balance_cents: -200000,
      credit_limit_cents: 500000,
      cutoff_day: 15,
      due_day: 5,
      apr_bps: 2800,
      min_payment_cents: 10000,
      include_in_net_worth: true,
      order: 2,
      archived: false,
      notes: "",
      created: "2026-01-01",
    },
  ],
  account_types: ["efectivo", "banco", "tarjeta_credito", "ahorro", "inversion", "billetera"],
  tags: ["mensual"],
};

const FORECAST: FinWealthForecast = {
  today: "2026-10-02",
  net_worth_history: {
    has_accounts: true,
    months: 12,
    points: [
      { month: "2026-09", label: "Sep 26", assets_cents: 100000, liabilities_cents: 220000, net_worth_cents: -120000 },
      { month: "2026-10", label: "Oct 26", assets_cents: 120000, liabilities_cents: 200000, net_worth_cents: -80000 },
    ],
    current_net_worth_cents: -80000,
    delta_cents: 40000,
    delta_pct: 33.3,
    prev_month_delta_cents: 40000,
  },
  cash_flow: {
    horizon_days: 30,
    account_id: "",
    has_accounts: true,
    starting_balance_cents: 100000,
    ending_balance_cents: 40000,
    total_inflows_cents: 50000,
    total_outflows_cents: 110000,
    net_change_cents: -60000,
    lowest_balance_cents: -15000,
    lowest_balance_date: "2026-10-10",
    goes_negative: true,
    first_negative_date: "2026-10-10",
    points: [
      { date: "2026-10-02", balance_cents: 100000, inflow_cents: 0, outflow_cents: 0 },
      { date: "2026-10-10", balance_cents: -15000, inflow_cents: 0, outflow_cents: 115000 },
      { date: "2026-10-15", balance_cents: 40000, inflow_cents: 55000, outflow_cents: 0 },
    ],
    events: [
      {
        id: "cf:1:2026-10-10",
        date: "2026-10-10",
        title: "Arriendo",
        amount_cents: 115000,
        movement_type: "gasto",
        account_id: "banco",
        running_balance_cents: -15000,
      },
    ],
    per_account: [
      {
        account_id: "banco",
        name: "Banco Principal",
        icon: "🏦",
        type: "banco",
        starting_balance_cents: 100000,
        ending_balance_cents: 40000,
        net_change_cents: -60000,
        lowest_balance_cents: -15000,
        lowest_balance_date: "2026-10-10",
        goes_negative: true,
      },
    ],
  },
  debt_plan: {
    debts: [
      {
        account_id: "visa",
        name: "Visa",
        debt_cents: 200000,
        apr_bps: 2800,
        min_payment_cents: 10000,
      },
      {
        account_id: "store",
        name: "Tienda",
        debt_cents: 50000,
        apr_bps: 1000,
        min_payment_cents: 2500,
        min_payment_estimated: true,
      },
    ],
    total_debt_cents: 250000,
    total_min_payment_cents: 12500,
    extra_monthly_cents: 0,
    avalanche: {
      strategy: "avalanche",
      months_to_free: 20,
      payoff_date: "2028-06",
      total_interest_cents: 45000,
      total_paid_cents: 295000,
      unpayable: false,
      payoff_order: [
        {
          account_id: "visa",
          name: "Visa",
          initial_debt_cents: 200000,
          apr_bps: 2800,
          paid_off_month: 20,
          paid_off_date: "2028-06",
          interest_paid_cents: 40000,
        },
      ],
      schedule: [
        { month: 0, date: "2026-10", remaining_cents: 250000 },
        { month: 20, date: "2028-06", remaining_cents: 0 },
      ],
    },
    snowball: {
      strategy: "snowball",
      months_to_free: 21,
      payoff_date: "2028-07",
      total_interest_cents: 52000,
      total_paid_cents: 302000,
      unpayable: false,
      payoff_order: [],
      schedule: [
        { month: 0, date: "2026-10", remaining_cents: 250000 },
        { month: 21, date: "2028-07", remaining_cents: 0 },
      ],
    },
    interest_saved_cents: 7000,
    months_saved: 1,
    recommended: "avalanche",
  },
};

describe("Forecast view (Proyección y Patrimonio)", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    finWealthForecast.mockReset();
    finWealthForecast.mockResolvedValue(FORECAST);
    useFinance.setState({
      meta: META,
      loaded: true,
      version: 1,
      view: "proyeccion",
      accountEditing: null,
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    host.remove();
    vi.unstubAllGlobals();
  });

  it("renders one combined wealth chart, negative cash flow alert and no debt planner", async () => {
    await act(async () => {
      root.render(<Forecast />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const text = host.textContent ?? "";
    expect(text).toContain("Proyección y Patrimonio");
    expect(text).toContain("Patrimonio neto histórico");
    expect(text).toContain("Flujo de caja proyectado");
    expect(host.querySelector("[data-negative-alert]")).not.toBeNull();
    // One large chart holds history and projection together.
    const chart = host.querySelector("[data-wealth-chart]");
    expect(chart).not.toBeNull();
    expect(chart!.textContent).toContain("Patrimonio histórico");
    expect(chart!.textContent).toContain("Patrimonio proyectado");
    expect(host.querySelectorAll("svg[role='img']").length).toBe(1);
    // The debt planner card is gone.
    expect(text).not.toContain("Planificador de deudas");
    expect(text).not.toContain("Avalancha");
  });

  it("switches range (6M/24M) and cash flow horizon (90 días)", async () => {
    await act(async () => {
      root.render(<Forecast />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const btn24m = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === "24M")!;
    await act(async () => {
      btn24m.click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(finWealthForecast).toHaveBeenLastCalledWith(expect.objectContaining({ months: 24 }));

    const btn90 = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === "90 días")!;
    await act(async () => {
      btn90.click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(finWealthForecast).toHaveBeenLastCalledWith(expect.objectContaining({ months: 24, horizon_days: 90 }));
  });

  it("renders a clean empty state when there are no accounts", async () => {
    finWealthForecast.mockResolvedValue({
      ...FORECAST,
      net_worth_history: {
        ...FORECAST.net_worth_history,
        has_accounts: false,
      },
      cash_flow: {
        ...FORECAST.cash_flow,
        has_accounts: false,
        goes_negative: false,
        first_negative_date: null,
        events: [],
        per_account: [],
      },
      debt_plan: {
        ...FORECAST.debt_plan,
        debts: [],
        total_debt_cents: 0,
        total_min_payment_cents: 0,
      },
    });

    await act(async () => {
      root.render(<Forecast />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const text = host.textContent ?? "";
    expect(text).toContain("Ir a Cuentas");
    expect(host.querySelector("[data-wealth-chart]")).toBeNull();
  });
});
