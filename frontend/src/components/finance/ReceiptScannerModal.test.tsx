// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinMeta } from "../../lib/types";

const finReceiptScan = vi.fn(async (_d: string) => ({}));
const finReceiptCaptureStart = vi.fn();
const finReceiptCapturePoll = vi.fn(async (_sid: string): Promise<{ status: string; dataUrl?: string; filename?: string }> => ({ status: "waiting" }));
const finReceiptCaptureStop = vi.fn(async (_sid: string) => ({ ok: true }));
const finNewId = vi.fn(async () => ({ id: "mv20261219-abcdef" }));
const attachAdd = vi.fn(async (_m: string, _o: string, _f: string, _b: string) => ({ ref: "finanzas/adjuntos/2026/12/mv20261219-abcdef-1.png" }));
const finAdd = vi.fn(async (_day: string, _fields: unknown) => ({}));

vi.mock("../../lib/bridge", () => ({
  api: {
    finReceiptScan: (d: string) => finReceiptScan(d),
    finReceiptCaptureStart: () => finReceiptCaptureStart(),
    finReceiptCapturePoll: (sid: string) => finReceiptCapturePoll(sid),
    finReceiptCaptureStop: (sid: string) => finReceiptCaptureStop(sid),
    finNewId: () => finNewId(),
    attachAdd: (m: string, o: string, f: string, b: string) => attachAdd(m, o, f, b),
    finAdd: (day: string, fields: unknown) => finAdd(day, fields),
    finMeta: vi.fn(() => Promise.resolve(META)),
    finSidebar: vi.fn(() => Promise.resolve(null)),
    finRecurringRun: vi.fn(() => Promise.resolve({ created: 0 })),
  },
}));

import { useFinance } from "../../store/finance";
import { ReceiptScannerModal } from "./ReceiptScannerModal";

const TINY_PNG_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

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
  goal_statuses: ["Activa"],
  currency: "USD",
  categories: [
    { id: "comida", name: "Comida", icon: "🍔", colour: "#f97316", kind: "gasto", budget_month_cents: 0, order: 1, archived: false },
    { id: "hogar", name: "Hogar", icon: "🏠", colour: "#38bdf8", kind: "gasto", budget_month_cents: 0, order: 2, archived: false },
  ],
  goals: [],
  accounts: [
    {
      id: "visa",
      name: "Visa",
      type: "tarjeta_credito",
      icon: "💳",
      colour: "#38bdf8",
      currency: "USD",
      initial_balance_cents: 0,
      credit_limit_cents: 100000,
      cutoff_day: 15,
      due_day: 5,
      include_in_net_worth: true,
      order: 1,
      archived: false,
      notes: "",
      created: "2026-12-01",
    },
  ],
  account_types: ["banco", "tarjeta_credito"],
  tags: [],
};

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

async function mountModal() {
  useFinance.setState({ meta: META, receiptScannerOpen: true, lastAccountId: "" });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<ReceiptScannerModal />);
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("ReceiptScannerModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    finReceiptScan.mockResolvedValue({
      merchant: "Supermercado",
      date: "2026-12-19",
      time: "14:30",
      total_cents: 4590,
      currency: "USD",
      type: "gasto",
      suggested_category_id: "comida",
      suggested_account_id: "visa",
      tags: ["super"],
      items: [
        { name: "Frutas", amount_cents: 3000, category_id: "comida" },
        { name: "Jabón", amount_cents: 1590, category_id: "hogar" },
      ],
      confidence: "high",
      notes: "",
    });
    finReceiptCaptureStart.mockResolvedValue({
      sessionId: "sess1234",
      url: "http://192.168.1.20:4321/c/tok",
      host: "192.168.1.20",
      port: 4321,
      expiresAt: Date.now() + 300_000,
      qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"></svg>',
    });
    finReceiptCapturePoll.mockResolvedValue({ status: "waiting" });
  });

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    host = null;
    root = null;
    vi.useRealTimers();
  });

  it("renders capture tabs, starts QR session, polls image, and stops on close", async () => {
    await mountModal();
    expect(host!.textContent).toContain("Subir / Pegar");
    expect(host!.textContent).toContain("Cámara");
    expect(host!.textContent).toContain("Celular (QR)");

    const qrTab = [...host!.querySelectorAll("button")].find((b) =>
      (b.textContent ?? "").includes("Celular (QR)"),
    )!;
    await act(async () => {
      qrTab.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(finReceiptCaptureStart).toHaveBeenCalledTimes(1);
    expect(host!.querySelector('[data-testid="receipt-qr-img"]')).toBeTruthy();

    finReceiptCapturePoll.mockResolvedValueOnce({
      status: "received",
      dataUrl: TINY_PNG_URL,
      filename: "celular.png",
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Wait for Image onload/onerror in jsdom (onerror falls back immediately to raw dataUrl)
    await act(async () => {
      const img = host!.querySelector("img") as HTMLImageElement | null;
      img?.dispatchEvent(new Event("error"));
      await Promise.resolve();
    });

    expect(finReceiptCaptureStop).toHaveBeenCalledWith("sess1234");
  });

  it("falls back gracefully on AI scan failure and saves movement manually with attachment", async () => {
    finReceiptScan.mockRejectedValueOnce(new Error("Proveedor sin visión"));
    await mountModal();

    // Trigger file upload fallback via FileReader mock by firing change with fake File
    const file = new File([Buffer.from("png")], "ticket.png", { type: "image/png" });
    const input = host!.querySelector('[data-testid="receipt-file-input"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [file], configurable: true });

    // Stub global Image so downscale resolves synchronously in jsdom
    const origImage = globalThis.Image;
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    globalThis.Image = FakeImage as unknown as typeof Image;
    try {
      await act(async () => {
        input.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(host!.textContent).toContain("Proveedor sin visión");

      const amountInput = host!.querySelector('input[aria-label="Importe factura"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      await act(async () => {
        setter.call(amountInput, "25");
        amountInput.dispatchEvent(new Event("input", { bubbles: true }));
      });

      const saveBtn = [...host!.querySelectorAll("button")].find((b) =>
        (b.textContent ?? "").includes("Guardar movimiento"),
      )!;
      await act(async () => {
        saveBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(attachAdd).toHaveBeenCalledTimes(1);
      expect(finAdd).toHaveBeenCalledTimes(1);
      expect(finAdd.mock.calls[0]?.[1]).toMatchObject({
        amount_cents: 2500,
        attachments: ["finanzas/adjuntos/2026/12/mv20261219-abcdef-1.png"],
      });
    } finally {
      globalThis.Image = origImage;
    }
  });

  it("stops an in-flight QR capture session if modal closes before start resolves", async () => {
    let resolveStart!: (s: unknown) => void;
    finReceiptCaptureStart.mockImplementationOnce(
      () => new Promise((resolve) => { resolveStart = resolve; }),
    );

    await mountModal();
    const qrTab = [...host!.querySelectorAll("button")].find((b) =>
      (b.textContent ?? "").includes("Celular (QR)"),
    )!;
    await act(async () => {
      qrTab.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });

    // Close modal before finReceiptCaptureStart resolves
    await act(async () => {
      useFinance.setState({ receiptScannerOpen: false });
      await Promise.resolve();
    });

    await act(async () => {
      resolveStart({
        sessionId: "late-sess",
        url: "http://192.168.1.20:4321/c/tok",
        host: "192.168.1.20",
        port: 4321,
        expiresAt: Date.now() + 300_000,
        qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"></svg>',
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(finReceiptCaptureStop).toHaveBeenCalledWith("late-sess");
  });

  it("uploads a PDF receipt without canvas downscale and saves with .pdf attachment", async () => {
    finReceiptScan.mockResolvedValueOnce({
      merchant: "Empresa Electrica",
      date: "2026-12-19",
      time: "",
      total_cents: 6850,
      currency: "USD",
      type: "gasto",
      suggested_category_id: "comida",
      suggested_account_id: "",
      tags: ["luz"],
      items: [],
      confidence: "high",
      notes: "",
    });
    await mountModal();

    const pdfFile = new File([Buffer.from("%PDF-1.4\n%%EOF\n")], "factura-luz.pdf", {
      type: "application/pdf",
    });
    const input = host!.querySelector('[data-testid="receipt-file-input"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [pdfFile], configurable: true });

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(finReceiptScan).toHaveBeenCalledTimes(1);
    expect(String(finReceiptScan.mock.calls[0]?.[0] ?? "")).toContain("data:application/pdf;base64,");
    expect(host!.querySelector('[data-testid="receipt-pdf-preview"]')).toBeTruthy();

    const saveBtn = [...host!.querySelectorAll("button")].find((b) =>
      (b.textContent ?? "").includes("Guardar movimiento"),
    )!;
    await act(async () => {
      saveBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(attachAdd).toHaveBeenCalledWith(
      "finanzas",
      "mv20261219-abcdef",
      "factura-luz.pdf",
      expect.any(String),
    );
    expect(finAdd).toHaveBeenCalledTimes(1);
  });

  it("shows FX conversion banner and preserves original currency in reason when auto-converted", async () => {
    finReceiptScan.mockResolvedValueOnce({
      merchant: "Almuerzo Bogotá",
      date: "2026-12-19",
      time: "13:00",
      total_cents: 1000,
      currency: "USD",
      original_currency: "COP",
      original_total_cents: 4000000,
      fx_rate_applied: 0.00025,
      fx_missing: false,
      type: "gasto",
      suggested_category_id: "comida",
      suggested_account_id: "",
      tags: [],
      items: [],
      confidence: "high",
      notes: "",
    });
    await mountModal();

    const pdfFile = new File([Buffer.from("%PDF-1.4\n%%EOF\n")], "almuerzo.pdf", {
      type: "application/pdf",
    });
    const input = host!.querySelector('[data-testid="receipt-file-input"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [pdfFile], configurable: true });

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(host!.querySelector('[data-testid="receipt-fx-converted"]')).toBeTruthy();

    const saveBtn = [...host!.querySelectorAll("button")].find((b) =>
      (b.textContent ?? "").includes("Guardar movimiento"),
    )!;
    await act(async () => {
      saveBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(finAdd.mock.calls[0]?.[1]).toMatchObject({
      amount_cents: 1000,
      currency: "USD",
      reason: "Original: $ 40.000 COP (tasa 0.00025)",
    });
  });

  it("allows inline FX conversion when foreign-currency rate is missing", async () => {
    finReceiptScan.mockResolvedValueOnce({
      merchant: "Café Medellín",
      date: "2026-12-19",
      time: "10:00",
      total_cents: 4000000,
      currency: "COP",
      original_currency: "COP",
      original_total_cents: 4000000,
      fx_missing: true,
      type: "gasto",
      suggested_category_id: "comida",
      suggested_account_id: "",
      tags: [],
      items: [{ name: "Latte", amount_cents: 4000000 }],
      confidence: "high",
      notes: "",
    });
    await mountModal();

    const pdfFile = new File([Buffer.from("%PDF-1.4\n%%EOF\n")], "cafe.pdf", {
      type: "application/pdf",
    });
    const input = host!.querySelector('[data-testid="receipt-file-input"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [pdfFile], configurable: true });

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(host!.querySelector('[data-testid="receipt-fx-missing"]')).toBeTruthy();

    const rateInput = host!.querySelector('input[aria-label="Tasa de conversión COP"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(rateInput, "0.00025");
      rateInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const convertBtn = [...host!.querySelectorAll("button")].find(
      (b) => (b.textContent ?? "").trim() === "Convertir",
    )!;
    await act(async () => {
      convertBtn.click();
    });

    expect(host!.querySelector('[data-testid="receipt-fx-converted"]')).toBeTruthy();

    const saveBtn = [...host!.querySelectorAll("button")].find((b) =>
      (b.textContent ?? "").includes("Guardar movimiento"),
    )!;
    await act(async () => {
      saveBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(finAdd.mock.calls[0]?.[1]).toMatchObject({
      amount_cents: 1000,
      currency: "USD",
      reason: "Original: $ 40.000 COP (tasa 0.00025)",
    });
  });
});
