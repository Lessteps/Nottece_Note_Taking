// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinBudgetOverview, FinMeta } from "../../lib/types";

const finBudgetOverview = vi.fn<(day?: string) => Promise<FinBudgetOverview>>();
const finBudgetSet = vi.fn<(cents: number) => Promise<unknown>>(async () => ({}));
const finAlertsSet = vi.fn(async (enabled: boolean) => ({ alerts_enabled: enabled }));

vi.mock("../../lib/bridge", () => ({
  api: {
    finBudgetOverview: (day?: string) => finBudgetOverview(day),
    finBudgetSet: (cents: number) => finBudgetSet(cents),
    finAlertsSet: (enabled: boolean) => finAlertsSet(enabled),
    finMeta: vi.fn(),
    finSidebar: vi.fn(),
    finRecurringRun: vi.fn(async () => ({ created: 0 })),
  },
}));

import { useFinance } from "../../store/finance";
import { Budget } from "./Budget";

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
  categories: [
    {
      id: "comida",
      name: "Comida",
      icon: "🍔",
      colour: "#f97316",
      kind: "gasto",
      budget_month_cents: 50000,
      rollover: true,
      order: 1,
      archived: false,
    },
  ],
  goals: [],
  accounts: [
    {
      id: "banco",
      name: "Banco Principal",
      type: "banco",
      icon: "🏦",
      colour: "#22c55e",
      currency: "USD",
      initial_balance_cents: 200000,
      credit_limit_cents: 0,
      cutoff_day: 0,
      due_day: 0,
      include_in_net_worth: true,
      order: 1,
      archived: false,
      notes: "",
      created: "2026-09-01",
    },
    {
      id: "visa",
      name: "Visa",
      type: "tarjeta_credito",
      icon: "💳",
      colour: "#f97316",
      currency: "USD",
      initial_balance_cents: -45000,
      credit_limit_cents: 100000,
      cutoff_day: 20,
      due_day: 5,
      include_in_net_worth: true,
      order: 2,
      archived: false,
      notes: "",
      created: "2026-09-01",
    },
  ],
  account_types: ["efectivo", "banco", "tarjeta_credito", "ahorro", "inversion", "billetera"],
  tags: ["mensual"],
};

const OVERVIEW: FinBudgetOverview = {
  today: "2026-10-02",
  month_budget_cents: 100000,
  safe_to_spend: {
    safe_today_cents: 2500,
    safe_week_cents: 17500,
    safe_month_cents: 75000,
    ceiling_cents: 100000,
    spent_so_far_cents: 15000,
    committed_upcoming_cents: 10000,
    pending_income_cents: 0,
    days_remaining: 30,
    basis: "month_budget",
    status: "ok",
  },
  envelopes: [
    {
      category: META.categories[0]!,
      budget_cents: 50000,
      rollover_cents: 12000,
      effective_budget_cents: 62000,
      used_cents: 20000,
      remaining_cents: 42000,
      pct: 32,
    },
  ],
  upcoming: [
    {
      id: "rec-netflix",
      kind: "recurring",
      date: "2026-10-10",
      days_until: 8,
      title: "Netflix",
      amount_cents: 1500,
      movement_type: "gasto",
    },
    {
      id: "cut-visa",
      kind: "card_cutoff",
      date: "2026-10-20",
      days_until: 18,
      title: "Corte Visa",
      amount_cents: 0,
      account_id: "visa",
    },
    {
      id: "due-visa",
      kind: "card_due",
      date: "2026-10-05",
      days_until: 3,
      title: "Pago Visa",
      amount_cents: 45000,
      account_id: "visa",
      urgent: true,
    },
  ],
  fixed_summary: {
    monthly_expense_cents: 10000,
    annual_expense_cents: 120000,
    monthly_income_cents: 300000,
    annual_income_cents: 3600000,
    monthly_savings_cents: 0,
    active_count: 2,
  },
};

describe("Budget view", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    finBudgetOverview.mockReset();
    finBudgetSet.mockReset();
    finBudgetOverview.mockResolvedValue(OVERVIEW);
    useFinance.setState({
      meta: META,
      loaded: true,
      version: 1,
      editing: null,
      categoryEditing: null,
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    host.remove();
    vi.unstubAllGlobals();
  });

  it("shows a plain-language headline, the spend split bar and per-envelope status pills", async () => {
    await act(async () => {
      root.render(<Budget />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const headline = host.querySelector("[data-budget-headline]")?.textContent ?? "";
    expect(headline).toContain("octubre");
    expect(headline).toContain("hoy y seguir dentro del tope");
    expect(host.querySelector("[data-budget-split]")).not.toBeNull();
    expect(host.querySelector("[data-budget-pace]")?.textContent).toContain("Ritmo diario");
    expect(host.textContent).toContain("Proyección");
    expect(host.querySelector('[data-envelope-row="comida"]')?.textContent).toMatch(/Quedan|Excedido por/);
    expect(host.querySelector('[data-upcoming-item] [aria-hidden="true"]')).not.toBeNull();
  });

  it("turns the desktop alerts off from the upcoming-bills panel", async () => {
    await act(async () => { root.render(<Budget />); });
    await act(async () => { await Promise.resolve(); });

    const toggle = host.querySelector("[data-finance-alerts-toggle]") as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    await act(async () => { toggle.click(); await Promise.resolve(); });

    expect(finAlertsSet).toHaveBeenCalledWith(false);
  });

  it("flips the alerts toggle right away and puts it back when saving fails", async () => {
    let fail: (e: Error) => void = () => undefined;
    finAlertsSet.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    await act(async () => { root.render(<Budget />); });
    await act(async () => { await Promise.resolve(); });

    const toggle = host.querySelector("[data-finance-alerts-toggle]") as HTMLInputElement;
    await act(async () => { toggle.click(); });
    expect(toggle.checked).toBe(false); // optimistic: the save has not settled yet
    await act(async () => { fail(new Error("disco lleno")); await Promise.resolve(); await Promise.resolve(); });

    expect(toggle.checked).toBe(true);
  });

  it("shows the alerts toggle off when the setting is disabled", async () => {
    useFinance.setState({ meta: { ...META, alerts_enabled: false } });
    await act(async () => { root.render(<Budget />); });
    await act(async () => { await Promise.resolve(); });

    expect((host.querySelector("[data-finance-alerts-toggle]") as HTMLInputElement).checked).toBe(false);
  });

  it("renders Safe-to-Spend tiles, rollover envelope pill, and upcoming 30-day items", async () => {
    await act(async () => {
      root.render(<Budget />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const text = host.textContent ?? "";
    expect(text).toContain("Libre hoy");
    expect(text).toContain("Esta semana");
    expect(text).toContain("Resto del mes");
    expect(text).toContain("Base: Presupuesto mensual");
    expect(text).toContain("Fijos pendientes del mes");
    expect(text).toContain("+ Rollover");
    expect(text).toContain("Comida");
    expect(text).toContain("Fijos / mes");
    expect(text).toContain("Fijos / año");
    expect(text).toContain("Próximos 30 días");
    expect(text).toContain("Netflix");
    expect(text).toContain("Corte Visa");
    expect(text).toContain("Pago Visa");
    expect(text).toContain("Urgente");
    expect(host.querySelector('[data-rollover-pill="comida"]')).not.toBeNull();
  });

  it("opens a transfer preset when clicking 'Pagar tarjeta' on a card due item", async () => {
    await act(async () => {
      root.render(<Budget />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const payBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Pagar tarjeta"),
    );
    expect(payBtn).toBeDefined();

    await act(async () => {
      payBtn!.click();
    });

    const editing = useFinance.getState().editing;
    expect(editing).not.toBeNull();
    expect(editing?.kind).toBe("transferencia");
    expect(editing?.preset).toMatchObject({
      type: "transferencia",
      account_id: "banco",
      to_account_id: "visa",
      amount_cents: 45000,
      what: "Pago Visa",
    });
  });

  it("shows CTA when Safe-to-Spend basis is unconfigured", async () => {
    finBudgetOverview.mockResolvedValue({
      ...OVERVIEW,
      month_budget_cents: 0,
      safe_to_spend: {
        ...OVERVIEW.safe_to_spend,
        ceiling_cents: 0,
        safe_today_cents: 0,
        safe_week_cents: 0,
        safe_month_cents: 0,
        basis: "none",
        status: "unconfigured",
      },
      envelopes: [],
    });

    await act(async () => {
      root.render(<Budget />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(host.textContent).toContain("Definir presupuesto mensual");
  });

  it("hides 'Pagar tarjeta' when no active non-credit account exists", async () => {
    useFinance.setState({
      meta: {
        ...META,
        accounts: META.accounts!.filter((a) => a.type === "tarjeta_credito"),
      },
    });

    await act(async () => {
      root.render(<Budget />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const payBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Pagar tarjeta"),
    );
    expect(payBtn).toBeUndefined();
  });
});
