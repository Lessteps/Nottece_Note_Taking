// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinMeta, FinPeriodReport } from "../../lib/types";

const finReport = vi.fn(async (_a: string, _b: string, _c?: string, _d?: string): Promise<FinPeriodReport> => REPORT);
const exportCsvMock = vi.fn(async (..._args: unknown[]) => ({ ok: true }));
const toast = vi.fn();

vi.mock("../../lib/bridge", () => ({
  api: {
    finReport: (a: string, b: string, c?: string, d?: string) => finReport(a, b, c, d),
    finMeta: vi.fn(async () => META),
    finSidebar: vi.fn(async () => null),
    finRecurringRun: vi.fn(async () => ({ created: 0 })),
  },
}));
vi.mock("./parts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./parts")>()),
  exportCsv: (...args: unknown[]) => exportCsvMock(...args),
}));
vi.mock("../../store/app", () => ({
  useApp: Object.assign((selector: (s: unknown) => unknown) => selector({ toast }), { getState: () => ({ toast }) }),
}));

import { useFinance } from "../../store/finance";
import { Reports } from "./Reports";

const META = {
  types: ["gasto", "ingreso", "ahorro", "retiro", "transferencia"],
  type_labels: { gasto: "Gasto", ingreso: "Ingreso", ahorro: "Ahorro", retiro: "Retiro", transferencia: "Transferencia" },
  type_colours: { gasto: "#f2555a", ingreso: "#4ade80", ahorro: "#eab308", retiro: "#ff9632", transferencia: "#38bdf8" },
  goal_statuses: ["Activa"],
  currency: "USD",
  categories: [],
  goals: [],
  accounts: [],
  account_types: [],
  tags: [],
} as unknown as FinMeta;

const T = { income_cents: 100000, spent_cents: 25000, saved_cents: 0, net_cents: 75000, savings_rate_pct: 75, daily_spend_cents: 893, movement_count: 3 };
const REPORT: FinPeriodReport = {
  period: { from: "2026-02-01", to: "2026-02-28" },
  previous: { from: "2026-01-01", to: "2026-01-31" },
  days: 28,
  totals: T,
  previous_totals: { ...T, income_cents: 80000, spent_cents: 10000, net_cents: 70000, savings_rate_pct: 87.5 },
  categories: [
    { id: "c1", name: "Comida", colour: "#f97316", spent_cents: 20000, previous_cents: 10000, delta_cents: 10000, delta_pct: 100, share_pct: 80 },
    { id: "c2", name: "Ocio", colour: "#8e24aa", spent_cents: 5000, previous_cents: 0, delta_cents: 5000, delta_pct: null, share_pct: 20 },
  ],
  merchants: [{ what: "Carrefour", total_cents: 20000, count: 2 }],
};

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

async function mount() {
  useFinance.setState({ meta: META, version: 1 });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<Reports />);
    await Promise.resolve();
    await Promise.resolve();
  });
}

const click = async (el: Element | null | undefined) => {
  await act(async () => { (el as HTMLElement).click(); await Promise.resolve(); });
};
const button = (text: string) => Array.from(host!.querySelectorAll("button")).find((b) => b.textContent?.includes(text));

describe("Reports (Informes)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    finReport.mockResolvedValue(REPORT);
  });
  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    host = null;
    root = null;
  });

  it("loads this month against the previous period and shows totals, categories and merchants", async () => {
    await mount();

    expect(finReport).toHaveBeenCalledTimes(1);
    const [from, to, prevFrom, prevTo] = finReport.mock.calls[0]!;
    expect(from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(to >= from).toBe(true);
    expect(prevFrom).toBeTruthy();
    expect(prevTo).toBeTruthy();

    const text = host!.textContent!;
    expect(text).toContain("Ingresos");
    expect(text).toContain("75%");
    expect(host!.querySelector('[data-report-category="Comida"]')?.textContent).toContain("80%");
    expect(host!.querySelector('[data-report-category="Ocio"]')).not.toBeNull();
    expect(text).toContain("lo que más creció: Comida");
    expect(text).toContain("Carrefour");
    expect(text).toContain("2 veces");
  });

  it("asks for a different range when a preset is picked, and drops the comparison when unchecked", async () => {
    await mount();
    await click(button("Este año"));
    const last = finReport.mock.calls.at(-1)!;
    expect(last[0]).toMatch(/^\d{4}-01-01$/);
    expect(last[2]).toMatch(/^\d{4}-01-01$/);

    const compare = host!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await click(compare);
    const noCompare = finReport.mock.calls.at(-1)!;
    expect(noCompare[2]).toBe("");
    expect(noCompare[3]).toBe("");
  });

  it("exports the category table as CSV", async () => {
    await mount();
    await click(button("Exportar CSV"));

    expect(exportCsvMock).toHaveBeenCalledTimes(1);
    const [name, header, rows] = exportCsvMock.mock.calls[0] as [string, string[], Array<Array<string | number>>];
    expect(name).toBe("informe_2026-02-01_2026-02-28.csv");
    expect(header[0]).toBe("Categoría");
    expect(rows[0]).toEqual(["Comida", "200.00", "100.00", "100.00", 100, 80]);
    expect(toast).toHaveBeenCalledWith("info", "Informe exportado.");
  });

  it("shows an empty state instead of the table when there is no spending", async () => {
    finReport.mockResolvedValue({ ...REPORT, categories: [], merchants: [] });
    await mount();

    expect(host!.textContent).toContain("Sin gastos en este periodo.");
    expect((button("Exportar CSV") as HTMLButtonElement).disabled).toBe(true);
  });
});
