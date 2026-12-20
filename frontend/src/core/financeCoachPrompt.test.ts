import { describe, expect, it } from "vitest";
import { buildFinanceCoachPrompt, type FinanceContextData } from "./financeCoachPrompt.js";

describe("financeCoachPrompt", () => {
  it("genera un prompt con el balance del mes, presupuesto y ritmo de gasto", () => {
    const data: FinanceContextData = {
      currency: "$",
      monthLabel: "Octubre",
      monthTotals: {
        spent_cents: 4500000, // $45.000
        income_cents: 12000000, // $120.000
        saved_cents: 2000000, // $20.000
        balance_cents: 5500000, // $55.000
      },
      budget_cents: 8000000, // $80.000
      pace: {
        daysElapsed: 13,
        totalDays: 31,
        dailyAverageCents: 346153,
        projectedMonthEndCents: 10730769,
        status: "over",
      },
      categories: [
        { name: "Supermercado", kind: "gasto", spent_cents: 2500000, budget_cents: 4000000 },
        { name: "Salidas y ocio", kind: "gasto", spent_cents: 2000000, budget_cents: 2000000 },
      ],
      goals: [
        { name: "Fondo de emergencia", target_cents: 100000000, saved_cents: 35000000 },
      ],
      recurrents: [
        { what: "Alquiler", amount_cents: 3000000, type: "gasto", frequency: "mensual" },
      ],
      movements: [
        { date: "2026-10-12", type: "gasto", what: "Supermercado Coto", amount_cents: 1500000, category: "Supermercado" },
      ],
    };

    const prompt = buildFinanceCoachPrompt(data);

    expect(prompt).toContain("Asesor Financiero de NoteVault");
    expect(prompt).toContain("Octubre");
    expect(prompt).toContain("$45.000");
    expect(prompt).toContain("$120.000");
    expect(prompt).toContain("Ritmo de gasto: En exceso");
    expect(prompt).toContain("Supermercado");
    expect(prompt).toContain("Fondo de emergencia");
    expect(prompt).toContain("Alquiler");
    expect(prompt).toContain("Supermercado Coto");
    expect(prompt).toContain("finance-action");
    expect(prompt).toContain("CAPACIDAD DE BÚSQUEDA Y ANÁLISIS DE PERIODO");
  });

  it("maneja de forma segura un mes sin movimientos ni presupuesto", () => {
    const data: FinanceContextData = {
      currency: "€",
      monthLabel: "Noviembre",
      monthTotals: {
        spent_cents: 0,
        income_cents: 0,
        saved_cents: 0,
        balance_cents: 0,
      },
      budget_cents: 0,
      categories: [],
      goals: [],
      recurrents: [],
    };

    const prompt = buildFinanceCoachPrompt(data);

    expect(prompt).toContain("Asesor Financiero de NoteVault");
    expect(prompt).toContain("Noviembre");
    expect(prompt).toContain("Sin presupuesto mensual establecido");
    expect(prompt).toContain("Sin gastos registrados este mes");
  });
  it("incluye el historial mensual, la ventana de movimientos y las facturas adjuntas", () => {
    const prompt = buildFinanceCoachPrompt({
      currency: "$",
      monthLabel: "Diciembre",
      monthTotals: { spent_cents: 1000, income_cents: 5000, saved_cents: 0, balance_cents: 4000 },
      budget_cents: 0,
      categories: [],
      goals: [],
      recurrents: [],
      monthlyHistory: [
        { month: "2026-11", income_cents: 9000, spent_cents: 3000, saved_cents: 500, balance_cents: 6000, receipt_count: 2,
          top_categories: [{ name: "Super", spent_cents: 2000 }] },
        { month: "2026-12", income_cents: 5000, spent_cents: 1000, saved_cents: 0, balance_cents: 4000, receipt_count: 0, top_categories: [] },
      ],
      movementsWindow: { from: "2026-09-22", to: "2026-12-20", truncated: true },
      movements: [
        { id: "mv42", date: "2026-12-18", type: "gasto", what: "Carrefour", amount_cents: 1000, category: "Super", account: "Visa", receipt: true },
        { date: "2026-12-17", type: "gasto", what: "Kiosco", amount_cents: 200 },
      ],
    });

    expect(prompt).toContain("Historial mensual (2 meses");
    expect(prompt).toContain("2026-11: ingresos");
    expect(prompt).toContain("facturas: 2");
    expect(prompt).toContain("top: Super");
    expect(prompt).toContain("del 2026-09-22 al 2026-12-20");
    expect(prompt).toContain("1 con factura adjunta");
    expect(prompt).toContain("solo los más recientes");
    expect(prompt).toContain("Carrefour");
    expect(prompt).toContain("@Visa [factura adjunta] {id:mv42}");
    expect(prompt).toContain("edit_movement");
    expect(prompt).not.toMatch(/Kiosco[^\n]*\[factura adjunta\]/);
  });

  it("omite el historial cuando solo hay un mes", () => {
    const prompt = buildFinanceCoachPrompt({
      currency: "$",
      monthLabel: "Enero",
      monthTotals: { spent_cents: 0, income_cents: 0, saved_cents: 0, balance_cents: 0 },
      budget_cents: 0,
      categories: [],
      goals: [],
      recurrents: [],
      monthlyHistory: [
        { month: "2026-01", income_cents: 0, spent_cents: 0, saved_cents: 0, balance_cents: 0, receipt_count: 0, top_categories: [] },
      ],
    });
    expect(prompt).not.toContain("Historial mensual (");
  });
  it("muestra los ítems de una factura escaneada bajo su movimiento", () => {
    const prompt = buildFinanceCoachPrompt({
      currency: "$",
      monthLabel: "Diciembre",
      monthTotals: { spent_cents: 0, income_cents: 0, saved_cents: 0, balance_cents: 0 },
      budget_cents: 0,
      categories: [],
      goals: [],
      recurrents: [],
      movements: [
        { date: "2026-12-18", type: "gasto", what: "Carrefour", amount_cents: 1500, receipt: true,
          items: [{ name: "Leche", amount_cents: 500, category: "Comida" }, { name: "Jabón", amount_cents: 1000 }] },
        { date: "2026-12-17", type: "gasto", what: "Kiosco", amount_cents: 200 },
      ],
    });

    expect(prompt).toContain("      - Leche: $5,00 (Comida)");
    expect(prompt).toContain("      - Jabón: $10,00");
    expect(prompt).toMatch(/Kiosco[^\n]*\n(?!      - )/);
  });
});
