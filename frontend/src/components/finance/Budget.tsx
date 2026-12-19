// Presupuesto: Safe-to-Spend panel, category rollover envelopes and 30-day due dates center.

import { AlertTriangle, CalendarClock, CreditCard, Plus, Repeat } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { formatMoney } from "../../lib/money";
import { shortDate, todayIso } from "../../lib/tasks";
import type { FinBudgetOverview, FinSafeToSpend, FinUpcomingItem } from "../../lib/types";
import { useApp } from "../../store/app";
import { useFinance } from "../../store/finance";
import { BlockProgress } from "../common/charts";
import { GhostButton, PrimaryButton } from "../common/forms";
import { Panel, StatTile } from "../common/StatTile";
import { cn } from "../ui";
import { MoneyInput, TYPE_COLOURS } from "./parts";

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

export function Budget() {
  const meta = useFinance((s) => s.meta);
  const version = useFinance((s) => s.version);
  const changed = useFinance((s) => s.changed);
  const edit = useFinance((s) => s.edit);
  const setCategoryEditing = useFinance((s) => s.setCategoryEditing);
  const toast = useApp((s) => s.toast);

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

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[21px] font-semibold text-text">Presupuesto</h1>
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
          {/* Safe-to-Spend Hero Panel */}
          <Panel
            title="Seguro para gastar (Safe-to-Spend)"
            action={
              safe.basis !== "none" ? (
                <span className="rounded-full border border-line bg-elevated px-2.5 py-0.5 font-mono text-[10.5px] text-dim">
                  Base: {BASIS_LABELS[safe.basis]}
                </span>
              ) : undefined
            }
          >
            {safe.basis === "none" ? (
              <div className="flex flex-wrap items-center justify-between gap-3 py-2">
                <p className="max-w-xl text-[13px] text-dim">
                  Define un tope mensual o presupuestos por categoría para calcular cuánto puedes gastar hoy, esta semana y el resto del mes descontando tus pagos fijos pendientes.
                </p>
                <PrimaryButton onClick={openBudgetEditor}>Definir presupuesto mensual</PrimaryButton>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <StatTile
                    value={formatMoney(safe.safe_today_cents, curr, safe.safe_today_cents < 0)}
                    label="Libre hoy"
                    colour={safeColour(safe.status)}
                    hint={`Dividido entre ${safe.days_remaining} ${safe.days_remaining === 1 ? "día restante" : "días restantes"}`}
                  />
                  <StatTile
                    value={formatMoney(safe.safe_week_cents, curr, safe.safe_week_cents < 0)}
                    label="Esta semana"
                    colour={safeColour(safe.status)}
                  />
                  <StatTile
                    value={formatMoney(safe.safe_month_cents, curr, safe.safe_month_cents < 0)}
                    label="Resto del mes"
                    colour={safeColour(safe.status)}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-line pt-2.5 text-[12px] text-dim">
                  <span>
                    Tope base: <b className="font-mono text-text">{formatMoney(safe.ceiling_cents, curr)}</b>
                  </span>
                  <span>
                    Gastado: <b className="font-mono text-text">{formatMoney(safe.spent_so_far_cents, curr)}</b>
                  </span>
                  <span>
                    Fijos pendientes del mes: <b className="font-mono text-text">{formatMoney(safe.committed_upcoming_cents, curr)}</b>
                  </span>
                  {safe.pending_income_cents > 0 && (
                    <span>
                      Ingresos pendientes: <b className="font-mono text-mint">{formatMoney(safe.pending_income_cents, curr)}</b>
                    </span>
                  )}
                  <span className="ml-auto font-mono text-[11px] text-faint">
                    {safe.days_remaining} {safe.days_remaining === 1 ? "día restante" : "días restantes"}
                  </span>
                </div>
              </div>
            )}
          </Panel>

          {/* Envelopes with Rollover */}
          <Panel title="Sobres por categoría">
            {overview.envelopes.length === 0 ? (
              <p className="py-4 text-center text-[13px] text-faint">
                Ninguna categoría de gasto tiene presupuesto mensual todavía. Edita una categoría o crea una nueva para seguir sus sobres con rollover.
              </p>
            ) : (
              <div className="divide-y divide-line">
                {overview.envelopes.map((env) => {
                  const ratio = env.effective_budget_cents > 0 ? env.used_cents / env.effective_budget_cents : 0;
                  const over = env.remaining_cents < 0;
                  const hot = !over && ratio >= 0.8;
                  const barColour = over ? "var(--nv-danger)" : hot ? "#ff9632" : env.category.colour;
                  return (
                    <div key={env.category.id} data-envelope-row={env.category.id} className="flex flex-wrap items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                      <div className="min-w-[160px] flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold" style={{ color: env.category.colour }}>
                            {env.category.icon} {env.category.name}
                          </span>
                          {env.rollover_cents > 0 && (
                            <span
                              data-rollover-pill={env.category.id}
                              className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10.5px] font-medium text-emerald-400"
                            >
                              + Rollover {formatMoney(env.rollover_cents, curr)}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-faint">
                          Base {formatMoney(env.budget_cents, curr)}
                          {env.rollover_cents > 0 && ` · Efectivo ${formatMoney(env.effective_budget_cents, curr)}`}
                        </div>
                      </div>
                      <BlockProgress value={Math.min(1, ratio)} colour={barColour} blocks={14} />
                      <div className="w-40 text-right">
                        <div className="font-mono text-[12px]" style={{ color: over ? "var(--nv-danger)" : hot ? "#ff9632" : "var(--nv-text)" }}>
                          {formatMoney(env.used_cents, curr)} / {formatMoney(env.effective_budget_cents, curr)}
                        </div>
                        <div className="font-mono text-[10.5px]" style={{ color: over ? "var(--nv-danger)" : "var(--nv-faint)" }}>
                          {over
                            ? `Excedido por ${formatMoney(Math.abs(env.remaining_cents), curr)}`
                            : `Quedan ${formatMoney(env.remaining_cents, curr)}`}
                        </div>
                      </div>
                      <GhostButton
                        onClick={() => setCategoryEditing({ id: env.category.id, kind: "gasto" })}
                        className="py-0.5"
                      >
                        Editar
                      </GhostButton>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          {/* Subscriptions & Upcoming 30-day Obligations */}
          <Panel title="Suscripciones y Próximos Vencimientos (30 días)">
            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <StatTile
                value={formatMoney(fixed.monthly_expense_cents, curr)}
                label="Fijos / mes"
                colour={fixed.monthly_expense_cents > 0 ? TYPE_COLOURS.gasto : undefined}
              />
              <StatTile
                value={formatMoney(fixed.annual_expense_cents, curr)}
                label="Fijos / año"
                colour={fixed.annual_expense_cents > 0 ? TYPE_COLOURS.gasto : undefined}
              />
              <StatTile
                value={overview.upcoming.length}
                label="Próximos 30 días"
              />
            </div>

            {overview.upcoming.length === 0 ? (
              <p className="py-4 text-center text-[13px] text-faint">
                No hay suscripciones, recurrentes ni fechas de tarjeta en los próximos 30 días.
              </p>
            ) : (
              <div className="space-y-2">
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
                        "flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2",
                        isUrgent
                          ? "border-red-500/40 bg-red-500/10"
                          : "border-line bg-surface/60",
                      )}
                    >
                      <span className="flex-none" style={{ color: colour }}>
                        {upcomingIcon(item.kind)}
                      </span>
                      <div className="min-w-[160px] flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-text">{item.title}</span>
                          <span className="rounded border border-line bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-dim">
                            {upcomingLabel(item.kind)}
                          </span>
                          {isUrgent && (
                            <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-400">
                              <AlertTriangle size={10} /> Urgente
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-faint">
                          {shortDate(item.date)} · {daysLabel(item.days_until)}
                        </div>
                      </div>
                      {item.amount_cents > 0 && (
                        <span className="font-mono text-[12.5px] font-semibold" style={{ color: colour }}>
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
