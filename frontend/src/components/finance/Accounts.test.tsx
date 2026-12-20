// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinMeta } from "../../lib/types";

const finAccounts = vi.fn();
const finAccountMovements = vi.fn();
const finAccountSave = vi.fn(async (_id: string, _fields: unknown) => ({}));

vi.mock("../../lib/bridge", () => ({
  api: {
    finAccounts: () => finAccounts(),
    finAccountMovements: (id: string, limit?: number) => finAccountMovements(id, limit),
    finAccountReconcile: vi.fn(),
    finAccountSave: (id: string, fields: unknown) => finAccountSave(id, fields),
    finAccountDelete: vi.fn(),
    finNewId: vi.fn(() => Promise.resolve({ id: "mv20260914-abcdef" })),
    finAdd: vi.fn(),
    finUpdate: vi.fn(),
    finDelete: vi.fn(),
    finMonthExtras: vi.fn(() => Promise.resolve({ budgets: [] })),
    saveTextAs: vi.fn(),
  },
}));

import { useFinance } from "../../store/finance";
import { AccountDialog } from "./AccountDialog";
import { Accounts } from "./Accounts";
import { MovementTable } from "./parts";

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
    { id: "comida", name: "Comida", icon: "🍔", colour: "#f97316", kind: "gasto", budget_month_cents: 0, order: 1, archived: false },
    { id: "hogar", name: "Hogar", icon: "🏠", colour: "#38bdf8", kind: "gasto", budget_month_cents: 0, order: 2, archived: false },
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
      initial_balance_cents: -50000,
      credit_limit_cents: 100000,
      cutoff_day: 15,
      due_day: 5,
      include_in_net_worth: true,
      order: 2,
      archived: false,
      notes: "",
      created: "2026-09-01",
    },
  ],
  account_types: ["efectivo", "banco", "tarjeta_credito", "ahorro", "inversion", "billetera"],
  tags: ["viaje", "mensual"],
};

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

async function renderEl(el: React.ReactElement) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(el);
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("Accounts UI & MovementTable enhancements", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useFinance.setState({
      meta: META,
      version: 1,
      editing: null,
      accountEditing: null,
      reconcilingAccountId: null,
      lastAccountId: "",
    });
    finAccounts.mockResolvedValue({
      accounts: [
        { ...META.accounts[0]!, balance_cents: 200000, debt_cents: 0, available_credit_cents: 0, utilization: 0 },
        { ...META.accounts[1]!, balance_cents: -50000, debt_cents: 50000, available_credit_cents: 50000, utilization: 0.5 },
      ],
      summary: {
        assets_cents: 200000,
        liabilities_cents: 50000,
        net_worth_cents: 150000,
        account_count: 2,
      },
    });
    finAccountMovements.mockResolvedValue([]);
  });

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    host = null;
    root = null;
  });

  it("renders net worth tiles, credit card metrics, and opens pay-card transfer preset", async () => {
    await renderEl(<Accounts />);

    const text = host!.textContent ?? "";
    expect(text).toContain("Banco Principal");
    expect(text).toContain("Activos");
    expect(text).toContain("Pasivos");
    expect(text).toContain("Patrimonio neto");
    expect(text).toContain("Uso: 50%");
    expect(text).toContain("Corte día 15 · Pago día 5");
    expect(host!.querySelector("[data-accounts-summary]")?.textContent).toContain("Cobertura");
    expect(host!.querySelector("[data-accounts-headline]")?.textContent).toMatch(/cuentas?/);
    expect(host!.querySelector("[data-account-row]")).not.toBeNull();

    const payBtn = [...host!.querySelectorAll("button")].find((b) =>
      (b.textContent ?? "").includes("Pagar tarjeta"),
    );
    expect(payBtn).toBeTruthy();
    await act(async () => {
      payBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const editing = useFinance.getState().editing;
    expect(editing?.kind).toBe("transferencia");
    expect(editing?.preset?.account_id).toBe("banco");
    expect(editing?.preset?.to_account_id).toBe("visa");
    expect(editing?.preset?.amount_cents).toBe(50000);
  });

  it("renders transfer route, split summary, and tags in MovementTable", async () => {
    await renderEl(
      <MovementTable
        withDate
        rows={[
          {
            kind: "data",
            m: {
              id: "m1",
              date: "2026-09-14",
              type: "transferencia",
              amount_cents: 25000,
              currency: "USD",
              account_id: "banco",
              to_account_id: "visa",
              what: "Pago mensual",
              tags: ["mensual"],
              attachments: [],
            },
          },
          {
            kind: "data",
            m: {
              id: "m2",
              date: "2026-09-14",
              type: "gasto",
              amount_cents: 15000,
              currency: "USD",
              account_id: "visa",
              what: "Supermercado",
              tags: ["casa"],
              splits: [
                { category: "comida", amount_cents: 10000, note: "Frutas" },
                { category: "hogar", amount_cents: 5000, note: "Limpieza" },
              ],
              attachments: [],
            },
          },
        ]}
      />,
    );

    expect(host!.textContent).toContain("Banco Principal → Visa");
    expect(host!.textContent).toContain("Dividido (2)");

    const rowBtn = [...host!.querySelectorAll("button")].find((b) =>
      (b.textContent ?? "").includes("Supermercado"),
    );
    expect(rowBtn).toBeTruthy();
    await act(async () => {
      rowBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(host!.textContent).toContain("#casa");
    expect(host!.textContent).toContain("Frutas");
    expect(host!.textContent).toContain("Limpieza");
  });

  it("saves negative debt when editing a credit card whose initial balance was 0", async () => {
    const zeroCard = { ...META.accounts[1]!, id: "card0", initial_balance_cents: 0 };
    useFinance.setState({
      meta: { ...META, accounts: [META.accounts[0]!, zeroCard] },
      accountEditing: "card0",
    });
    await renderEl(<AccountDialog />);

    const input = host!.querySelector('input[aria-label="Deuda inicial"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "500");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const saveBtn = [...host!.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === "Guardar");
    expect(saveBtn).toBeTruthy();
    await act(async () => {
      saveBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });

    expect(finAccountSave).toHaveBeenCalledWith(
      "card0",
      expect.objectContaining({ type: "tarjeta_credito", initial_balance_cents: -50000 }),
    );
  });

  it("does not wipe apr_bps or min_payment_cents when editing a non-card account", async () => {
    const negBank = {
      ...META.accounts[0]!,
      id: "bankneg",
      initial_balance_cents: -50000,
      apr_bps: 1800,
      min_payment_cents: 5000,
    };
    useFinance.setState({
      meta: { ...META, accounts: [negBank, META.accounts[1]!] },
      accountEditing: "bankneg",
    });
    finAccountSave.mockClear();
    await renderEl(<AccountDialog />);

    const saveBtn = [...host!.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === "Guardar");
    expect(saveBtn).toBeTruthy();
    await act(async () => {
      saveBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });

    expect(finAccountSave).toHaveBeenCalledTimes(1);
    const payload = finAccountSave.mock.calls[0]?.[1] as Record<string, unknown>;
    expect("apr_bps" in payload).toBe(false);
    expect("min_payment_cents" in payload).toBe(false);
  });
});
