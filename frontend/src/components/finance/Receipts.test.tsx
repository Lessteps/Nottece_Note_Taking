// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinMeta, FinReceiptEntry } from "../../lib/types";

const finReceipts = vi.fn(async (): Promise<FinReceiptEntry[]> => []);
const finReceiptDelete = vi.fn(async (_day: string, _id: string, _ref: string) => ({ ok: true }));
const attachRead = vi.fn(async (_ref: string) => ({
  name: "ticket.png",
  mime: "image/png",
  data_url: "data:image/png;base64,iVBORw0KGgo=",
}));
const attachOpen = vi.fn(async (_ref: string) => ({ ok: true }));
const finRange = vi.fn(async (_a: string, _b: string) => []);
const confirmActionMock = vi.fn(async () => true);

vi.mock("../../lib/bridge", () => ({
  api: {
    finReceipts: () => finReceipts(),
    finReceiptDelete: (d: string, id: string, r: string) => finReceiptDelete(d, id, r),
    attachRead: (r: string) => attachRead(r),
    attachOpen: (r: string) => attachOpen(r),
    finRange: (a: string, b: string) => finRange(a, b),
    finMeta: vi.fn(async () => META),
    finSidebar: vi.fn(async () => null),
    finRecurringRun: vi.fn(async () => ({ created: 0 })),
  },
}));

vi.mock("../ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../ui")>();
  return {
    ...actual,
    confirmAction: () => confirmActionMock(),
  };
});

import { useFinance } from "../../store/finance";
import { Receipts } from "./Receipts";

const META: FinMeta = {
  types: ["gasto", "ingreso", "ahorro", "retiro", "transferencia"],
  type_labels: { gasto: "Gasto", ingreso: "Ingreso", ahorro: "Ahorro", retiro: "Retiro", transferencia: "Transferencia" },
  type_colours: { gasto: "#f2555a", ingreso: "#4ade80", ahorro: "#eab308", retiro: "#ff9632", transferencia: "#38bdf8" },
  goal_statuses: ["Activa"],
  currency: "USD",
  categories: [{ id: "comida", name: "Comida", icon: "🍔", colour: "#f97316", kind: "gasto", budget_month_cents: 0, order: 1, archived: false }],
  goals: [],
  accounts: [],
  account_types: [],
  tags: ["super"],
};

const ENTRIES: FinReceiptEntry[] = [
  {
    ref: "finanzas/adjuntos/2026/12/m1-1.png",
    filename: "m1-1.png",
    kind: "image",
    movement_id: "m1",
    date: "2026-12-19",
    type: "gasto",
    amount_cents: 4590,
    currency: "USD",
    what: "Supermercado",
    category: "comida",
    account_id: "",
    tags: ["super"],
  },
  {
    ref: "finanzas/adjuntos/2026/12/m2-1.pdf",
    filename: "m2-1.pdf",
    kind: "pdf",
    movement_id: "m2",
    date: "2026-12-18",
    type: "gasto",
    amount_cents: 6850,
    currency: "USD",
    what: "Factura Luz",
    category: "",
    account_id: "",
    tags: ["servicios"],
  },
];

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

async function mount() {
  useFinance.setState({ meta: META, version: 1 });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<Receipts />);
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("Receipts gallery view (Facturas)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    finReceipts.mockResolvedValue(ENTRIES);
  });

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    host = null;
    root = null;
  });

  it("renders image and PDF receipts, filters by kind, and opens PDF in system viewer", async () => {
    await mount();
    expect(host!.querySelectorAll('[data-testid="receipt-card"]')).toHaveLength(2);
    expect(host!.textContent).toContain("Supermercado");
    expect(host!.textContent).toContain("Factura Luz");

    const kindSelect = host!.querySelector('select[aria-label="Filtrar por tipo de archivo"]') as HTMLSelectElement;
    await act(async () => {
      kindSelect.value = "pdf";
      kindSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host!.querySelectorAll('[data-testid="receipt-card"]')).toHaveLength(1);
    expect(host!.textContent).toContain("Factura Luz");

    const verBtn = [...host!.querySelectorAll("button")].find((b) => (b.textContent ?? "").includes("Ver"))!;
    await act(async () => {
      verBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(attachOpen).toHaveBeenCalledWith("finanzas/adjuntos/2026/12/m2-1.pdf");
  });

  it("deletes a receipt after confirmation", async () => {
    await mount();
    const deleteBtns = host!.querySelectorAll('button[title="Borrar factura"]');
    expect(deleteBtns.length).toBe(2);
    await act(async () => {
      deleteBtns[0]!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(confirmActionMock).toHaveBeenCalledTimes(1);
    expect(finReceiptDelete).toHaveBeenCalledWith("2026-12-19", "m1", "finanzas/adjuntos/2026/12/m1-1.png");
  });
});
