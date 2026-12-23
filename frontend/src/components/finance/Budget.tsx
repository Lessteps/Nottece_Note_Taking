// Presupuesto: Safe-to-Spend panel, category rollover envelopes and 30-day due dates center.

import { AlertTriangle, CalendarClock, CreditCard, Layers, Plus, Repeat, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import { shortDate, todayIso } from "../../lib/tasks";
import type { FinBudgetOverview, FinSafeToSpend, FinUpcomingItem } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { GhostButton, PrimaryButton } from "../common/forms";
import { EmptyState, IconChip, ProgressBar } from "../common/kit";
import { Panel } from "../common/StatTile";
import { cn } from "../ui";
import { MoneyInput, TYPE_COLOURS } from "./parts";
import { ink } from "../../lib/ink";

const BASIS_LABELS: Record<FinSafeToSpend["basis"], string> = {
  month_budget: "Presupuesto mensual",
  category_budgets: "Suma de categorías",
  income: "Ingresos del mes",
  none: "Sin configurar",
};

function safeColour(status: FinSafeToSpend["status"]): string {
  if (status === "over") return "var(--nv-danger)";
  if (status === "tight") return "#ff9632";
  if (status === "ok") return "var(--nv-mint)";
  return "var(--nv-dim)";
}

function daysLabel(days: number): string {
  if (days <= 0) return "Hoy";
  if (days === 1) return "Mañana";
  return `En ${days} días`;
}

function upcomingIcon(kind: FinUpcomingItem["kind"]) {
  if (kind === "card_due") return <CreditCard size={14} />;
  if (kind === "card_cutoff") return <CalendarClock size={14} />;
  return <Repeat size={14} />;
}

function upcomingLabel(kind: FinUpcomingItem["kind"]): string {
  if (kind === "card_due") return "Pago tarjeta";
  if (kind === "card_cutoff") return "Corte";
  return "Recurrente";
}

function monthLabel(day: string): string {
  const d = new Date(`${day.slice(0, 7)}-01T00:00:00`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString("es", { month: "long", year: "numeric" });
}

/** One sentence answering "how much can I spend?" for the header. */
function budgetHeadline(safe: FinSafeToSpend, curr: string | undefined): string {
  if (safe.status === "unconfigured") return "define un tope para saber cuánto puedes gastar.";
  if (safe.status === "over") return `te pasaste del tope por ${formatMoney(Math.abs(safe.safe_month_cents), curr)}.`;
  if (safe.status === "tight") return "vas justo: cuida los gastos de los próximos días.";
  return `puedes gastar ${formatMoney(safe.safe_today_cents, curr)} hoy y seguir dentro del tope.`;
}

/** Calendar-style date block (day over month) used in the due-dates timeline. */
function MiniStat({ label, value, sub, colour }: { label: string; value: string; sub?: string; colour?: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface/50 px-3 py-2">
      <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">{label}</div>
      <div className="text-[16px] font-semibold leading-tight" style={{ color: ink(colour ?? "var(--nv-text)") }}>{value}</div>
      {sub && <div className="text-[10.5px] text-faint">{sub}</div>}
    </div>
  );
}

function DateBlock({ date, colour }: { date: string; colour: string }) {
  const d = new Date(`${date}T00:00:00`);
  const valid = !Number.isNaN(d.getTime());
  return (
    <div
      aria-hidden
      className="flex h-10 w-10 flex-none flex-col items-center justify-center rounded-xl leading-none"
      style={{ color: ink(colour), background: `color-mix(in srgb, ${colour} 14%, transparent)` }}
    >
      <span className="text-[16px] font-semibold">{valid ? d.getDate() : "–"}</span>
      <span className="mt-0.5 text-[9.5px] font-medium uppercase tracking-wider">
        {valid ? d.toLocaleDateString("es", { month: "short" }).replace(".", "") : ""}
      </span>
    </div>
  );
}

export function Budget() {
  const meta = useFinance((s) => s.meta);
  const version = useFinance((s) => s.version);
  const changed = useFinance((s) => s.changed);
  const edit = useFinance((s) => s.edit);
  const setCategoryEditing = useFinance((s) => s.setCategoryEditing);
  const toast = useApp((s) => s.toast);
  const [alertsOn, setAlertsOn] = useState(meta?.alerts_enabled !== false);
  useEffect(() => setAlertsOn(meta?.alerts_enabled !== false), [meta?.alerts_enabled]);

  const [overview, setOverview] = useState<FinBudgetOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.finBudgetOverview(todayIso())
      .then((res) => {
        if (!active) return;
        setOverview(res);
      })
      .catch((e) => {
        if (!active) return;
        toast("error", (e as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [version, toast]);

  const curr = meta?.currency;
  const payFrom = (meta?.accounts ?? []).find((a) => !a.archived && a.type !== "tarjeta_credito");

  const saveMonthBudget = async () => {
    try {
      await api.finBudgetSet(budgetDraft ?? 0);
      setBudgetOpen(false);
      setBudgetDraft(null);
      await changed();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  const openBudgetEditor = () => {
    setBudgetDraft(overview?.month_budget_cents || null);
    setBudgetOpen(true);
  };

  const openPayCard = (item: FinUpcomingItem) => {
    if (!item.account_id || !payFrom) return;
    edit({
      day: todayIso(),
      kind: "transferencia",
      preset: {
        type: "transferencia",
        account_id: payFrom.id,
        to_account_id: item.account_id,
        amount_cents: item.amount_cents > 0 ? item.amount_cents : undefined,
        what: item.title,
      },
    });
  };

  const safe = overview?.safe_to_spend;
  const fixed = overview?.fixed_summary;
  const totalUsed = (overview?.envelopes ?? []).reduce((a, e) => a + e.used_cents, 0);
  const totalBudget = (overview?.envelopes ?? []).reduce((a, e) => a + e.effective_budget_cents, 0);
  const atRisk = (overview?.envelopes ?? []).filter((e) => e.remaining_cents < 0 || (e.effective_budget_cents > 0 && e.used_cents / e.effective_budget_cents >= 0.8)).length;
  const upcomingTotal = (overview?.upcoming ?? []).reduce((a, i) => a + (i.movement_type === "ingreso" ? 0 : i.amount_cents), 0);
  const todayStr = overview?.today ?? todayIso();
  const elapsed = Math.max(1, Number(todayStr.slice(8, 10)) || 1);
  const monthDays = new Date(Number(todayStr.slice(0, 4)), Number(todayStr.slice(5, 7)), 0).getDate() || 30;
  const dailyPace = Math.round((safe?.spent_so_far_cents ?? 0) / elapsed);

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <h1 className="text-[21px] font-semibold leading-tight text-text">Presupuesto</h1>
          {overview && safe && (
            <p className="text-[12.5px] text-dim" data-budget-headline>
              <span className="capitalize">{monthLabel(overview.today)}</span> · {budgetHeadline(safe, curr)}
            </p>
          )}
        </div>
        <span className="flex-1" />
        <GhostButton onClick={openBudgetEditor}>
          {overview && overview.month_budget_cents > 0
            ? `Tope mensual: ${formatMoney(overview.month_budget_cents, curr)}`
            : "Definir tope mensual"}
        </GhostButton>
        <PrimaryButton onClick={() => setCategoryEditing({ id: "", kind: "gasto" })}>
          <Plus size={14} /> Nueva categoría
        </PrimaryButton>
      </div>

      {budgetOpen && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card px-4 py-2.5">
          <span className="text-[12px] text-dim">Tope mensual de gasto</span>
          <MoneyInput
            label="Presupuesto mensual"
            value={budgetDraft}
            onChange={setBudgetDraft}
            className="w-40 py-1.5"
            autoFocus
            onEnter={() => void saveMonthBudget()}
          />
          <GhostButton onClick={() => void saveMonthBudget()}>Guardar</GhostButton>
          <GhostButton onClick={() => setBudgetOpen(false)}>Cancelar</GhostButton>
        </div>
      )}

      {loading && !overview ? (
        <div className="py-12 text-center text-[13px] text-faint">Calculando presupuesto…</div>
      ) : overview && safe && fixed && (
        <>
          {/* Safe-to-Spend hero */}
          <section className="rounded-2xl border border-line bg-card px-4 py-3.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2.5">
              <IconChip colour={safeColour(safe.status)} size={28}><Wallet size={15} /></IconChip>
              <h2 className="text-[13.5px] font-semibold text-text">Seguro para gastar (Safe-to-Spend)</h2>
              {safe.basis !== "none" && (
                <span className="ml-auto rounded-full border border-line bg-elevated px-2.5 py-0.5 font-mono text-[10.5px] text-dim">
                  Base: {BASIS_LABELS[safe.basis]}
                </span>
              )}
            </div>
            {safe.basis === "none" ? (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-xl text-[13px] text-dim">
                  Define un tope mensual o presupuestos por categoría para calcular cuánto puedes gastar hoy, esta semana y el resto del mes descontando tus pagos fijos pendientes.
                </p>
                <PrimaryButton onClick={openBudgetEditor}>Definir presupuesto mensual</PrimaryButton>
              </div>
            ) : (
              <>
                <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 @xl:grid-cols-4">
                  <div title={`Dividido entre ${safe.days_remaining} ${safe.days_remaining === 1 ? "día restante" : "días restantes"}`}>
                    <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Libre hoy</div>
                    <div className="text-[30px] font-semibold leading-tight tracking-tight" style={{ color: ink(safeColour(safe.status)) }}>
                      {formatMoney(safe.safe_today_cents, curr, safe.safe_today_cents < 0)}
                    </div>
                    <div className="text-[11px] text-faint">
                      {safe.days_remaining} {safe.days_remaining === 1 ? "día restante" : "días restantes"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Esta semana</div>
                    <div className="text-[20px] font-semibold leading-tight" style={{ color: ink(safeColour(safe.status)) }}>
                      {formatMoney(safe.safe_week_cents, curr, safe.safe_week_cents < 0)}
                    </div>
                    <div className="text-[11px] text-faint">máx. {formatMoney(Math.max(0, safe.safe_today_cents) * 7, curr)}</div>
                  </div>
                  <div>
                    <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Resto del mes</div>
                    <div className="text-[20px] font-semibold leading-tight" style={{ color: ink(safeColour(safe.status)) }}>
                      {formatMoney(safe.safe_month_cents, curr, safe.safe_month_cents < 0)}
                    </div>
                    <div className="text-[11px] text-faint">
                      {safe.ceiling_cents > 0 ? `${Math.round((safe.spent_so_far_cents / safe.ceiling_cents) * 100)}% del tope usado` : "sin tope"}
                    </div>
                  </div>
                  <div data-budget-pace>
                    <div className="text-[10.5px] font-medium uppercase tracking-wider text-faint">Ritmo diario</div>
                    <div className="text-[20px] font-semibold leading-tight text-text">{formatMoney(dailyPace, curr)}</div>
                    <div className="text-[11px] text-faint">recomendado {formatMoney(Math.max(0, safe.safe_today_cents), curr)}</div>
                  </div>
                </div>
                {safe.ceiling_cents > 0 && (
                  <div className="mt-3" data-budget-split>
                    <div className="flex h-2 overflow-hidden rounded-full bg-elevated" role="img" aria-label="Reparto del tope mensual">
                      <div style={{ width: `${Math.min(100, (safe.spent_so_far_cents / safe.ceiling_cents) * 100)}%`, background: TYPE_COLOURS.gasto }} />
                      <div style={{ width: `${Math.min(100, (safe.committed_upcoming_cents / safe.ceiling_cents) * 100)}%`, background: "#ff9632" }} />
                      <div className="flex-1" style={{ background: safe.status === "over" ? "transparent" : "var(--nv-mint)", opacity: 0.85 }} />
                    </div>
                  </div>
                )}
                <dl className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[11.5px] text-dim">
                  <div className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full" style={{ background: TYPE_COLOURS.gasto }} /><dt>Gastado</dt><dd className="font-mono font-semibold text-text">{formatMoney(safe.spent_so_far_cents, curr)}</dd></div>
                  <div className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#ff9632]" /><dt>Fijos pendientes del mes</dt><dd className="font-mono font-semibold text-text">{formatMoney(safe.committed_upcoming_cents, curr)}</dd></div>
                  <div className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-mint" /><dt>Tope base</dt><dd className="font-mono font-semibold text-text">{formatMoney(safe.ceiling_cents, curr)}</dd></div>
                  {safe.pending_income_cents > 0 && (
                    <div className="inline-flex items-center gap-1.5"><dt>Ingresos pendientes</dt><dd className="font-mono font-semibold text-mint">{formatMoney(safe.pending_income_cents, curr)}</dd></div>
                  )}
                </dl>
              </>
            )}
          </section>

          {/* Envelopes with rollover */}
          <Panel
            title="Sobres por categoría"
            subtitle={
              overview.envelopes.length > 0
                ? `${overview.envelopes.length} ${overview.envelopes.length === 1 ? "sobre" : "sobres"} · ${formatMoney(totalUsed, curr)} de ${formatMoney(totalBudget, curr)}${atRisk > 0 ? ` · ${atRisk} en riesgo` : ""}`
                : undefined
            }
            icon={<IconChip colour="var(--nv-accent)" size={28}><Layers size={15} /></IconChip>}
          >
            {overview.envelopes.length === 0 ? (
              <EmptyState
                icon={<Layers size={18} />}
                title="Aún no tienes sobres"
                hint="Ninguna categoría de gasto tiene presupuesto mensual todavía. Edita una categoría o crea una nueva para seguir sus sobres con rollover."
                action={<PrimaryButton onClick={() => setCategoryEditing({ id: "", kind: "gasto" })}><Plus size={14} /> Nueva categoría</PrimaryButton>}
              />
            ) : (
              <>
                <ProgressBar value={totalUsed} max={totalBudget} height={5} label="Uso total de los sobres" className="mb-2" />
                <div className="hidden grid-cols-[minmax(170px,1.2fr)_minmax(110px,1fr)_minmax(120px,0.8fr)_minmax(110px,0.8fr)_minmax(120px,auto)_auto] gap-x-3 px-1 pb-1 text-[10px] font-medium uppercase tracking-wider text-faint @xl:grid">
                  <span>Categoría</span><span>Uso</span><span className="text-right">Gastado / Presupuesto</span><span className="text-right">Proyección</span><span className="text-right">Estado</span><span />
                </div>
                <div className="divide-y divide-line">
                  {overview.envelopes.map((env) => {
                    const ratio = env.effective_budget_cents > 0 ? env.used_cents / env.effective_budget_cents : 0;
                    const over = env.remaining_cents < 0;
                    const hot = !over && ratio >= 0.8;
                    const tone = over ? "var(--nv-danger)" : hot ? "#ff9632" : "var(--nv-mint)";
                    const projected = Math.round((env.used_cents / elapsed) * monthDays);
                    const projOver = env.effective_budget_cents > 0 && projected > env.effective_budget_cents;
                    const share = totalUsed > 0 ? Math.round((env.used_cents / totalUsed) * 100) : 0;
                    return (
                      <div key={env.category.id} data-envelope-row={env.category.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2 first:pt-0 last:pb-0 @xl:grid-cols-[minmax(170px,1.2fr)_minmax(110px,1fr)_minmax(120px,0.8fr)_minmax(110px,0.8fr)_minmax(120px,auto)_auto]">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="truncate text-[13px] font-semibold" style={{ color: ink(env.category.colour) }}>
                              {env.category.name}
                            </span>
                            {env.rollover_cents > 0 && (
                              <span
                                data-rollover-pill={env.category.id}
                                className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-px font-mono text-[10px] font-medium text-emerald-400"
                              >
                                + Rollover {formatMoney(env.rollover_cents, curr)}
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10.5px] text-faint">
                            Base {formatMoney(env.budget_cents, curr)}
                            {env.rollover_cents > 0 && ` · Efectivo ${formatMoney(env.effective_budget_cents, curr)}`}
                            {env.used_cents > 0 && ` · ${share}% del gasto`}
                          </div>
                        </div>
                        <div className="order-last col-span-2 @xl:order-none @xl:col-span-1">
                          <ProgressBar value={env.used_cents} max={env.effective_budget_cents} colour={over || hot ? tone : env.category.colour} height={7} label={`Uso de ${env.category.name}`} />
                          <div className="mt-0.5 font-mono text-[10.5px] text-dim">{Math.round(ratio * 100)}%</div>
                        </div>
                        <div className="hidden text-right font-mono text-[12px] text-text @xl:block">
                          {formatMoney(env.used_cents, curr)} <span className="text-faint">/ {formatMoney(env.effective_budget_cents, curr)}</span>
                        </div>
                        <div className="hidden text-right font-mono text-[12px] @xl:block" style={{ color: projOver ? "var(--nv-danger)" : "var(--nv-dim)" }} title="Si mantienes el ritmo actual hasta fin de mes">
                          {env.used_cents > 0 ? formatMoney(projected, curr) : "—"}
                          {projOver && <span className="block text-[10px]">superaría el tope</span>}
                        </div>
                        <span
                          className="justify-self-end whitespace-nowrap rounded-full px-2.5 py-0.5 font-mono text-[11.5px] font-semibold"
                          style={{ color: ink(tone), background: `color-mix(in srgb, ${tone} 14%, transparent)` }}
                        >
                          {over
                            ? `Excedido por ${formatMoney(Math.abs(env.remaining_cents), curr)}`
                            : `Quedan ${formatMoney(env.remaining_cents, curr)}`}
                        </span>
                        <GhostButton
                          onClick={() => setCategoryEditing({ id: env.category.id, kind: "gasto" })}
                          className="hidden py-0.5 text-[11.5px] @xl:inline-flex"
                        >
                          Editar
                        </GhostButton>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </Panel>

          {/* Subscriptions & upcoming 30-day obligations */}
          <Panel
            title="Suscripciones y Próximos Vencimientos (30 días)"
            subtitle="Lo que ya está comprometido"
            icon={<IconChip colour="#38bdf8" size={28}><CalendarClock size={15} /></IconChip>}
          >
            <label className="mb-3 flex w-fit cursor-pointer items-center gap-2 text-[12.5px] text-dim">
              <input
                type="checkbox"
                data-finance-alerts-toggle
                checked={alertsOn}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAlertsOn(next); // optimistic: the box flips now, the save follows
                  api.finAlertsSet(next)
                    .then(() => changed())
                    .catch((err: Error) => {
                      setAlertsOn(!next);
                      toast("error", err.message);
                    });
                }}
              />
              Avisarme por notificación cuando algo venza hoy o mañana, o el saldo vaya a quedar en negativo
            </label>
            <div className="mb-3 grid grid-cols-2 gap-2 @md:grid-cols-4">
              <MiniStat label="Fijos / mes" value={formatMoney(fixed.monthly_expense_cents, curr)} colour={fixed.monthly_expense_cents > 0 ? TYPE_COLOURS.gasto : undefined} />
              <MiniStat label="Fijos / año" value={formatMoney(fixed.annual_expense_cents, curr)} colour={fixed.annual_expense_cents > 0 ? TYPE_COLOURS.gasto : undefined} />
              <MiniStat label="Próximos 30 días" value={String(overview.upcoming.length)} sub={upcomingTotal > 0 ? `${formatMoney(upcomingTotal, curr)} por pagar` : undefined} />
              <MiniStat label="Activos" value={String(fixed.active_count)} sub="recurrentes" />
            </div>

            {overview.upcoming.length === 0 ? (
              <EmptyState
                icon={<CalendarClock size={18} />}
                title="Nada por vencer"
                hint="No hay suscripciones, recurrentes ni fechas de tarjeta en los próximos 30 días."
              />
            ) : (
              <div className="grid grid-cols-1 gap-2 @2xl:grid-cols-2">
                {overview.upcoming.map((item) => {
                  const isCardDue = item.kind === "card_due";
                  const isUrgent = Boolean(item.urgent);
                  const colour = item.kind === "card_due"
                    ? (isUrgent ? "var(--nv-danger)" : "#ff9632")
                    : item.kind === "card_cutoff"
                      ? "#38bdf8"
                      : item.movement_type
                        ? TYPE_COLOURS[item.movement_type]
                        : "var(--nv-dim)";
                  return (
                    <div
                      key={item.id}
                      data-upcoming-item={item.id}
                      className={cn(
                        "flex flex-wrap items-center gap-2.5 rounded-xl border px-2.5 py-2",
                        isUrgent
                          ? "border-red-500/40 bg-red-500/10"
                          : "border-line bg-surface/60",
                      )}
                    >
                      <DateBlock date={item.date} colour={colour} />
                      <div className="min-w-[140px] flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="flex-none" style={{ color: ink(colour) }}>
                            {upcomingIcon(item.kind)}
                          </span>
                          <span className="text-[13px] font-medium text-text">{item.title}</span>
                          <span className="rounded border border-line bg-elevated px-1.5 py-px font-mono text-[10px] text-dim">
                            {upcomingLabel(item.kind)}
                          </span>
                          {isUrgent && (
                            <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-1.5 py-px font-mono text-[10px] font-semibold text-red-400">
                              <AlertTriangle size={10} /> Urgente
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-faint">
                          {shortDate(item.date)} · {daysLabel(item.days_until)}
                        </div>
                      </div>
                      {item.amount_cents > 0 && (
                        <span className="font-mono text-[13px] font-semibold" style={{ color: ink(colour) }}>
                          {formatMoney(item.amount_cents, curr)}
                        </span>
                      )}
                      {isCardDue && item.account_id && payFrom && (
                        <GhostButton onClick={() => openPayCard(item)} className="py-0.5 text-[12px]">
                          Pagar tarjeta
                        </GhostButton>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
