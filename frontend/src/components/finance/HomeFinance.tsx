import { ChevronRight, Minus, MinusCircle, PiggyBank, Plus, PlusCircle, Wallet } from "lucide-react";
import { formatMoney } from "../../lib/money";
import type { FinGoal, FinPace, HomeOverview } from "../../lib/types";
import { cn } from "../ui";

type Props = {
  finance: NonNullable<HomeOverview["finance"]>;
  finGoalsList: Array<FinGoal & { pace: FinPace }>;
  open: boolean;
  toggle: () => void;
  openModule: () => void;
};

export default function HomeFinance({ finance: f, finGoalsList, open, toggle, openModule }: Props) {
  const monthBalance = f.month.balance;
  return (
    <section
      id="finanzas-section"
      className="bg-card border border-line rounded-xl overflow-hidden transition shadow-sm"
    >
      {/* Cabecera colapsable */}
      <div
        onClick={() => toggle()}
        className="p-5 flex items-center justify-between cursor-pointer hover:bg-surface transition select-none"
      >
        <div className="flex items-center space-x-3">
          <ChevronRight
            size={16}
            className={cn(
              "text-accent transition-transform duration-200",
              open && "rotate-90"
            )}
          />
          <div className="w-8 h-8 rounded-lg bg-accent-soft border border-accent/40 flex items-center justify-center text-accent">
            <Wallet size={16} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-text tracking-tight">Finanzas &amp; Balance de Ahorro</h2>
              <span className="text-[10px] font-mono bg-accent-soft text-accent-text border border-accent/40 px-2 py-0.5 rounded-full">
                {formatMoney(monthBalance)} Balance
              </span>
            </div>
            <p className="text-xs text-dim">Control de gastos, ingresos y metas de ahorro del módulo de Finanzas</p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openModule();
            }}
            className="px-3 py-1.5 rounded-lg bg-surface hover:bg-hover border border-line-strong text-text text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
          >
            <MinusCircle size={14} className="text-accent" />
            <span>Registrar Gasto</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openModule();
            }}
            className="px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-strong text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
          >
            <PlusCircle size={14} />
            <span>Registrar Ingreso</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openModule();
            }}
            className="px-3 py-1.5 rounded-lg bg-surface hover:bg-hover border border-line-strong text-text text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
          >
            <PiggyBank size={14} className="text-amber-400" />
            <span>Registrar Ahorro</span>
          </button>
        </div>
      </div>

      {/* Contenido Desplegable */}
      {open && (
        <div className="p-5 pt-0 space-y-6 border-t border-line">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4">
            {/* Columna Izquierda (6 cols): Tarjetas de Saldo y Resumen */}
            <div className="lg:col-span-6 space-y-4">
              {/* Card Saldo Mes */}
              <div className="p-4 rounded-xl bg-gradient-to-r from-surface via-card to-elevated border border-accent/30 flex items-center justify-between shadow-sm">
                <div>
                  <span className="text-[11px] font-mono text-dim">Balance del mes actual</span>
                  <div className="text-2xl font-bold text-text tracking-tight font-mono">{formatMoney(monthBalance)}</div>
                </div>
                <div className="text-right space-y-0.5 text-xs font-mono">
                  <div className="text-emerald-400">▲ Ingresos: {formatMoney(f.month.ingreso)}</div>
                  <div className="text-dim">▼ Gastos: {formatMoney(f.month.gasto)}</div>
                  <div className="text-amber-400">★ Ahorros: {formatMoney(f.month.ahorro)}</div>
                </div>
              </div>

              {/* Botones de Acción Rápida hacia Finanzas */}
              <div className="grid grid-cols-3 gap-2 text-center">
                <button
                  type="button"
                  onClick={() => openModule()}
                  className="p-3 rounded-xl bg-surface border border-line hover:border-neutral-500 transition flex flex-col items-center justify-center space-y-1 cursor-pointer"
                >
                  <div className="w-7 h-7 rounded-full bg-accent-soft border border-accent/40 text-accent flex items-center justify-center text-xs">
                    <Minus size={14} />
                  </div>
                  <span className="text-[11px] font-medium text-text">Registrar Gasto</span>
                </button>

                <button
                  type="button"
                  onClick={() => openModule()}
                  className="p-3 rounded-xl bg-surface border border-line hover:border-neutral-500 transition flex flex-col items-center justify-center space-y-1 cursor-pointer"
                >
                  <div className="w-7 h-7 rounded-full bg-accent text-white font-bold flex items-center justify-center text-xs shadow-sm">
                    <Plus size={14} strokeWidth={2.5} />
                  </div>
                  <span className="text-[11px] font-medium text-text">Registrar Ingreso</span>
                </button>

                <button
                  type="button"
                  onClick={() => openModule()}
                  className="p-3 rounded-xl bg-surface border border-line hover:border-neutral-500 transition flex flex-col items-center justify-center space-y-1 cursor-pointer"
                >
                  <div className="w-7 h-7 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center text-xs">
                    <PiggyBank size={14} />
                  </div>
                  <span className="text-[11px] font-medium text-text">Registrar Ahorro</span>
                </button>
              </div>

              {/* Resumen Diario y Comparativa */}
              <div className="p-4 rounded-xl bg-surface border border-line space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-line">
                  <span className="text-xs font-semibold text-text uppercase font-mono tracking-wider">
                    Flujo Diario &amp; Comparativo
                  </span>
                  <button
                    type="button"
                    onClick={() => openModule()}
                    className="text-[11px] text-accent font-mono hover:underline cursor-pointer"
                  >
                    Módulo Finanzas →
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                  <div className="p-2.5 rounded-lg bg-card border border-line space-y-1">
                    <span className="text-[10px] text-dim block">Ingresos Hoy</span>
                    <span className="text-sm font-bold text-emerald-400">{formatMoney(f.day.ingreso)}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-card border border-line space-y-1">
                    <span className="text-[10px] text-dim block">Gastos Hoy</span>
                    <span className="text-sm font-bold text-rose-400">{formatMoney(f.day.gasto)}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-card border border-line space-y-1">
                    <span className="text-[10px] text-dim block">Ahorros Hoy</span>
                    <span className="text-sm font-bold text-amber-400">{formatMoney(f.day.ahorro)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Columna Derecha (6 cols): Metas de Ahorro Reales */}
            <div className="lg:col-span-6 space-y-4">
              <div className="flex items-center justify-between pb-1">
                <h3 className="text-xs font-semibold text-text uppercase font-mono tracking-wider">
                  Metas de Ahorro ({finGoalsList.length || f.checks.length})
                </h3>
                <button
                  type="button"
                  onClick={() => openModule()}
                  className="text-[11px] text-accent font-mono hover:underline cursor-pointer"
                >
                  + Gestionar metas
                </button>
              </div>

              <div className="space-y-3">
                {finGoalsList.length > 0 ? (
                  finGoalsList.map((g) => {
                    const saved = g.pace?.saved ?? 0;
                    const target = Math.max(1, g.target_cents);
                    const pct = Math.min(100, Math.round((saved / target) * 100));

                    return (
                      <div key={g.id} className="p-3.5 rounded-xl bg-surface border border-line space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-2.5">
                            <span className="text-lg">{g.icon || "🎯"}</span>
                            <div>
                              <h4 className="text-xs font-semibold text-text">{g.name}</h4>
                              <span className="text-[10px] text-dim font-mono">
                                {formatMoney(saved)} / {formatMoney(target)}
                              </span>
                            </div>
                          </div>
                          <span className="text-xs font-bold text-accent font-mono">{pct}%</span>
                        </div>
                        <div className="w-full bg-surface h-1.5 rounded-full overflow-hidden">
                          <div className="bg-accent h-full rounded-full transition-all" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })
                ) : f.checks.length > 0 ? (
                  f.checks.map((c) => (
                    <div key={c.goal.id} className="p-3.5 rounded-xl bg-surface border border-line flex items-center justify-between">
                      <div className="flex items-center space-x-2.5">
                        <span className="text-lg">{c.goal.icon || "💰"}</span>
                        <div>
                          <h4 className="text-xs font-semibold text-text">{c.goal.name}</h4>
                          <span className="text-[10px] text-dim font-mono">
                            Sugerido: {formatMoney(c.goal.suggested_cents)}
                          </span>
                        </div>
                      </div>
                      <span className={cn("text-xs font-mono font-semibold", c.checked ? "text-emerald-400" : "text-faint")}>
                        {c.checked ? "✓ Aportado" : "Pendiente"}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="py-8 text-center text-xs text-faint space-y-2 border border-dashed border-line rounded-xl">
                    <Wallet size={24} className="mx-auto text-dim opacity-40" />
                    <p>No tienes metas de ahorro configuradas en tu módulo de Finanzas.</p>
                    <button
                      type="button"
                      onClick={() => openModule()}
                      className="mt-2 px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-strong transition cursor-pointer"
                    >
                      Crear meta de ahorro
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
