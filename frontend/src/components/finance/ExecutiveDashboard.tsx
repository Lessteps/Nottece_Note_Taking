// Resumen ejecutivo: savings rate, emergency runway, multi-currency consolidation,
// top merchants, spending anomaly alerts, and quick FX rate settings.

import { AlertTriangle, CheckCircle2, Globe, LayoutDashboard, PiggyBank, Plus, ShieldCheck, Sparkles, Store, Wallet } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import { todayIso } from "../../lib/tasks";
import type { FinExecutiveDashboard, FinNetWorthHistory } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { Donut, SmoothSparkline } from "../common/charts";
import { GhostButton, inputBase, PrimaryButton } from "../common/forms";
import { DeltaBadge, EmptyState, IconChip, ProgressBar } from "../common/kit";
import { Panel } from "../common/StatTile";
import { cn } from "../ui";
import { TYPE_COLOURS } from "./parts";
import { ink } from "../../lib/ink";

const COMMON_CURRENCIES = ["USD", "EUR", "COP", "ARS", "MXN", "GBP", "BRL", "CLP", "PEN"];

const MERCHANT_COLOURS = ["#f2555a", "#ff9632", "#eab308", "#38bdf8", "#a78bfa", "#34d399", "#f472b6", "#94a3b8"];

function monthLabel(month: string): string {
  const d = new Date(`${month}-01T00:00:00`);
  return Number.isNaN(d.getTime()) ? month : d.toLocaleDateString("es", { month: "long", year: "numeric" });
}

/** One plain-language sentence that answers "how am I doing this month?" */
function headline(rate: number | null): string {
  if (rate === null) return "registra ingresos y gastos para ver tu panorama.";
  if (rate < 0) return "este mes gastas más de lo que ingresas.";
  if (rate >= 20) return `vas muy bien: ahorras el ${rate}% de tus ingresos.`;
  if (rate >= 5) return `ahorras el ${rate}% de tus ingresos; la meta sana es 20%.`;
  return `ahorro bajo (${rate}%): revisa tus gastos principales.`;
}

/** KPI with a target: figure, progress toward the goal and the numbers behind it. */
function HealthCard({ icon, label, value, colour, progress, target, detail, hint }: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  colour: string;
  progress: number;
  target: string;
  detail: string;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line bg-card px-4 py-3.5 shadow-sm" title={hint}>
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-faint">{icon}{label}</div>
      <div className="text-[26px] font-semibold leading-none tracking-tight" style={{ color: ink(colour) }}>{value}</div>
      <div>
        <ProgressBar value={Math.max(0, progress)} max={1} colour={colour} height={6} label={label} />
        <div className="mt-1 flex justify-between text-[11px] text-faint"><span>{detail}</span><span>{target}</span></div>
      </div>
    </div>
  );
}

function savingsColour(pct: number | null): string {
  if (pct === null) return "var(--nv-dim)";
  if (pct >= 20) return "var(--nv-mint)";
  if (pct >= 5) return "#ff9632";
  if (pct < 0) return "var(--nv-danger)";
  return "var(--nv-text)";
}

function runwayColour(status: FinExecutiveDashboard["runway"]["status"]): string {
  if (status === "strong") return "var(--nv-mint)";
  if (status === "moderate") return "#ff9632";
  if (status === "low") return "var(--nv-danger)";
  return "var(--nv-dim)";
}

export function ExecutiveDashboard() {
  const meta = useFinance((s) => s.meta);
  const version = useFinance((s) => s.version);
  const changed = useFinance((s) => s.changed);
  const setView = useFinance((s) => s.setView);
  const toast = useApp((s) => s.toast);

  const [dash, setDash] = useState<FinExecutiveDashboard | null>(null);
  const [history, setHistory] = useState<FinNetWorthHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [fxOpen, setFxOpen] = useState(false);
  const [fxDraft, setFxDraft] = useState<Record<string, string>>({});
  const [newFxCode, setNewFxCode] = useState("");
  const [newFxRate, setNewFxRate] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.finExecutiveDashboard(todayIso())
      .then((res) => {
        if (!active) return;
        setDash(res);
      })
      .catch((e) => {
        if (active) toast("error", (e as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [version, toast]);

  // The net-worth trend is decoration: when it can't load, the hero simply shows no curve.
  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => api.finWealthForecast({ today: todayIso(), months: 12 }))
      .then((res) => {
        if (active) setHistory(res.net_worth_history);
      })
      .catch(() => {
        if (active) setHistory(null);
      });
    return () => {
      active = false;
    };
  }, [version]);

  const openFxEditor = () => {
    if (!dash) return;
    const draft: Record<string, string> = {};
    for (const [k, v] of Object.entries(dash.fx_rates)) {
      draft[k] = String(v);
    }
    for (const m of dash.multi_currency.missing_currencies) {
      if (!(m in draft)) draft[m] = "";
    }
    setFxDraft(draft);
    setNewFxCode("");
    setNewFxRate("");
    setFxOpen(true);
  };

  const saveBaseCurrency = async (next: string) => {
    try {
      await api.finCurrencySet(next);
      await changed();
      toast("info", `Moneda base actualizada a ${next}.`);
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  const addFxRow = () => {
    const code = newFxCode.toUpperCase().trim();
    if (!/^[A-Z]{2,8}$/.test(code)) {
      toast("error", "Código de moneda inválido (ej. EUR, COP, ARS).");
      return;
    }
    setFxDraft((prev) => ({ ...prev, [code]: newFxRate.trim() }));
    setNewFxCode("");
    setNewFxRate("");
  };

  const saveFxRates = async () => {
    const payload: Record<string, number> = {};
    for (const [code, raw] of Object.entries(fxDraft)) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const rate = Number(trimmed.replace(",", "."));
      if (!Number.isFinite(rate) || rate <= 0) {
        toast("error", `Tasa inválida para ${code}.`);
        return;
      }
      payload[code] = rate;
    }
    try {
      await api.finFxRatesSet(payload);
      setFxOpen(false);
      await changed();
      toast("info", "Tasas de cambio actualizadas.");
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  const baseCurr = dash?.base_currency || meta?.currency || "USD";
  const currencyOptions = Array.from(new Set([...COMMON_CURRENCIES, baseCurr]));
  const netWorth = dash?.multi_currency.consolidated_net_worth_cents ?? 0;
  const trend = (history?.points ?? []).map((p) => p.net_worth_cents);

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <LayoutDashboard size={20} className="text-accent" />
        <div className="min-w-0">
          <h1 className="text-[21px] font-semibold leading-tight text-text">Resumen ejecutivo</h1>
          {dash && (
            <p className="text-[12.5px] text-dim" data-dash-headline>
              <span className="capitalize">{monthLabel(dash.month)}</span> · {headline(dash.savings.month_savings_rate_pct)}
            </p>
          )}
        </div>
        <span className="flex-1" />
        <label className="flex items-center gap-2 text-[12px] text-dim">
          Moneda base
          <select
            aria-label="Moneda base"
            className={cn(inputBase, "w-auto py-1 text-[12px] font-mono")}
            value={baseCurr}
            onChange={(e) => void saveBaseCurrency(e.target.value)}
          >
            {currencyOptions.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        <GhostButton onClick={openFxEditor}>
          <Globe size={13} /> Tasas de cambio
        </GhostButton>
      </div>

      {loading && !dash ? (
        <div className="py-12 text-center text-[13px] text-faint">Calculando resumen ejecutivo…</div>
      ) : dash && (
        <>
          {/* KPI Hero Row */}
          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-3">
            {/* Net worth hero */}
            <button
              type="button"
              onClick={() => setView("cuentas")}
              aria-label={`Patrimonio consolidado (${baseCurr})`}
              className="group relative overflow-hidden rounded-2xl border border-line bg-card p-5 text-left shadow-sm transition-colors hover:border-line-strong @2xl:col-span-2"
            >
              <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-faint">
                <Wallet size={13} /> Patrimonio consolidado ({baseCurr})
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
                <span
                  className="text-[38px] font-semibold leading-none tracking-tight"
                  style={{ color: netWorth >= 0 ? "var(--nv-text)" : "var(--nv-danger)" }}
                >
                  {formatMoney(netWorth, baseCurr, netWorth < 0)}
                </span>
                <DeltaBadge value={history?.delta_pct} />
                {history && history.delta_cents !== 0 && (
                  <span className="text-[12px] text-faint">
                    {formatMoney(history.delta_cents, baseCurr, true)} en {history.months} meses
                  </span>
                )}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-4 text-[12px]">
                <div>
                  <div className="text-faint">Activos</div>
                  <div className="font-mono text-[15px] font-semibold text-mint">
                    {formatMoney(dash.multi_currency.consolidated_assets_cents, baseCurr)}
                  </div>
                </div>
                <div>
                  <div className="text-faint">Deudas</div>
                  <div className="font-mono text-[15px] font-semibold text-danger">
                    {formatMoney(dash.multi_currency.consolidated_liabilities_cents, baseCurr)}
                  </div>
                </div>
              </div>
              {trend.length >= 2 && (
                <div className="-mx-5 -mb-5 mt-3" data-networth-trend>
                  <SmoothSparkline values={trend} colour="var(--nv-mint)" height={64} strokeWidth={2.5} />
                </div>
              )}
            </button>

            {/* This month's flow */}
            <Panel title="Flujo del mes" subtitle="Ingresos vs. gastos" icon={<IconChip colour="var(--nv-accent)"><PiggyBank size={16} /></IconChip>}>
              <div className="space-y-3 text-[12.5px]">
                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="text-dim">Ingresos</span>
                    <span className="font-mono font-semibold text-mint">{formatMoney(dash.savings.month_income_cents, baseCurr)}</span>
                  </div>
                  <ProgressBar value={dash.savings.month_income_cents} max={Math.max(dash.savings.month_income_cents, dash.savings.month_expense_cents, 1)} colour="var(--nv-mint)" label="Ingresos del mes" />
                </div>
                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="text-dim">Gastos</span>
                    <span className="font-mono font-semibold" style={{ color: ink(TYPE_COLOURS.gasto) }}>{formatMoney(dash.savings.month_expense_cents, baseCurr)}</span>
                  </div>
                  <ProgressBar value={dash.savings.month_expense_cents} max={Math.max(dash.savings.month_income_cents, dash.savings.month_expense_cents, 1)} colour={TYPE_COLOURS.gasto} label="Gastos del mes" />
                </div>
                <div className="flex justify-between border-t border-line pt-2.5">
                  <span className="text-dim">Ahorrado</span>
                  <span
                    className="font-mono text-[14px] font-semibold"
                    style={{ color: dash.savings.month_net_saved_cents >= 0 ? "var(--nv-mint)" : "var(--nv-danger)" }}
                  >
                    {formatMoney(dash.savings.month_net_saved_cents, baseCurr, true)}
                  </span>
                </div>
              </div>
            </Panel>
          </div>

          <div className="grid grid-cols-1 gap-3 @md:grid-cols-3">
            <HealthCard
              icon={<PiggyBank size={13} />}
              label="Tasa de ahorro"
              value={dash.savings.month_savings_rate_pct !== null ? `${dash.savings.month_savings_rate_pct}%` : "—"}
              colour={savingsColour(dash.savings.month_savings_rate_pct)}
              progress={(dash.savings.month_savings_rate_pct ?? 0) / 20}
              target="meta 20%"
              detail={dash.savings.avg3m_savings_rate_pct !== null ? `Promedio 3 meses: ${dash.savings.avg3m_savings_rate_pct}%` : "Sin historial aún"}
              hint={
                dash.savings.avg3m_savings_rate_pct !== null
                  ? `Promedio 3 meses: ${dash.savings.avg3m_savings_rate_pct}%`
                  : "Registra ingresos y gastos para calcular la tasa de ahorro"
              }
            />
            <HealthCard
              icon={<ShieldCheck size={13} />}
              label="Fondo de emergencia"
              value={dash.runway.runway_months !== null ? `${dash.runway.runway_months} m` : "—"}
              colour={runwayColour(dash.runway.status)}
              progress={(dash.runway.runway_months ?? 0) / 6}
              target="meta 6 meses"
              detail={`Gasto ref. ${formatMoney(dash.runway.avg_monthly_burn_cents, baseCurr)}/mes`}
              hint={`Activos líquidos: ${formatMoney(dash.runway.liquid_assets_cents, baseCurr)} · Gasto mensual ref.: ${formatMoney(dash.runway.avg_monthly_burn_cents, baseCurr)}`}
            />
            <HealthCard
              icon={<AlertTriangle size={13} />}
              label="Alertas del mes"
              value={dash.anomalies.length}
              colour={
                dash.anomalies.some((a) => a.severity === "high")
                  ? "var(--nv-danger)"
                  : dash.anomalies.length > 0
                    ? "#ff9632"
                    : "var(--nv-mint)"
              }
              progress={Math.min(1, dash.anomalies.length / 5)}
              target="de 5 máx."
              detail={dash.anomalies[0]?.title ?? "Todo dentro de lo habitual"}
            />
          </div>

          {/* Inline FX Rates Editor */}
          {fxOpen && (
            <Panel
              title={`Tasas de cambio hacia ${baseCurr}`}
              action={<GhostButton onClick={() => setFxOpen(false)}>Cerrar</GhostButton>}
            >
              <div className="space-y-3">
                <p className="text-[12px] text-faint">
                  Indica cuántas unidades de <b>{baseCurr}</b> equivale <b>1 unidad</b> de cada moneda extranjera (ej. 1 EUR = 1.10 USD).
                </p>
                <div className="grid grid-cols-1 gap-2 @md:grid-cols-2">
                  {Object.entries(fxDraft).map(([code, val]) => (
                    <label key={code} className="flex items-center gap-2 text-[12.5px] text-dim">
                      <span className="w-16 font-mono font-semibold text-text">1 {code} =</span>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        aria-label={`Tasa ${code}`}
                        className={cn(inputBase, "flex-1 py-1 font-mono text-[12px]")}
                        placeholder="Ej. 1.10"
                        value={val}
                        onChange={(e) => setFxDraft((prev) => ({ ...prev, [code]: e.target.value }))}
                      />
                      <span className="font-mono text-[11px] text-faint">{baseCurr}</span>
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
                  <input
                    className={cn(inputBase, "w-24 py-1 font-mono text-[12px] uppercase")}
                    placeholder="EUR"
                    maxLength={8}
                    value={newFxCode}
                    onChange={(e) => setNewFxCode(e.target.value)}
                  />
                  <input
                    type="number"
                    step="any"
                    min={0}
                    className={cn(inputBase, "w-32 py-1 font-mono text-[12px]")}
                    placeholder="Tasa"
                    value={newFxRate}
                    onChange={(e) => setNewFxRate(e.target.value)}
                  />
                  <GhostButton onClick={addFxRow}><Plus size={12} /> Agregar moneda</GhostButton>
                  <span className="flex-1" />
                  <PrimaryButton onClick={() => void saveFxRates()}>Guardar tasas</PrimaryButton>
                </div>
              </div>
            </Panel>
          )}

          {/* Anomaly Alerts */}
          {dash.anomalies.length === 0 ? (
            <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-line bg-card px-4 py-3 text-[13px]">
              <CheckCircle2 size={16} className="flex-none text-mint" />
              <span className="font-medium text-text">Sin gastos inusuales detectados este mes.</span>
              <span className="text-faint">Tu gasto se mantiene dentro de lo habitual en cada categoría.</span>
            </div>
          ) : (
          <Panel title="Alertas de gastos inusuales" subtitle="Gastos que se salen de tu patrón" icon={<IconChip colour="var(--nv-warn, #ff9632)"><AlertTriangle size={16} /></IconChip>}>
              <div className="space-y-2">
                {dash.anomalies.map((a) => {
                  const isHigh = a.severity === "high";
                  return (
                    <div
                      key={a.id}
                      data-anomaly-item={a.id}
                      className={cn(
                        "flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2",
                        isHigh
                          ? "border-red-500/40 bg-red-500/10"
                          : "border-amber-500/40 bg-amber-500/10",
                      )}
                    >
                      <AlertTriangle
                        size={15}
                        className={isHigh ? "flex-none text-red-400" : "flex-none text-amber-400"}
                      />
                      <div className="min-w-[160px] flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold text-text">{a.title}</span>
                          <span
                            className={cn(
                              "rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                              isHigh
                                ? "border-red-500/40 bg-red-500/15 text-red-400"
                                : "border-amber-500/40 bg-amber-500/15 text-amber-400",
                            )}
                          >
                            {isHigh ? "Alta" : "Atención"}
                          </span>
                        </div>
                        <div className="text-[11.5px] text-dim">{a.detail}</div>
                      </div>
                      <div className="text-right font-mono text-[12px]">
                        <div className={isHigh ? "font-semibold text-red-400" : "font-semibold text-amber-400"}>
                          {formatMoney(a.amount_cents, baseCurr)}
                        </div>
                        <div className="text-[10.5px] text-faint">Ref: {formatMoney(a.baseline_cents, baseCurr)}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
          </Panel>
          )}

          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
            {/* Multi-Currency Consolidation */}
            <Panel
              title="Consolidación multimoneda"
              action={
                <GhostButton onClick={openFxEditor} className="py-0.5 text-[11.5px]">
                  Configurar tasas
                </GhostButton>
              }
            >
              {dash.multi_currency.by_currency.length === 0 ? (
                <p className="text-[13px] text-faint">
                  Crea cuentas en distintas monedas para consolidar tu patrimonio neto en {baseCurr}.
                </p>
              ) : (
                <div className="space-y-3">
                  {dash.multi_currency.missing_currencies.length > 0 && (
                    <div
                      data-missing-fx-banner
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-400"
                    >
                      <AlertTriangle size={14} className="flex-none" />
                      <span>
                        Falta tasa de cambio para: <b>{dash.multi_currency.missing_currencies.join(", ")}</b> (usando 1:1).
                      </span>
                      <GhostButton onClick={openFxEditor} className="ml-auto py-0.5 text-[11px]">
                        Definir ahora
                      </GhostButton>
                    </div>
                  )}
                  <div className="overflow-x-auto rounded-lg border border-line">
                    <table className="w-full text-left text-[12px]">
                      <thead className="border-b border-line bg-elevated/50 font-mono text-[10px] uppercase tracking-wider text-faint">
                        <tr>
                          <th className="px-2 py-1.5">Moneda</th>
                          <th className="whitespace-nowrap px-2 py-1.5 text-right">Cuentas</th>
                          <th className="whitespace-nowrap px-2 py-1.5 text-right">Neto nativo</th>
                          <th className="whitespace-nowrap px-2 py-1.5 text-right">Tasa</th>
                          <th className="whitespace-nowrap px-2 py-1.5 text-right">En {baseCurr}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {dash.multi_currency.by_currency.map((c) => (
                          <tr key={c.currency}>
                            <td className="px-2 py-1.5 font-mono font-semibold text-text">
                              {c.currency}
                              {c.missing_rate && (
                                <span className="ml-1.5 rounded bg-amber-500/15 px-1 py-0.5 text-[9.5px] text-amber-400">
                                  sin tasa
                                </span>
                              )}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono text-dim">{c.account_count}</td>
                            <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono text-text">
                              {formatMoney(c.native_net_cents, c.currency, c.native_net_cents < 0)}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono text-faint">{c.rate}</td>
                            <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono font-semibold text-text">
                              {formatMoney(c.converted_net_cents, baseCurr, c.converted_net_cents < 0)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Panel>

            {/* Top Merchants */}
            <Panel
              title="Principales comercios del mes"
              subtitle="Dónde se fue el gasto"
              icon={<IconChip colour={TYPE_COLOURS.gasto}><Store size={16} /></IconChip>}
            >
              {dash.top_merchants.length === 0 ? (
                <EmptyState icon={<Store size={18} />} title="Aún no hay gastos con detalle este mes." hint="Cuando registres gastos con comercio, verás aquí dónde se concentra tu dinero." />
              ) : (
                <div className="flex flex-wrap items-center gap-5">
                  <Donut
                    size={132}
                    thickness={18}
                    label={`${dash.top_merchants.length}`}
                    parts={dash.top_merchants.map((m, i) => ({
                      name: m.merchant,
                      value: m.total_cents,
                      colour: MERCHANT_COLOURS[i % MERCHANT_COLOURS.length]!,
                    }))}
                  />
                  <ul className="min-w-[240px] flex-1 space-y-2">
                    {dash.top_merchants.map((m, i) => (
                      <li key={m.merchant} className="flex items-center gap-2 text-[12.5px]" title={`${formatMoney(m.total_cents, baseCurr)} · ${m.share_pct}%`}>
                        <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: MERCHANT_COLOURS[i % MERCHANT_COLOURS.length] }} />
                        <span className="min-w-0 flex-1 truncate text-text">{`${m.merchant} (${m.count})`}</span>
                        <span className="font-mono text-faint">{m.share_pct}%</span>
                        <span className="w-24 text-right font-mono font-semibold text-text">{formatMoney(m.total_cents, baseCurr)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Panel>
          </div>

          {/* Universal Auto-Categorization Rules Quick Card */}
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-line px-4 py-2.5 text-[12.5px] text-dim">
            <Sparkles size={15} className="flex-none text-accent" />
            <span className="min-w-0 flex-1">
              <b className="text-text">Reglas de autocategorización:</b> tienes <b className="font-mono text-text">{dash.active_rules_count}</b>{" "}
              {dash.active_rules_count === 1 ? "regla activa" : "reglas activas"} en <b>Registro rápido</b>, <b>Escáner de facturas</b> e <b>Importación CSV</b>.
            </span>
            <GhostButton onClick={() => setView("categorias")}>Gestionar reglas →</GhostButton>
          </div>
        </>
      )}
    </div>
  );
}
