// Free-range finance report: totals, spending by category and top merchants for a period, each
// compared with another period (e.g. this quarter against the previous one). Pure over the vault.

import { parseIsoDate } from "./dates.js";
import { FinanceManager, GASTO, INGRESO, AHORRO, totals } from "./financeManager.js";
import type { FinPeriodReport, FinReportCategoryRow, FinReportTotals } from "../lib/types.js";

const TOP_MERCHANTS = 10;

export interface ReportRange {
  from: string;
  to: string;
}

function inclusiveDays(r: ReportRange): number {
  const a = parseIsoDate(r.from);
  const b = parseIsoDate(r.to);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1;
}

function reportTotals(pairs: [Date, Record<string, any>][], days: number): FinReportTotals {
  const t = totals(pairs.map(([, m]) => m));
  const income = t[INGRESO];
  const spent = t[GASTO];
  return {
    income_cents: income,
    spent_cents: spent,
    saved_cents: t[AHORRO],
    net_cents: income - spent,
    savings_rate_pct: income > 0 ? Math.round(((income - spent) / income) * 1000) / 10 : null,
    daily_spend_cents: days > 0 ? Math.round(spent / days) : 0,
    movement_count: pairs.length,
  };
}

function pct(delta: number, base: number): number | null {
  return base > 0 ? Math.round((delta / base) * 1000) / 10 : null;
}

export function computePeriodReport(
  fm: FinanceManager,
  period: ReportRange,
  previous: ReportRange | null,
): FinPeriodReport {
  const cur = fm.range(period.from, period.to);
  const prev = previous ? fm.range(previous.from, previous.to) : null;
  const days = inclusiveDays(period);

  const catMap = fm.categoryMap();
  const spentNow = FinanceManager.byCategory(cur, GASTO);
  const spentBefore = prev ? FinanceManager.byCategory(prev, GASTO) : {};
  const totalSpent = Object.values(spentNow).reduce((a, b) => a + b, 0);

  const ids = new Set([...Object.keys(spentNow), ...Object.keys(spentBefore)]);
  const categories: FinReportCategoryRow[] = [...ids]
    .map((id) => {
      const spent = spentNow[id] ?? 0;
      const before = spentBefore[id] ?? 0;
      const c = catMap[id];
      return {
        id,
        name: c?.name ? String(c.name) : id ? id : "Sin categoría",
        colour: c?.colour ? String(c.colour) : "",
        spent_cents: spent,
        previous_cents: before,
        delta_cents: spent - before,
        delta_pct: prev ? pct(spent - before, before) : null,
        share_pct: totalSpent > 0 ? Math.round((spent / totalSpent) * 1000) / 10 : 0,
      };
    })
    .filter((r) => r.spent_cents > 0 || r.previous_cents > 0)
    .sort((a, b) => b.spent_cents - a.spent_cents || b.previous_cents - a.previous_cents);

  const byMerchant = new Map<string, { what: string; total_cents: number; count: number }>();
  for (const [, m] of cur) {
    if (m.type !== GASTO) continue;
    const what = String(m.what || "").replace(/\s+/g, " ").trim();
    if (!what) continue;
    const key = what.toLowerCase();
    const row = byMerchant.get(key) ?? { what, total_cents: 0, count: 0 };
    row.total_cents += Math.abs(Number(m.amount_cents) || 0);
    row.count += 1;
    byMerchant.set(key, row);
  }
  const merchants = [...byMerchant.values()].sort((a, b) => b.total_cents - a.total_cents).slice(0, TOP_MERCHANTS);

  return {
    period,
    previous,
    days,
    totals: reportTotals(cur, days),
    previous_totals: prev && previous ? reportTotals(prev, inclusiveDays(previous)) : null,
    categories,
    merchants,
  };
}
