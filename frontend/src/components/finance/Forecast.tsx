// Proyección y Patrimonio: historical net worth, 30/90-day projected cash flow,
// and debt payoff planner (Avalanche vs Snowball).

import { AlertTriangle, TrendingUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
import { TYPE_COLOURS } from "./parts";

interface HistPoint { label: string; value: number }
interface ProjPoint { label: string; day: number; value: number }

/** One large SVG chart: historical net worth (solid, area) continuing into the projected net worth (dashed). */
function WealthChart({ history, projection, format, danger }: {
  history: HistPoint[];
  projection: ProjPoint[];
  format: (v: number) => string;
  danger?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(1000);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.round(entry?.contentRect.width ?? 0);
      if (w > 120) setW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = 360;
  const compact = W < 520;
  const pl = compact ? 62 : 74;
  const pr = 16;
  const pt = 16;
  const pb = 28;
  const DAYS_PER_MONTH = 30.4;
  const n = history.length;
  // x in days relative to today (history ends at day 0).
  const hist = history.map((p, i) => ({ ...p, day: -(n - 1 - i) * DAYS_PER_MONTH, kind: "hist" as const }));
  const proj = projection.map((p) => ({ ...p, kind: "proj" as const }));
  const all = [...hist, ...proj];
  if (!all.length) return null;
  const minDay = Math.min(...all.map((p) => p.day));
  const maxDay = Math.max(...all.map((p) => p.day), minDay + 1);
  const vals = all.map((p) => p.value);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = Math.max(1, hi - lo);
  const yMin = lo - span * 0.06;
  const yMax = hi + span * 0.08;
  // Piecewise scale: the projection always gets at least 30% of the width so it stays readable
  // even against 24 months of history.
  const hasProj = proj.length > 0 && hist.length > 1;
  const innerW = W - pl - pr;
  const split = hasProj ? pl + innerW * 0.68 : W - pr;
  const x = (d: number) => {
    if (!hasProj) return pl + ((d - minDay) / (maxDay - minDay)) * innerW;
    if (d <= 0) return pl + ((d - minDay) / (0 - minDay || 1)) * (split - pl);
    return split + (d / (maxDay || 1)) * (W - pr - split);
  };
  const y = (v: number) => pt + (1 - (v - yMin) / (yMax - yMin)) * (H - pt - pb);
  const line = (pts: Array<{ day: number; value: number }>) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.day).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const base = H - pb;
  const area = (pts: Array<{ day: number; value: number }>) =>
    pts.length ? `${line(pts)} L${x(pts[pts.length - 1]!.day).toFixed(1)},${base.toFixed(1)} L${x(pts[0]!.day).toFixed(1)},${base.toFixed(1)} Z` : "";
  // The projection starts where history ends so the two lines join.
  const projLine = hist.length && proj.length ? [hist[hist.length - 1]!, ...proj.filter((p) => p.day > 0)] : proj;
  const ticks = Array.from({ length: 5 }, (_, i) => yMin + ((yMax - yMin) * i) / 4);
  const projColour = danger ? "var(--nv-danger)" : "#38bdf8";
  const xTicks = [
    ...(hist.length > 1 ? [hist[0]!, hist[Math.floor((hist.length - 1) / 2)]!] : []),
    ...(proj.length ? [proj[proj.length - 1]!] : []),
  ];
  const hovered = hover !== null ? all[hover] : null;
  const onMove = (ev: React.MouseEvent<SVGSVGElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    let best = 0;
    let bestD = Infinity;
    all.forEach((p, i) => {
      const d = Math.abs(x(p.day) - px);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    setHover(best);
  };
  return (
    <div data-wealth-chart className="space-y-2">
      <div ref={wrapRef} className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block w-full" role="img" aria-label="Patrimonio histórico y proyectado" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
          <defs>
            <linearGradient id="wc-hist" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--nv-mint)" stopOpacity="0.32" />
              <stop offset="100%" stopColor="var(--nv-mint)" stopOpacity="0.02" />
            </linearGradient>
            <linearGradient id="wc-proj" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={projColour} stopOpacity="0.2" />
              <stop offset="100%" stopColor={projColour} stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pl} x2={W - pr} y1={y(t)} y2={y(t)} stroke="var(--nv-line)" strokeWidth={1} />
              <text x={pl - 8} y={y(t) + 3} fontSize={11} fill="var(--nv-faint)" textAnchor="end">{format(Math.round(t / 100) * 100).replace(/\.00$/, "")}</text>
            </g>
          ))}
          {lo < 0 && hi > 0 && <line x1={pl} x2={W - pr} y1={y(0)} y2={y(0)} stroke="var(--nv-faint)" strokeDasharray="4 4" />}
          <line x1={x(0)} x2={x(0)} y1={pt} y2={H - pb} stroke="var(--nv-line-strong)" strokeDasharray="3 4" />
          <text x={x(0)} y={pt - 3} fontSize={10} fill="var(--nv-dim)" textAnchor="middle">Hoy</text>
          <path d={area(hist)} fill="url(#wc-hist)" />
          <path d={area(projLine)} fill="url(#wc-proj)" />
          <path d={line(hist)} fill="none" stroke="var(--nv-mint)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          <path d={line(projLine)} fill="none" stroke={projColour} strokeWidth={2.5} strokeDasharray="7 5" strokeLinejoin="round" strokeLinecap="round" />
          {hist.map((p) => <circle key={p.label} cx={x(p.day)} cy={y(p.value)} r={2.5} fill="var(--nv-mint)" />)}
          {xTicks.map((p, i) => (
            <text key={`${p.label}-${i}`} x={x(p.day)} y={H - 8} fontSize={11} fill="var(--nv-faint)" textAnchor={i === 0 ? "start" : p.kind === "proj" ? "end" : "middle"}>{p.label}</text>
          ))}
          {hovered && (
            <g pointerEvents="none">
              <line x1={x(hovered.day)} x2={x(hovered.day)} y1={pt} y2={H - pb} stroke="var(--nv-dim)" strokeWidth={1} />
              <circle cx={x(hovered.day)} cy={y(hovered.value)} r={5} fill={hovered.kind === "hist" ? "var(--nv-mint)" : projColour} stroke="var(--nv-card)" strokeWidth={2} />
            </g>
          )}
        </svg>
        {hovered && (
          <div
            data-wealth-tooltip
            className="pointer-events-none absolute top-2 rounded-lg border border-line-strong bg-elevated px-2.5 py-1.5 text-[11.5px] shadow-lg"
            style={{ left: `clamp(8px, calc(${(x(hovered.day) / W) * 100}% - 70px), calc(100% - 150px))` }}
          >
            <div className="text-faint">{hovered.label} · {hovered.kind === "hist" ? "histórico" : "proyectado"}</div>
            <div className="font-mono text-[13px] font-semibold text-text">{format(hovered.value)}</div>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-dim">
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-4" style={{ background: "var(--nv-mint)" }} />Patrimonio histórico</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-4" style={{ borderTop: `2px dashed ${projColour}` }} />Patrimonio proyectado</span>
      </div>
    </div>
  );
}

export function Forecast() {
  const meta = useFinance((s) => s.meta);
  const version = useFinance((s) => s.version);
  const setView = useFinance((s) => s.setView);
  const toast = useApp((s) => s.toast);

  const [months, setMonths] = useState<6 | 12 | 24>(12);
  const [horizonDays, setHorizonDays] = useState<30 | 90>(30);
  const [accountFilter, setAccountFilter] = useState("");
  const [showEvents, setShowEvents] = useState(false);

  const [data, setData] = useState<FinWealthForecast | null>(null);
  const [loading, setLoading] = useState(true);

  const curr = meta?.currency;
  const activeLiquidAccounts = (meta?.accounts ?? []).filter(
    (a) => !a.archived && a.type !== "tarjeta_credito",
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.finWealthForecast({
      today: todayIso(),
      months,
      horizon_days: horizonDays,
      account_id: accountFilter,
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
  }, [version, months, horizonDays, accountFilter, toast]);

  const nw = data?.net_worth_history;
  const cf = data?.cash_flow;

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <IconChip colour="var(--nv-accent)"><TrendingUp size={16} /></IconChip>
        <div>
          <h1 className="text-[21px] font-semibold leading-tight text-text">Proyección y Patrimonio</h1>
          {nw && cf && nw.has_accounts && (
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
      ) : data && nw && cf && (
        <>
          {/* Unified chart: historical net worth + projected net worth */}
          <Panel
            title="Patrimonio neto histórico y proyectado"
            subtitle="Lo que fue, y hacia dónde va según tus recurrentes y pagos programados"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex gap-1" role="group" aria-label="Historial">
                  {([6, 12, 24] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={months === m}
                      onClick={() => setMonths(m)}
                      className={cn(
                        "rounded-md border px-2 py-0.5 font-mono text-[11px]",
                        months === m ? "border-line-strong bg-elevated text-text" : "border-line text-dim hover:bg-hover",
                      )}
                    >
                      {m}M
                    </button>
                  ))}
                </div>
                <div className="flex gap-1" role="group" aria-label="Horizonte">
                  {([30, 90] as const).map((h) => (
                    <button
                      key={h}
                      type="button"
                      aria-pressed={horizonDays === h}
                      onClick={() => setHorizonDays(h)}
                      className={cn(
                        "rounded-md border px-2 py-0.5 font-mono text-[11px]",
                        horizonDays === h ? "border-line-strong bg-elevated text-text" : "border-line text-dim hover:bg-hover",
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
            {!nw.has_accounts ? (
              <div data-forecast-empty className="relative overflow-hidden rounded-xl border border-dashed border-line">
                <svg viewBox="0 0 1000 260" className="h-[260px] w-full opacity-30" aria-hidden="true">
                  {[50, 110, 170, 230].map((yy) => <line key={yy} x1="0" x2="1000" y1={yy} y2={yy} stroke="var(--nv-line)" />)}
                  <path d="M0,210 C120,200 200,170 320,150 S520,120 620,100" fill="none" stroke="var(--nv-mint)" strokeWidth="3" />
                  <path d="M620,100 C720,85 820,70 1000,40" fill="none" stroke="#38bdf8" strokeWidth="3" strokeDasharray="8 6" />
                  <line x1="620" x2="620" y1="10" y2="250" stroke="var(--nv-line-strong)" strokeDasharray="3 4" />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
                  <p className="max-w-md text-[13px] text-dim">
                    Crea tus cuentas de banco, efectivo o tarjetas para seguir cómo evoluciona tu patrimonio neto mes a mes.
                  </p>
                  <PrimaryButton onClick={() => setView("cuentas")}>Ir a Cuentas</PrimaryButton>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div data-forecast-hero className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <div className="text-[10.5px] font-medium uppercase tracking-wide text-faint">Patrimonio actual</div>
                    <div className="font-mono text-[32px] font-semibold leading-tight" style={{ color: nw.current_net_worth_cents >= 0 ? "var(--nv-mint)" : "var(--nv-danger)" }}>
                      {formatMoney(nw.current_net_worth_cents, curr, nw.current_net_worth_cents < 0)}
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
                    <div>
                      <div className="text-[10.5px] font-medium uppercase tracking-wide text-faint">{`En ${cf.horizon_days} días`}</div>
                      <div className="font-mono text-[16px] font-semibold" style={{ color: cf.net_change_cents >= 0 ? "var(--nv-mint)" : "var(--nv-danger)" }}>
                        {formatMoney(nw.current_net_worth_cents + cf.net_change_cents, curr, nw.current_net_worth_cents + cf.net_change_cents < 0)}
                      </div>
                    </div>
                  </div>
                </div>
                <WealthChart
                  history={nw.points.map((p) => ({ label: p.label, value: p.net_worth_cents }))}
                  projection={cf.points.map((p) => ({
                    label: shortDate(p.date),
                    day: Math.max(0, Math.round((new Date(`${p.date}T12:00:00`).getTime() - new Date(`${data.today}T12:00:00`).getTime()) / 86400000)),
                    value: nw.current_net_worth_cents + (p.balance_cents - cf.starting_balance_cents),
                  }))}
                  format={(v) => formatMoney(v, curr)}
                  danger={cf.goes_negative}
                />
              </div>
            )}
          </Panel>

          {/* Section 2: 30 / 90-day Projected Cash Flow */}
          {nw.has_accounts && (
          <Panel title="Flujo de caja proyectado" subtitle={`Saldo de cuentas líquidas a ${cf.horizon_days} días`}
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
          )}
        </>
      )}
    </div>
  );
}
