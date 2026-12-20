// Proyección y Patrimonio: historical net worth, 30/90-day projected cash flow,
// and debt payoff planner (Avalanche vs Snowball).

import { AlertTriangle, Pencil, TrendingUp } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import { shortDate, todayIso } from "../../lib/tasks";
import type { FinWealthForecast } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { GhostButton, inputBase, PrimaryButton } from "../common/forms";
import { DeltaBadge, IconChip, ProgressBar } from "../common/kit";
import { Panel, StatTile } from "../common/StatTile";
import { cn } from "../ui";
import { MoneyInput, TYPE_COLOURS } from "./parts";

interface SignedSeries {
  name: string;
  values: number[];
  colour: string;
  dashed?: boolean;
}

/** Local SVG line chart supporting negative values and a dashed zero baseline. */
function SignedLineChart({
  series,
  labels,
  height = 170,
  format,
}: {
  series: SignedSeries[];
  labels: string[];
  height?: number;
  format?: (v: number) => string;
}) {
  const width = 620;
  const padLeft = 6;
  const padRight = 6;
  const padTop = 18;
  const padBottom = 20;

  const all = series.flatMap((s) => s.values);
  const rawMin = all.length ? Math.min(...all) : 0;
  const rawMax = all.length ? Math.max(...all) : 0;
  const minVal = Math.min(0, rawMin);
  const maxVal = rawMax === minVal ? minVal + 1 : Math.max(0, rawMax);
  const range = Math.max(1, maxVal - minVal);
  const count = Math.max(1, labels.length - 1);

  const x = (i: number) => padLeft + (i / count) * (width - padLeft - padRight);
  const y = (v: number) => padTop + (1 - (v - minVal) / range) * (height - padTop - padBottom);

  const pathFor = (vals: number[]) => {
    if (!vals.length) return "";
    return vals
      .map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)
      .join(" ");
  };

  const zeroY = y(0);
  const crossesZero = minVal < 0 && maxVal > 0;
  const ticks = labels.length > 2 ? [0, Math.floor(count / 2), count] : labels.length === 2 ? [0, 1] : [0];
  const fmtVal = (v: number) => (format ? format(v) : String(Math.round(v)));

  return (
    <div className="space-y-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" style={{ height }} role="img">
        <line x1={padLeft} x2={width - padRight} y1={y(maxVal)} y2={y(maxVal)} stroke="var(--nv-line)" strokeWidth={1} />
        <line x1={padLeft} x2={width - padRight} y1={y(minVal)} y2={y(minVal)} stroke="var(--nv-line)" strokeWidth={1} />
        {crossesZero && (
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={zeroY}
            y2={zeroY}
            stroke="var(--nv-faint)"
            strokeWidth={1}
            strokeDasharray="4 4"
          />
        )}
        {series.map((s) => (
          <path
            key={s.name}
            d={pathFor(s.values)}
            fill="none"
            stroke={s.colour}
            strokeWidth={2}
            strokeDasharray={s.dashed ? "5 4" : undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        <text x={padLeft} y={12} fontSize={10} fill="var(--nv-faint)">
          {fmtVal(maxVal)}
        </text>
        {minVal < 0 && (
          <text x={padLeft} y={height - padBottom + 1} fontSize={10} fill="var(--nv-danger)">
            {fmtVal(minVal)}
          </text>
        )}
        {ticks.map((i) => (
          <text
            key={i}
            x={x(i)}
            y={height - 3}
            fontSize={10}
            fill="var(--nv-faint)"
            textAnchor={i === 0 ? "start" : i === count ? "end" : "middle"}
          >
            {labels[i] ?? ""}
          </text>
        ))}
      </svg>
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-dim">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-4"
              style={{
                background: s.dashed ? "transparent" : s.colour,
                borderTop: s.dashed ? `2px dashed ${s.colour}` : undefined,
              }}
            />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}

function fmtAprBps(bps: number): string {
  return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;
}

export function Forecast() {
  const meta = useFinance((s) => s.meta);
  const version = useFinance((s) => s.version);
  const setView = useFinance((s) => s.setView);
  const setAccountEditing = useFinance((s) => s.setAccountEditing);
  const toast = useApp((s) => s.toast);

  const [months, setMonths] = useState<6 | 12 | 24>(12);
  const [horizonDays, setHorizonDays] = useState<30 | 90>(30);
  const [accountFilter, setAccountFilter] = useState("");
  const [extraDebtCents, setExtraDebtCents] = useState<number | null>(null);
  const [aprOverrides, setAprOverrides] = useState<Record<string, string>>({});
  const [showEvents, setShowEvents] = useState(false);

  const [data, setData] = useState<FinWealthForecast | null>(null);
  const [loading, setLoading] = useState(true);

  const curr = meta?.currency;
  const activeLiquidAccounts = (meta?.accounts ?? []).filter(
    (a) => !a.archived && a.type !== "tarjeta_credito",
  );

  // Build sanitized debt_overrides from inline APR inputs
  const overridesPayload = (): Record<string, { apr_bps: number }> => {
    const out: Record<string, { apr_bps: number }> = {};
    for (const [id, raw] of Object.entries(aprOverrides)) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const pct = Number(trimmed.replace(",", "."));
      if (Number.isFinite(pct) && pct >= 0 && pct <= 500) {
        out[id] = { apr_bps: Math.round(pct * 100) };
      }
    }
    return out;
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    const overrides = overridesPayload();
    api.finWealthForecast({
      today: todayIso(),
      months,
      horizon_days: horizonDays,
      account_id: accountFilter,
      extra_debt_cents: extraDebtCents ?? 0,
      ...(Object.keys(overrides).length > 0 ? { debt_overrides: overrides } : {}),
    })
      .then((res) => {
        if (active) setData(res);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, months, horizonDays, accountFilter, extraDebtCents, aprOverrides, toast]);

  const nw = data?.net_worth_history;
  const cf = data?.cash_flow;
  const dp = data?.debt_plan;

  const debtLabels = (() => {
    if (!dp) return [];
    const maxLen = Math.max(dp.avalanche.schedule.length, dp.snowball.schedule.length);
    const src = dp.avalanche.schedule.length >= dp.snowball.schedule.length ? dp.avalanche.schedule : dp.snowball.schedule;
    return Array.from({ length: maxLen }, (_, i) => src[i]?.date ?? `M${i}`);
  })();

  const padSchedule = (sched: Array<{ remaining_cents: number }>, targetLen: number, unpayable = false) => {
    const out = sched.map((s) => s.remaining_cents);
    const fill = unpayable ? (out[out.length - 1] ?? 0) : 0;
    while (out.length < targetLen) out.push(fill);
    return out;
  };

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <IconChip colour="var(--nv-accent)"><TrendingUp size={16} /></IconChip>
        <div>
          <h1 className="text-[21px] font-semibold leading-tight text-text">Proyección y Patrimonio</h1>
          {nw && cf && (
            <p data-forecast-headline className="text-[12px] text-faint">
              {nw.delta_cents >= 0 ? "Tu patrimonio creció" : "Tu patrimonio bajó"} {formatMoney(Math.abs(nw.delta_cents), curr)} en {nw.months} meses
              {cf.goes_negative ? " · ojo: el saldo proyectado se vuelve negativo." : ` · saldo proyectado a ${cf.horizon_days} días: ${formatMoney(cf.ending_balance_cents, curr, cf.ending_balance_cents < 0)}.`}
            </p>
          )}
        </div>
        <span className="flex-1" />
        <GhostButton onClick={() => setView("cuentas")}>Gestionar cuentas</GhostButton>
      </div>

      {loading && !data ? (
        <div className="py-12 text-center text-[13px] text-faint">Calculando proyecciones…</div>
      ) : data && nw && cf && dp && (
        <>
          {/* Section 1: Historical Net Worth */}
          <Panel
            title="Patrimonio neto histórico"
            action={
              <div className="flex gap-1">
                {([6, 12, 24] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={months === m}
                    onClick={() => setMonths(m)}
                    className={cn(
                      "rounded-md border px-2 py-0.5 font-mono text-[11px]",
                      months === m
                        ? "border-line-strong bg-elevated text-text"
                        : "border-line text-dim hover:bg-hover",
                    )}
                  >
                    {m}M
                  </button>
                ))}
              </div>
            }
          >
            {!nw.has_accounts ? (
              <div className="flex flex-wrap items-center justify-between gap-3 py-2">
                <p className="max-w-xl text-[13px] text-dim">
                  Crea tus cuentas de banco, efectivo o tarjetas para seguir cómo evoluciona tu patrimonio neto mes a mes.
                </p>
                <PrimaryButton onClick={() => setView("cuentas")}>Ir a Cuentas</PrimaryButton>
              </div>
            ) : (
              <div className="space-y-4">
                <div data-forecast-hero className="flex flex-wrap items-end justify-between gap-4 rounded-xl bg-surface/60 px-4 py-3">
                  <div>
                    <div className="text-[10.5px] font-medium uppercase tracking-wide text-faint">Patrimonio actual</div>
                    <div className="font-mono text-[32px] font-semibold leading-tight" style={{ color: nw.current_net_worth_cents >= 0 ? "var(--nv-mint)" : "var(--nv-danger)" }}>
                      {formatMoney(nw.current_net_worth_cents, curr, true)}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-6">
                    <div>
                      <div className="text-[10.5px] font-medium uppercase tracking-wide text-faint">{`Cambio en ${nw.months}M`}</div>
                      <div className="flex items-center gap-1.5 font-mono text-[16px] font-semibold" style={{ color: nw.delta_cents >= 0 ? "var(--nv-mint)" : "var(--nv-danger)" }}>
                        {formatMoney(nw.delta_cents, curr, true)}
                        {nw.delta_pct !== null && <DeltaBadge value={nw.delta_pct} />}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10.5px] font-medium uppercase tracking-wide text-faint">Último mes</div>
                      <div className="font-mono text-[16px] font-semibold" style={{ color: nw.prev_month_delta_cents >= 0 ? "var(--nv-mint)" : "var(--nv-danger)" }}>
                        {formatMoney(nw.prev_month_delta_cents, curr, true)}
                      </div>
                    </div>
                  </div>
                </div>
                <SignedLineChart
                  labels={nw.points.map((p) => p.label)}
                  format={(v) => formatMoney(v, curr)}
                  series={[
                    {
                      name: "Patrimonio neto",
                      values: nw.points.map((p) => p.net_worth_cents),
                      colour: "var(--nv-mint)",
                    },
                    {
                      name: "Activos",
                      values: nw.points.map((p) => p.assets_cents),
                      colour: TYPE_COLOURS.ingreso,
                      dashed: true,
                    },
                    {
                      name: "Pasivos",
                      values: nw.points.map((p) => p.liabilities_cents),
                      colour: TYPE_COLOURS.gasto,
                      dashed: true,
                    },
                  ]}
                />
              </div>
            )}
          </Panel>

          {/* Section 2: 30 / 90-day Projected Cash Flow */}
          <Panel
            title="Flujo de caja proyectado"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex gap-1">
                  {([30, 90] as const).map((h) => (
                    <button
                      key={h}
                      type="button"
                      aria-pressed={horizonDays === h}
                      onClick={() => setHorizonDays(h)}
                      className={cn(
                        "rounded-md border px-2 py-0.5 font-mono text-[11px]",
                        horizonDays === h
                          ? "border-line-strong bg-elevated text-text"
                          : "border-line text-dim hover:bg-hover",
                      )}
                    >
                      {h} días
                    </button>
                  ))}
                </div>
                {activeLiquidAccounts.length > 0 && (
                  <select
                    aria-label="Filtrar cuenta proyectada"
                    className={cn(inputBase, "w-auto py-0.5 text-[11.5px]")}
                    value={accountFilter}
                    onChange={(e) => setAccountFilter(e.target.value)}
                  >
                    <option value="">Todas las cuentas líquidas</option>
                    {activeLiquidAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.icon ? `${a.icon} ` : ""}{a.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            }
          >
            <div className="space-y-4">
              {cf.goes_negative && cf.first_negative_date && (
                <div
                  data-negative-alert
                  className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-400"
                >
                  <AlertTriangle size={15} className="flex-none" />
                  <span>
                    Tu saldo proyectado cae a negativo el <b>{shortDate(cf.first_negative_date)}</b>{" "}
                    (mínimo: <b className="font-mono">{formatMoney(cf.lowest_balance_cents, curr, true)}</b>).
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatTile value={formatMoney(cf.starting_balance_cents, curr, cf.starting_balance_cents < 0)} label="Saldo inicial" />
                <StatTile
                  value={formatMoney(cf.total_inflows_cents, curr)}
                  label="Ingresos proyectados"
                  colour={TYPE_COLOURS.ingreso}
                />
                <StatTile
                  value={formatMoney(cf.total_outflows_cents, curr)}
                  label="Egresos proyectados"
                  colour={TYPE_COLOURS.gasto}
                />
                <StatTile
                  value={formatMoney(cf.ending_balance_cents, curr, cf.ending_balance_cents < 0)}
                  label="Saldo final proyectado"
                  colour={cf.ending_balance_cents >= 0 ? "var(--nv-mint)" : "var(--nv-danger)"}
                />
              </div>

              {cf.total_inflows_cents > 0 && (
                <div data-forecast-burn className="flex items-center gap-3 text-[11.5px] text-faint">
                  <span className="whitespace-nowrap">Egresos = {Math.round((100 * cf.total_outflows_cents) / cf.total_inflows_cents)}% de los ingresos</span>
                  <ProgressBar value={cf.total_outflows_cents} max={cf.total_inflows_cents} height={6} label="Egresos sobre ingresos proyectados" className="flex-1" />
                </div>
              )}

              <SignedLineChart
                labels={cf.points.map((p) => p.date.slice(5))}
                format={(v) => formatMoney(v, curr)}
                series={[
                  {
                    name: `Saldo proyectado (${cf.horizon_days} días)`,
                    values: cf.points.map((p) => p.balance_cents),
                    colour: cf.goes_negative ? "var(--nv-danger)" : "#38bdf8",
                  },
                ]}
              />

              {!accountFilter && cf.per_account.length > 0 && (
                <div className="space-y-2">
                  <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                    Resumen por cuenta líquida ({cf.horizon_days}d)
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                    {cf.per_account.map((acc) => (
                      <button
                        key={acc.account_id}
                        type="button"
                        onClick={() => setAccountFilter(acc.account_id)}
                        className={cn(
                          "rounded-lg border px-3 py-2 text-left transition-colors hover:border-line-strong",
                          acc.goes_negative ? "border-red-500/40 bg-red-500/5" : "border-line bg-surface/60",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 text-[12px]">
                          <span className="truncate font-semibold text-text">
                            {acc.icon ? `${acc.icon} ` : ""}{acc.name}
                          </span>
                          <span
                            className="font-mono"
                            style={{ color: acc.ending_balance_cents < 0 ? "var(--nv-danger)" : "var(--nv-text)" }}
                          >
                            {formatMoney(acc.ending_balance_cents, curr, acc.ending_balance_cents < 0)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-faint">
                          Cambio: {formatMoney(acc.net_change_cents, curr, true)}
                          {acc.goes_negative ? ` · Mín ${formatMoney(acc.lowest_balance_cents, curr, true)}` : ""}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {cf.events.length > 0 && (
                <div className="border-t border-line pt-2.5">
                  <GhostButton onClick={() => setShowEvents((v) => !v)} className="text-[12px]">
                    {showEvents ? "Ocultar eventos proyectados" : `Ver eventos proyectados (${cf.events.length})`}
                  </GhostButton>
                  {showEvents && (
                    <div className="mt-2 max-h-60 divide-y divide-line overflow-y-auto rounded-lg border border-line bg-surface/60">
                      {cf.events.map((ev) => {
                        const isIn = ev.movement_type === "ingreso" || ev.movement_type === "retiro";
                        return (
                          <div key={ev.id} className="flex items-center gap-3 px-3 py-1.5 text-[12px]">
                            <span className="w-16 flex-none font-mono text-[11px] text-faint">{shortDate(ev.date)}</span>
                            <span className="min-w-0 flex-1 truncate text-text">{ev.title}</span>
                            <span
                              className="font-mono"
                              style={{ color: isIn ? TYPE_COLOURS.ingreso : TYPE_COLOURS.gasto }}
                            >
                              {isIn ? "+" : "-"}{formatMoney(ev.amount_cents, curr)}
                            </span>
                            <span
                              className="w-24 text-right font-mono text-[11px]"
                              style={{ color: ev.running_balance_cents < 0 ? "var(--nv-danger)" : "var(--nv-dim)" }}
                            >
                              {formatMoney(ev.running_balance_cents, curr, ev.running_balance_cents < 0)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </Panel>

          {/* Section 3: Debt Payoff Planner (Avalanche vs Snowball) */}
          <Panel title="Planificador de deudas (Avalancha vs Bola de nieve)">
            {dp.debts.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 py-2">
                <p className="text-[13px] text-dim">
                  Sin deudas activas registradas. Cuando una tarjeta o cuenta tenga saldo negativo, aquí podrás comparar Avalancha vs Bola de nieve.
                </p>
                <GhostButton onClick={() => setView("cuentas")}>Ver cuentas</GhostButton>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <div className="mb-1 text-[11.5px] text-dim">Pago extra mensual</div>
                    <MoneyInput
                      label="Pago extra mensual"
                      value={extraDebtCents}
                      onChange={setExtraDebtCents}
                      className="w-40 py-1.5"
                      placeholder="$ 0"
                    />
                  </div>
                  <div className="text-[12px] text-dim">
                    Deuda total: <b className="font-mono text-text">{formatMoney(dp.total_debt_cents, curr)}</b> ·
                    Mínimos totales: <b className="font-mono text-text">{formatMoney(dp.total_min_payment_cents, curr)}/mes</b>
                  </div>
                  {dp.interest_saved_cents > 0 && !dp.avalanche.unpayable && !dp.snowball.unpayable && (
                    <span
                      data-savings-badge
                      className="ml-auto rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono text-[11.5px] font-medium text-emerald-400"
                    >
                      Ahorras {formatMoney(dp.interest_saved_cents, curr)} en intereses con Avalancha
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {[
                    {
                      res: dp.avalanche,
                      title: "Avalancha (menor interés)",
                      desc: "Ataca primero la tasa anual (APR) más alta.",
                      isRec: dp.recommended === "avalanche",
                    },
                    {
                      res: dp.snowball,
                      title: "Bola de nieve (victorias rápidas)",
                      desc: "Ataca primero la deuda con saldo más bajo.",
                      isRec: dp.recommended === "snowball",
                    },
                  ].map(({ res, title, desc, isRec }) => (
                    <div
                      key={res.strategy}
                      className={cn(
                        "rounded-xl border p-4 space-y-2",
                        isRec ? "border-emerald-500/40 bg-emerald-500/5" : "border-line bg-surface/60",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <h4 className="text-[13.5px] font-semibold text-text">{title}</h4>
                        {isRec && (
                          <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                            Recomendado
                          </span>
                        )}
                      </div>
                      <p className="text-[11.5px] text-faint">{desc}</p>
                      {res.unpayable ? (
                        <p className="text-[12px] text-red-400">
                          Con este pago mensual los intereses superan el abono. Sube el pago extra para liquidar la deuda.
                        </p>
                      ) : (
                        <div className="grid grid-cols-3 gap-2 pt-1 text-[12px]">
                          <div>
                            <div className="text-[10.5px] text-faint">Libre en</div>
                            <div className="font-mono font-semibold text-text">{res.months_to_free} meses</div>
                          </div>
                          <div>
                            <div className="text-[10.5px] text-faint">Fecha estimada</div>
                            <div className="font-mono text-text">{res.payoff_date ?? "—"}</div>
                          </div>
                          <div>
                            <div className="text-[10.5px] text-faint">Intereses</div>
                            <div className="font-mono text-red-400">{formatMoney(res.total_interest_cents, curr)}</div>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <SignedLineChart
                  labels={debtLabels}
                  format={(v) => formatMoney(v, curr)}
                  series={[
                    {
                      name: "Avalancha",
                      values: padSchedule(dp.avalanche.schedule, debtLabels.length, dp.avalanche.unpayable),
                      colour: "var(--nv-mint)",
                    },
                    {
                      name: "Bola de nieve",
                      values: padSchedule(dp.snowball.schedule, debtLabels.length, dp.snowball.unpayable),
                      colour: "#38bdf8",
                      dashed: true,
                    },
                  ]}
                />

                <div className="overflow-x-auto rounded-lg border border-line">
                  <table className="w-full text-left text-[12px]">
                    <thead className="border-b border-line bg-elevated/50 font-mono text-[10px] uppercase tracking-wider text-faint">
                      <tr>
                        <th className="px-3 py-2">Cuenta</th>
                        <th className="px-3 py-2 text-right">Deuda</th>
                        <th className="px-3 py-2 text-right">APR %</th>
                        <th className="px-3 py-2 text-right">Pago mínimo</th>
                        <th className="px-3 py-2 text-right">Liquidación (Avalancha)</th>
                        <th className="px-3 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {dp.debts.map((d) => {
                        const payoff = dp.avalanche.payoff_order.find((p) => p.account_id === d.account_id);
                        return (
                          <tr key={d.account_id}>
                            <td className="px-3 py-2 font-medium text-text">{d.name}</td>
                            <td className="px-3 py-2 text-right font-mono text-text">{formatMoney(d.debt_cents, curr)}</td>
                            <td className="px-3 py-2 text-right">
                              <input
                                type="number"
                                step="0.1"
                                min={0}
                                max={500}
                                aria-label={`APR ${d.name}`}
                                className={cn(inputBase, "w-20 py-0.5 text-right font-mono text-[12px]")}
                                placeholder={fmtAprBps(d.apr_bps).replace("%", "")}
                                value={aprOverrides[d.account_id] ?? ""}
                                onChange={(e) =>
                                  setAprOverrides((prev) => ({
                                    ...prev,
                                    [d.account_id]: e.target.value,
                                  }))
                                }
                              />
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-dim">
                              {formatMoney(d.min_payment_cents, curr)}
                              {d.min_payment_estimated && (
                                <span className="ml-1 text-[10px] text-faint">(estimado)</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-dim">
                              {payoff ? `${payoff.paid_off_date} (${payoff.paid_off_month}m)` : "—"}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <GhostButton
                                onClick={() => setAccountEditing(d.account_id)}
                                className="px-1.5 py-0.5"
                                title="Editar cuenta"
                              >
                                <Pencil size={12} />
                              </GhostButton>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
