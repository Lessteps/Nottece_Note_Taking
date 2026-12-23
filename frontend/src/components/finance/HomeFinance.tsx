import { Check, ChevronRight, MinusCircle, PiggyBank, PlusCircle, Target, Wallet } from "lucide-react";
import { formatMoney } from "../../lib/money";
import type { FinGoal, FinPace, HomeOverview } from "../../lib/types";
import { EmptyState, IconChip, ProgressBar } from "../common/kit";
import { cn } from "../ui";
import { ink } from "../../lib/ink";

type Props = {
  finance: NonNullable<HomeOverview["finance"]>;
  finGoalsList: Array<FinGoal & { pace: FinPace }>;
  open: boolean;
  toggle: () => void;
  openModule: () => void;
};

const MINT = "var(--nv-mint)";
const DANGER = "var(--nv-danger)";
const SAVINGS = "var(--nv-warn, #ff9632)";

function Stat({ label, value, colour }: { label: string; value: string; colour: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2">
      <span className="block text-[11px] text-dim">{label}</span>
      <span className="font-mono text-[15px] font-semibold" style={{ color: ink(colour) }}>{value}</span>
    </div>
  );
}

export default function HomeFinance({ finance: f, finGoalsList, open, toggle, openModule }: Props) {
  const monthBalance = f.month.balance;
  const goalCount = finGoalsList.length || f.checks.length;
  return (
    <section id="finanzas-section" className="overflow-hidden rounded-xl border border-line bg-card shadow-sm transition">
      <div
        onClick={() => toggle()}
        className="flex cursor-pointer select-none items-center justify-between gap-3 p-5 transition hover:bg-surface"
      >
        <div className="flex min-w-0 items-center gap-3">
          <ChevronRight size={16} className={cn("flex-none text-accent transition-transform duration-200", open && "rotate-90")} />
          <IconChip><Wallet size={16} /></IconChip>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold tracking-tight text-text">Finanzas</h2>
              <span
                className="rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                style={{
                  color: ink(monthBalance < 0 ? DANGER : MINT),
                  background: `color-mix(in srgb, ${monthBalance < 0 ? DANGER : MINT} 14%, transparent)`,
                }}
              >
                {formatMoney(monthBalance)} balance
              </span>
            </div>
            <p className="truncate text-xs text-dim">Gastos, ingresos y metas de ahorro del mes</p>
          </div>
        </div>

        <div className="flex flex-none items-center gap-2">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); openModule(); }}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-accent-strong"
          >
            <MinusCircle size={14} />
            <span>Registrar Gasto</span>
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); openModule(); }}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-text transition hover:bg-hover"
          >
            <PlusCircle size={14} style={{ color: ink(MINT) }} />
            <span>Registrar Ingreso</span>
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); openModule(); }}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-text transition hover:bg-hover"
          >
            <PiggyBank size={14} style={{ color: ink(SAVINGS) }} />
            <span>Registrar Ahorro</span>
          </button>
        </div>
      </div>

      {open && (
        <div className="grid grid-cols-1 gap-6 border-t border-line p-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-6">
            <div className="rounded-2xl border border-line bg-surface p-4">
              <span className="text-[11px] text-dim">Balance del mes actual</span>
              <div className="font-mono text-2xl font-bold tracking-tight text-text">{formatMoney(monthBalance)}</div>
              {f.month.ingreso > 0 && (
                <div className="mt-3">
                  <ProgressBar value={f.month.gasto} max={f.month.ingreso} height={6} label="Gasto frente a ingresos del mes" />
                  <span className="mt-1 block text-[11px] text-faint">
                    Gastado: {Math.round((f.month.gasto / f.month.ingreso) * 100)}% de tus ingresos del mes
                  </span>
                </div>
              )}
              <div className="mt-3 grid grid-cols-3 gap-2">
                <Stat label="Ingresos" value={formatMoney(f.month.ingreso)} colour={MINT} />
                <Stat label="Gastos" value={formatMoney(f.month.gasto)} colour={DANGER} />
                <Stat label="Ahorros" value={formatMoney(f.month.ahorro)} colour={SAVINGS} />
              </div>
            </div>

            <div className="space-y-2 rounded-2xl border border-line bg-surface p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text">Hoy</span>
                <button
                  type="button"
                  onClick={() => openModule()}
                  className="cursor-pointer text-[11px] text-accent hover:underline"
                >
                  Abrir Finanzas →
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Stat label="Ingresos hoy" value={formatMoney(f.day.ingreso)} colour={MINT} />
                <Stat label="Gastos hoy" value={formatMoney(f.day.gasto)} colour={DANGER} />
                <Stat label="Ahorros hoy" value={formatMoney(f.day.ahorro)} colour={SAVINGS} />
              </div>
            </div>
          </div>

          <div className="space-y-3 lg:col-span-6">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-text">Metas de ahorro ({goalCount})</h3>
              <button
                type="button"
                onClick={() => openModule()}
                className="cursor-pointer text-[11px] text-accent hover:underline"
              >
                Gestionar metas
              </button>
            </div>

            {finGoalsList.length > 0 ? (
              finGoalsList.map((g) => {
                const saved = g.pace?.saved ?? 0;
                const target = Math.max(1, g.target_cents);
                const pct = Math.min(100, Math.round((saved / target) * 100));
                const colour = g.colour || "var(--nv-accent)";
                return (
                  <div key={g.id} className="space-y-2 rounded-xl border border-line bg-surface p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <IconChip colour={colour} size={28}><Target size={15} /></IconChip>
                        <div className="min-w-0">
                          <h4 className="truncate text-xs font-semibold text-text">{g.name}</h4>
                          <span className="font-mono text-[11px] text-dim">{formatMoney(saved)} / {formatMoney(target)}</span>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-bold text-text">{pct}%</span>
                    </div>
                    <ProgressBar value={saved} max={target} colour={colour} height={6} label={`Progreso ${g.name}`} />
                  </div>
                );
              })
            ) : f.checks.length > 0 ? (
              f.checks.map((c) => (
                <div key={c.goal.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <IconChip colour={c.goal.colour} size={28}><Target size={15} /></IconChip>
                    <div className="min-w-0">
                      <h4 className="truncate text-xs font-semibold text-text">{c.goal.name}</h4>
                      <span className="font-mono text-[11px] text-dim">Sugerido: {formatMoney(c.goal.suggested_cents)}</span>
                    </div>
                  </div>
                  <span
                    className="inline-flex items-center gap-1 font-mono text-xs font-semibold"
                    style={{ color: ink(c.checked ? MINT : "var(--nv-faint, var(--nv-dim))") }}
                  >
                    {c.checked && <Check size={13} aria-hidden />}
                    {c.checked ? "Aportado" : "Pendiente"}
                  </span>
                </div>
              ))
            ) : (
              <EmptyState
                icon={<Wallet size={20} />}
                title="No tienes metas de ahorro configuradas en tu módulo de Finanzas."
                action={(
                  <button
                    type="button"
                    onClick={() => openModule()}
                    className="cursor-pointer rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-strong"
                  >
                    Crear meta de ahorro
                  </button>
                )}
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
