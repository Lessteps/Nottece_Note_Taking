import { describe, expect, it } from "vitest";
import {
  buildReceiptUserPrompt,
  buildSplitsFromReceiptItems,
  parseScannedReceiptResponse,
} from "./financeReceipt";

const CATS = [
  { id: "comida", name: "Comida", kind: "gasto" },
  { id: "hogar", name: "Hogar", kind: "gasto" },
];
const ACCS = [
  { id: "visa", name: "Visa", type: "tarjeta_credito" },
  { id: "efectivo", name: "Efectivo", type: "efectivo" },
];

describe("financeReceipt parser & helpers", () => {
  it("parses fenced JSON, converts amounts to integer cents, and matches catalogs", () => {
    const raw = "```json\n" + JSON.stringify({
      merchant: "Supermercado Central",
      date: "2026-12-18",
      time: "19:42:10",
      total: "45,90",
      currency: "usd",
      type: "gasto",
      suggested_category_id: "Comida",
      suggested_account_id: "visa",
      tags: ["#Super", "Semana", "super"],
      items: [
        { name: "Frutas", amount: 30.0, category_id: "comida" },
        { name: "Detergente", amount: 15.9, category_id: "Hogar" },
      ],
      confidence: "high",
      notes: "Ticket legible",
    }) + "\n```";

    const parsed = parseScannedReceiptResponse(raw, {
      categories: CATS,
      accounts: ACCS,
      defaultCurrency: "USD",
      fallbackDate: "2026-12-19",
    });

    expect(parsed.merchant).toBe("Supermercado Central");
    expect(parsed.date).toBe("2026-12-18");
    expect(parsed.time).toBe("19:42");
    expect(parsed.total_cents).toBe(4590);
    expect(parsed.currency).toBe("USD");
    expect(parsed.suggested_category_id).toBe("comida");
    expect(parsed.suggested_account_id).toBe("visa");
    expect(parsed.tags).toEqual(["super", "semana"]);
    expect(parsed.items).toEqual([
      { name: "Frutas", amount_cents: 3000, category_id: "comida" },
      { name: "Detergente", amount_cents: 1590, category_id: "hogar" },
    ]);
    expect(parsed.confidence).toBe("high");

    const splits = buildSplitsFromReceiptItems(parsed.items, parsed.total_cents, "comida");
    expect(splits).toEqual([
      { category: "comida", amount_cents: 3000, note: "Frutas" },
      { category: "hogar", amount_cents: 1590, note: "Detergente" },
    ]);
  });

  it("handles fallback date, invalid totals, missing items, and malformed JSON", () => {
    const parsed = parseScannedReceiptResponse(
      JSON.stringify({
        merchant: "Café",
        date: "2026-02-31",
        total: 0,
        items: [{ name: "Latte", amount: 4.5 }],
        confidence: "unknown",
        type: "ingreso",
      }),
      { fallbackDate: "2026-12-19", defaultCurrency: "EUR" },
    );

    expect(parsed.date).toBe("2026-12-19");
    expect(parsed.total_cents).toBe(450);
    expect(parsed.currency).toBe("EUR");
    expect(parsed.type).toBe("ingreso");
    expect(parsed.confidence).toBe("medium");

    // Mismatched total returns null splits
    expect(buildSplitsFromReceiptItems(parsed.items, 999)).toBeNull();

    // Malformed JSON throws
    expect(() => parseScannedReceiptResponse("not json at all")).toThrow();

    const prompt = buildReceiptUserPrompt(CATS, ACCS, "USD", "2026-12-19");
    expect(prompt).toContain("comida: Comida");
    expect(prompt).toContain("visa: Visa");
  });
});
