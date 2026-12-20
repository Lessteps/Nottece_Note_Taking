import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { computePeriodReport } from "./financeReport";
import { FinanceManager, GASTO, INGRESO } from "./financeManager";

describe("computePeriodReport", () => {
  let dir: string;
  let fm: FinanceManager;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-finance-report-"));
    fm = new FinanceManager(dir);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("totals a period and compares categories against the previous one", () => {
    const food = fm.createCategory("Comida", GASTO, "", "#f97316", 0, false);
    const fun = fm.createCategory("Ocio", GASTO, "", "#8e24aa", 0, false);
    fm.add("2026-02-10", INGRESO, 100000, { what: "Sueldo" });
    fm.add("2026-02-12", GASTO, 20000, { what: "Carrefour", category: food.id });
    fm.add("2026-02-15", GASTO, 5000, { what: "Cine", category: fun.id });
    fm.add("2026-01-10", INGRESO, 80000, { what: "Sueldo" });
    fm.add("2026-01-12", GASTO, 10000, { what: "Carrefour", category: food.id });

    const r = computePeriodReport(fm, { from: "2026-02-01", to: "2026-02-28" }, { from: "2026-01-01", to: "2026-01-31" });

    expect(r.days).toBe(28);
    expect(r.totals).toMatchObject({ income_cents: 100000, spent_cents: 25000, net_cents: 75000, savings_rate_pct: 75, movement_count: 3 });
    expect(r.previous_totals).toMatchObject({ income_cents: 80000, spent_cents: 10000 });
    const foodRow = r.categories.find((c) => c.name === "Comida")!;
    expect(foodRow).toMatchObject({ spent_cents: 20000, previous_cents: 10000, delta_cents: 10000, delta_pct: 100, share_pct: 80 });
    expect(r.categories.find((c) => c.name === "Ocio")).toMatchObject({ previous_cents: 0, delta_pct: null });
    expect(r.categories[0]!.name).toBe("Comida");
  });

  it("counts a split expense under each of its categories", () => {
    const a = fm.createCategory("Comida", GASTO, "", "#f97316", 0, false);
    const b = fm.createCategory("Hogar", GASTO, "", "#039be5", 0, false);
    fm.add("2026-02-12", GASTO, 1000, {
      what: "Super",
      splits: [{ category: a.id, amount_cents: 600 }, { category: b.id, amount_cents: 400 }],
    });

    const r = computePeriodReport(fm, { from: "2026-02-01", to: "2026-02-28" }, null);

    expect(r.categories.map((c) => [c.name, c.spent_cents])).toEqual([["Comida", 600], ["Hogar", 400]]);
    expect(r.previous_totals).toBeNull();
    expect(r.categories[0]!.delta_pct).toBeNull();
  });

  it("groups top merchants case-insensitively and ignores income", () => {
    fm.add("2026-02-02", GASTO, 3000, { what: "Carrefour" });
    fm.add("2026-02-09", GASTO, 2000, { what: "  carrefour " });
    fm.add("2026-02-10", GASTO, 4000, { what: "Alquiler" });
    fm.add("2026-02-11", INGRESO, 9000, { what: "Carrefour reembolso" });

    const r = computePeriodReport(fm, { from: "2026-02-01", to: "2026-02-28" }, null);

    expect(r.merchants).toEqual([
      { what: "Carrefour", total_cents: 5000, count: 2 },
      { what: "Alquiler", total_cents: 4000, count: 1 },
    ]);
  });

  it("returns an empty report for a period without movements", () => {
    const r = computePeriodReport(fm, { from: "2026-02-01", to: "2026-02-07" }, null);

    expect(r.totals).toMatchObject({ income_cents: 0, spent_cents: 0, savings_rate_pct: null, movement_count: 0 });
    expect(r.categories).toEqual([]);
    expect(r.merchants).toEqual([]);
  });
});
