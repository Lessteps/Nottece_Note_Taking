// Executive Dashboard domain engine: Savings Rate, Emergency Runway,
// Multi-Currency Consolidation, Top Merchants, and Spending Anomaly Alerts.

import { parseIsoDate, todayIso } from "./dates.js";
import { AHORRO, FinanceManager, GASTO, RETIRO, totals } from "./financeManager.js";
import type {
  FinAnomalyAlert,
  FinCurrencyBreakdown,
  FinExecutiveDashboard,
  FinTopMerchant,
} from "../lib/types.js";

function stepMonth(year: number, month: number, delta: number): [number, number] {
  const total = year * 12 + (month - 1) + delta;
  const y = Math.floor(total / 12);
  const m = ((total % 12) + 12) % 12 + 1;
  return [y, m];
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function savingsRatePct(incomeCents: number, expenseCents: number): number | null {
  if (incomeCents <= 0) return null;
  return Math.round(((incomeCents - expenseCents) / incomeCents) * 1000) / 10;
}

export function computeExecutiveDashboard(
  fm: FinanceManager,
  todayStr: string = todayIso(),
): FinExecutiveDashboard {
  const parsed = parseIsoDate(todayStr) ?? new Date();
  const baseDate = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  const baseIso = todayIso(baseDate);
  const year = baseDate.getFullYear();
  const month = baseDate.getMonth() + 1;
  const monthStr = `${year}-${pad2(month)}`;

  const base_currency = fm.currency().toUpperCase().trim();
  const fx_rates = fm.fxRates();

  // ── 1. Savings Rate (current month + 3m rolling average) ─────────────
  const curPairs = fm.month(year, month);
  const curTotals = totals(curPairs.map(([, m]) => m));
  const month_savings_rate_pct = savingsRatePct(curTotals.ingreso, curTotals.gasto);

  const priorMonthStats: Array<{ ingreso: number; gasto: number; byCat: Record<string, number>; txs: number[] }> = [];
  for (let back = 1; back <= 3; back++) {
    const [py, pm] = stepMonth(year, month, -back);
    const pairs = fm.month(py, pm);
    const t = totals(pairs.map(([, m]) => m));
    const byCat = FinanceManager.byCategory(pairs, GASTO);
    const txs = pairs
      .filter(([, m]) => m.type === GASTO)
      .map(([, m]) => Math.abs(Math.trunc(m.amount_cents || 0)))
      .filter((v) => v > 0);
    priorMonthStats.push({ ingreso: t.ingreso, gasto: t.gasto, byCat, txs });
  }

  // 3-month rolling window: current + 2 prior months with income
  const rollingMonths = [
    { ingreso: curTotals.ingreso, gasto: curTotals.gasto },
    priorMonthStats[0]!,
    priorMonthStats[1]!,
  ].filter((m) => m.ingreso > 0);
  const rollingRates = rollingMonths
    .map((m) => savingsRatePct(m.ingreso, m.gasto))
    .filter((v): v is number => v !== null);
  const avg3m_savings_rate_pct = rollingRates.length > 0
    ? Math.round((rollingRates.reduce((a, b) => a + b, 0) / rollingRates.length) * 10) / 10
    : null;

  // ── 2. Multi-Currency Consolidation ──────────────────────────────────
  const { accounts } = fm.accountBalances(false);
  const currencyMap = new Map<string, FinCurrencyBreakdown>();
  const missingSet = new Set<string>();
  let consolidated_assets_cents = 0;
  let consolidated_liabilities_cents = 0;
  let liquid_assets_cents = 0;

  for (const acc of accounts) {
    if (acc.include_in_net_worth === false) continue;

    const bal = Math.trunc(acc.balance_cents || 0);
    const code = String(acc.currency || base_currency).toUpperCase().trim() || base_currency;
    const conv = fm.convertToBase(bal, code, fx_rates);

    if (acc.type !== "tarjeta_credito" && bal > 0) {
      liquid_assets_cents += conv.converted_cents;
    }

    if (conv.missing_rate) {
      missingSet.add(code);
    }

    if (conv.converted_cents >= 0) {
      consolidated_assets_cents += conv.converted_cents;
    } else {
      consolidated_liabilities_cents += -conv.converted_cents;
    }

    const existing = currencyMap.get(code) ?? {
      currency: code,
      account_count: 0,
      native_assets_cents: 0,
      native_liabilities_cents: 0,
      native_net_cents: 0,
      converted_net_cents: 0,
      rate: conv.rate,
      missing_rate: conv.missing_rate,
    };
    existing.account_count += 1;
    if (bal >= 0) existing.native_assets_cents += bal;
    else existing.native_liabilities_cents += -bal;
    existing.native_net_cents += bal;
    existing.converted_net_cents += conv.converted_cents;
    existing.rate = conv.rate;
    existing.missing_rate = conv.missing_rate;
    currencyMap.set(code, existing);
  }

  const by_currency = Array.from(currencyMap.values()).sort((a, b) => {
    if (a.currency === base_currency) return -1;
    if (b.currency === base_currency) return 1;
    return a.currency.localeCompare(b.currency);
  });

  // Fallback for emergency runway when user has 0 accounts configured
  if (accounts.length === 0) {
    let saved = 0;
    for (const d of fm.allDays()) {
      for (const m of fm.day(d)) {
        const amt = Math.abs(Math.trunc(m.amount_cents || 0));
        if (m.type === AHORRO) saved += amt;
        else if (m.type === RETIRO) saved -= amt;
      }
    }
    liquid_assets_cents = Math.max(0, saved);
  }

  // ── 3. Emergency Runway ──────────────────────────────────────────────
  const priorBurns = priorMonthStats.map((p) => p.gasto).filter((v) => v > 0);
  const avg_monthly_burn_cents = priorBurns.length > 0
    ? Math.round(priorBurns.reduce((a, b) => a + b, 0) / priorBurns.length)
    : curTotals.gasto;
  const runway_months = avg_monthly_burn_cents > 0
    ? Math.round((liquid_assets_cents / avg_monthly_burn_cents) * 10) / 10
    : null;
  const runwayStatus: FinExecutiveDashboard["runway"]["status"] =
    runway_months === null
      ? "unknown"
      : runway_months >= 6
        ? "strong"
        : runway_months >= 3
          ? "moderate"
          : "low";

  // ── 4. Top Merchants (current month expenses) ────────────────────────
  const merchantAgg = new Map<
    string,
    { label: string; total_cents: number; count: number; cats: Map<string, number> }
  >();
  for (const [, m] of curPairs) {
    if (m.type !== GASTO) continue;
    const rawName = String(m.what || "").trim();
    if (!rawName) continue;
    const key = rawName.toLowerCase();
    const amt = Math.abs(Math.trunc(m.amount_cents || 0));
    if (!amt) continue;
    const entry = merchantAgg.get(key) ?? {
      label: rawName,
      total_cents: 0,
      count: 0,
      cats: new Map<string, number>(),
    };
    entry.total_cents += amt;
    entry.count += 1;
    const cid = String(m.category || "");
    if (cid) entry.cats.set(cid, (entry.cats.get(cid) ?? 0) + amt);
    merchantAgg.set(key, entry);
  }

  const top_merchants: FinTopMerchant[] = Array.from(merchantAgg.values())
    .sort((a, b) => b.total_cents - a.total_cents)
    .slice(0, 8)
    .map((e) => {
      let primary_category_id = "";
      let maxCatAmt = -1;
      for (const [cid, amt] of e.cats.entries()) {
        if (amt > maxCatAmt) {
          maxCatAmt = amt;
          primary_category_id = cid;
        }
      }
      return {
        merchant: e.label,
        total_cents: e.total_cents,
        count: e.count,
        share_pct: curTotals.gasto > 0 ? Math.round((e.total_cents / curTotals.gasto) * 1000) / 10 : 0,
        primary_category_id,
      };
    });

  // ── 5. Anomaly Alerts (category spikes + large transactions) ─────────
  const anomalies: FinAnomalyAlert[] = [];
  const catNames = new Map<string, string>();
  for (const c of fm.categories(GASTO, true)) {
    catNames.set(String(c.id), String(c.name || c.id));
  }

  const curByCat = FinanceManager.byCategory(curPairs, GASTO);
  for (const [cid, curAmt] of Object.entries(curByCat)) {
    if (curAmt <= 0) continue;
    const priorVals = priorMonthStats
      .map((p) => p.byCat[cid] ?? 0)
      .filter((v) => v > 0);
    if (priorVals.length === 0) continue;
    const baseline = Math.round(priorVals.reduce((a, b) => a + b, 0) / priorVals.length);
    if (baseline > 0 && curAmt >= baseline * 1.5 && curAmt - baseline >= 1000) {
      const ratio = Math.round((curAmt / baseline) * 10) / 10;
      const catLabel = catNames.get(cid) || cid;
      anomalies.push({
        id: `spike:${cid}`,
        kind: "category_spike",
        severity: ratio >= 2.2 ? "high" : "warn",
        title: `Pico en ${catLabel}`,
        detail: `${ratio}x sobre el promedio de los últimos ${priorVals.length} ${priorVals.length === 1 ? "mes" : "meses"}`,
        amount_cents: curAmt,
        baseline_cents: baseline,
        ratio,
        category_id: cid,
      });
    }
  }

  const priorTxs = priorMonthStats.flatMap((p) => p.txs);
  if (priorTxs.length >= 4) {
    const avgTx = Math.round(priorTxs.reduce((a, b) => a + b, 0) / priorTxs.length);
    if (avgTx > 0) {
      for (const [, m] of curPairs) {
        if (m.type !== GASTO) continue;
        const amt = Math.abs(Math.trunc(m.amount_cents || 0));
        if (amt >= avgTx * 2.5 && amt >= 2500) {
          const ratio = Math.round((amt / avgTx) * 10) / 10;
          const what = String(m.what || "Gasto sin detalle").trim();
          anomalies.push({
            id: `tx:${m.id}`,
            kind: "large_transaction",
            severity: ratio >= 4 ? "high" : "warn",
            title: `Gasto inusual: ${what}`,
            detail: `${ratio}x sobre el ticket promedio reciente`,
            amount_cents: amt,
            baseline_cents: avgTx,
            ratio,
            ...(m.category ? { category_id: String(m.category) } : {}),
          });
        }
      }
    }
  }

  anomalies.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "high" ? -1 : 1;
    return b.ratio - a.ratio;
  });

  return {
    today: baseIso,
    month: monthStr,
    base_currency,
    fx_rates,
    savings: {
      month_income_cents: curTotals.ingreso,
      month_expense_cents: curTotals.gasto,
      month_net_saved_cents: curTotals.ingreso - curTotals.gasto,
      month_explicit_saved_cents: curTotals.ahorro - curTotals.retiro,
      month_savings_rate_pct,
      avg3m_savings_rate_pct,
    },
    runway: {
      liquid_assets_cents,
      avg_monthly_burn_cents,
      runway_months,
      status: runwayStatus,
    },
    multi_currency: {
      consolidated_assets_cents,
      consolidated_liabilities_cents,
      consolidated_net_worth_cents: consolidated_assets_cents - consolidated_liabilities_cents,
      by_currency,
      missing_currencies: Array.from(missingSet).sort(),
    },
    top_merchants,
    anomalies: anomalies.slice(0, 5),
    active_rules_count: fm.rules().length,
  };
}
