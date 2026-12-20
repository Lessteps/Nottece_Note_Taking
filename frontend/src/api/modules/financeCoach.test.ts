import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  aiStore: {} as Record<string, unknown>,
  convDir: "",
}));

vi.mock("../appConfig.js", () => ({
  AppConfig: {
    get_ai_config: () => ({ ...hoisted.aiStore }),
    set_ai_config: (d: Record<string, unknown>) => Object.assign(hoisted.aiStore, d),
    get_finance_coach_conversations_dir: () => hoisted.convDir,
  },
}));

import { AppState } from "../appState.js";
import { financeCoachApi } from "./financeCoach.js";

let dir: string;
let convDir: string;
let api: ReturnType<typeof financeCoachApi>;
let appState: AppState;

beforeEach(() => {
  for (const k of Object.keys(hoisted.aiStore)) delete hoisted.aiStore[k];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_fin_vault_"));
  convDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_fin_convs_"));
  hoisted.convDir = convDir;

  appState = new AppState(dir);
  api = financeCoachApi(appState);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(convDir, { recursive: true, force: true });
});

describe("financeCoachApi", () => {
  it("obtiene el contexto financiero del mes actual", () => {
    const ctx = api.fin_coach_context();
    expect(ctx.currency).toBeDefined();
    expect(ctx.monthLabel).toBeDefined();
    expect(ctx.monthTotals).toBeDefined();
    expect(Array.isArray(ctx.categories)).toBe(true);
    expect(Array.isArray(ctx.goals)).toBe(true);
    expect(Array.isArray(ctx.recurrents)).toBe(true);
  });

  it("incluye historial de meses anteriores y marca los movimientos con factura adjunta", () => {
    const fm = appState.mgrs().finances;
    const now = new Date();
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 10);
    const longAgo = new Date(now.getFullYear(), now.getMonth() - 5, 10);
    fm.add(lastMonth, "gasto", 12_000, { what: "Carrefour", attachments: ["finance/receipts/a.pdf"] });
    fm.add(lastMonth, "ingreso", 90_000, { what: "Sueldo" });
    fm.add(longAgo, "gasto", 500, { what: "Kiosco" });

    const ctx = api.fin_coach_context();
    const months = (ctx.monthlyHistory ?? []).map((h) => h.month);
    const key = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}`;
    const last = ctx.monthlyHistory?.find((h) => h.month === key);

    expect(months).toContain(key);
    expect(months[months.length - 1]).toBe(
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
    );
    expect(last).toMatchObject({ spent_cents: 12_000, income_cents: 90_000, receipt_count: 1 });

    const carrefour = ctx.movements?.find((m) => m.what === "Carrefour");
    // 90-day window: last month's movement is in, the one from five months ago is not.
    expect(carrefour?.receipt).toBe(true);
    expect(ctx.movements?.some((m) => m.what === "Kiosco")).toBe(false);
    expect(ctx.movementsWindow?.truncated).toBe(false);
  });

  it("entrega al asesor el detalle por ítem de las facturas escaneadas, acotado", () => {
    const fm = appState.mgrs().finances;
    const now = new Date();
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    fm.add(day, "gasto", 1500, {
      what: "Carrefour",
      attachments: ["finance/receipts/a.pdf"],
      receipt_items: Array.from({ length: 20 }, (_, i) => ({ name: `Producto ${i}`, amount_cents: 75 })),
    });
    fm.add(day, "gasto", 300, { what: "Kiosco" });

    const ctx = api.fin_coach_context();
    const carrefour = ctx.movements?.find((m) => m.what === "Carrefour");
    const kiosco = ctx.movements?.find((m) => m.what === "Kiosco");

    expect(carrefour?.items).toHaveLength(15);
    expect(carrefour?.items?.[0]).toEqual({ name: "Producto 0", amount_cents: 75 });
    expect(kiosco?.items).toBeUndefined();
  });

  it("gestiona el ciclo de vida de conversaciones del coach de forma aislada", () => {
    expect(api.fin_coach_conversations()).toEqual([]);

    const saved = api.fin_coach_conversation_save(null, [
      { role: "user", content: "¿Cómo puedo reducir gastos en delivery?" },
      { role: "assistant", content: "Planifica tus comidas y fija un tope semanal de $20.000." },
    ], "gemini-3.5-flash-lite", "Ahorro en delivery");

    expect(saved.id).toBeDefined();
    expect(saved.title).toBe("Ahorro en delivery");
    expect(saved.messages.length).toBe(2);

    const list = api.fin_coach_conversations();
    expect(list.length).toBe(1);
    expect(list[0]?.id).toBe(saved.id);

    const loaded = api.fin_coach_conversation_get(saved.id);
    expect(loaded?.title).toBe("Ahorro en delivery");

    const renamed = api.fin_coach_conversation_rename(saved.id, "Plan de ahorro en comidas");
    expect(renamed.title).toBe("Plan de ahorro en comidas");

    const del = api.fin_coach_conversation_delete(saved.id);
    expect(del.ok).toBe(true);
    expect(api.fin_coach_conversations().length).toBe(0);
  });
});
