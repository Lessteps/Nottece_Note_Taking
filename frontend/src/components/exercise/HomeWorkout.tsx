import { Check, ChevronRight, Dumbbell, Play } from "lucide-react";
import { api } from "../../lib/bridge";
import type { HomeOverview } from "../../lib/types";
import { cn } from "../ui";

const DAY_CODES = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"] as const;

type Props = {
  exercise: NonNullable<HomeOverview["exercise"]>;
  open: boolean;
  toggle: () => void;
  openModule: () => void;
  dayIdx: number;
  today: string;
  eDone: number;
  exCategory: string;
  act: (fn: () => Promise<unknown>) => Promise<void>;
  optimistic: (patch: (data: HomeOverview) => HomeOverview) => void;
};

export default function HomeWorkout({ exercise, open, toggle, openModule, dayIdx, today, eDone, exCategory, act, optimistic }: Props) {
  const eTotal = exercise.rows.length;
  return (
    <section
      id="ejercicio-section"
      className="bg-card border border-line rounded-xl overflow-hidden hover:border-neutral-500/80 transition shadow-sm"
    >
      {/* Encabezado colapsable */}
      <div
        onClick={() => toggle()}
        className={cn(
          "p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-pointer hover:bg-surface transition select-none",
          open && "border-b border-line"
        )}
      >
        <div className="flex items-center space-x-3">
          <ChevronRight
            size={16}
            className={cn(
              "text-accent transition-transform duration-200",
              open && "rotate-90"
            )}
          />
          <div className="w-9 h-9 rounded-lg bg-accent-soft border border-accent/40 flex items-center justify-center text-accent">
            <Dumbbell size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-text tracking-tight">
                {exercise.day ? `Rutina: ${exercise.day}` : "Rutina de Ejercicio"}
              </h2>
              <span className="text-[10px] font-mono bg-accent-soft text-accent-text border border-accent/40 px-2 py-0.5 rounded-full flex items-center gap-1">
                <span>⚡</span> {eDone}/{eTotal} completados
              </span>
            </div>
            <p className="text-xs text-dim">
              {eTotal} {eTotal === 1 ? "ejercicio programado" : "ejercicios programados"} • {exCategory}
            </p>
          </div>
        </div>

        {/* Días de la semana */}
        <div onClick={(e) => e.stopPropagation()} className="flex items-center space-x-1.5 bg-surface p-1.5 rounded-xl border border-line self-start md:self-center">
          {DAY_CODES.map((code, idx) => {
            const isTodayCode = idx === dayIdx;
            return (
              <div
                key={code}
                className={cn(
                  "flex flex-col items-center px-2 py-1 rounded-lg text-xs font-semibold select-none",
                  isTodayCode
                    ? "bg-accent text-white font-bold shadow-xs"
                    : "text-dim"
                )}
              >
                <span className="text-[10px] font-mono">{code}</span>
                <span className="text-xs">{isTodayCode ? "●" : "·"}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Contenido desplegable Ejercicio */}
      {open && (
        <div className="p-6 pt-5 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Columna Izquierda (7 cols): Ejercicios de Hoy */}
            <div className="lg:col-span-7 space-y-4">
              {/* Banner Today's Workout */}
              <div className="p-4 rounded-xl bg-gradient-to-r from-surface via-card to-elevated border border-line-strong flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
                <div className="flex items-center space-x-3.5">
                  <div className="w-12 h-12 rounded-xl bg-elevated border border-accent/40 flex items-center justify-center text-xl shadow-inner shrink-0">
                    💪
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-text tracking-tight">
                        {exercise.day ? `Entrenamiento de ${exercise.day}` : "Sesión del Día"}
                      </h3>
                      <span className="text-[10px] font-mono bg-elevated text-accent-text border border-accent/30 px-2 py-0.5 rounded">
                        ✦ {eDone}/{eTotal}
                      </span>
                    </div>
                    <p className="text-xs text-text mt-0.5">Enfoque: {exCategory}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openModule()}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-accent hover:bg-accent-strong text-white text-xs font-bold shadow-lg shadow-accent/20 transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Play size={14} className="fill-current" />
                    <span>Abrir en Ejercicio</span>
                  </button>
                </div>
              </div>

              {/* Lista de Ejercicios Reales de NoteVault */}
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between text-xs font-mono text-dim px-1">
                  <span>EJERCICIOS PROGRAMADOS ({exercise.rows.length})</span>
                  <span>ESTADO</span>
                </div>

                {exercise.rows.length === 0 ? (
                  <div className="py-8 text-center text-xs text-faint space-y-2 border border-dashed border-line rounded-xl">
                    <Dumbbell size={24} className="mx-auto text-dim opacity-40" />
                    <p>No tienes ejercicios programados para hoy en tu módulo de Ejercicio.</p>
                    <button
                      type="button"
                      onClick={() => openModule()}
                      className="mt-2 px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-strong transition cursor-pointer"
                    >
                      Ir a Ejercicio
                    </button>
                  </div>
                ) : (
                  exercise.rows.map((e) => {
                    const isDone = Boolean(e.entry.done);
                    const toggle = () => {
                      const next = !isDone;
                      optimistic((x) => {
                        const item = x.exercise?.rows.find((i) => i.id === e.id);
                        if (item) item.entry.done = next;
                        return x;
                      });
                      void act(() =>
                        api.exMark(
                          today,
                          e.id,
                          next,
                          e.entry.weight ?? 0,
                          e.entry.reps ?? 0,
                          e.entry.notes ?? ""
                        )
                      );
                    };

                    return (
                      <div
                        key={e.id}
                        className="p-3 rounded-xl bg-surface border border-line hover:border-neutral-500 transition flex items-center justify-between"
                      >
                        <div className="flex items-center space-x-3">
                          <div className="w-8 h-8 rounded-lg bg-accent-soft border border-accent/40 text-accent flex items-center justify-center text-sm">
                            🎯
                          </div>
                          <div>
                            <h4 className={cn("text-xs font-semibold", isDone ? "line-through text-faint" : "text-text")}>
                              {e.name}
                            </h4>
                            <span className="text-[11px] text-accent font-mono">
                              {e.series_reps || "Series & repeticiones"} {e.how_to ? `• ${e.how_to}` : ""}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={toggle}
                          aria-label={e.name}
                          className={cn(
                            "w-5 h-5 rounded border flex items-center justify-center cursor-pointer transition",
                            isDone ? "bg-accent border-accent text-white" : "border-neutral-600 bg-transparent"
                          )}
                        >
                          {isDone && <Check size={12} strokeWidth={3} />}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Columna Derecha (5 cols): Métricas y Resumen Real */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-surface border border-line rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-line">
                  <h3 className="text-xs font-semibold text-text uppercase font-mono tracking-wider">
                    Progreso de la Sesión
                  </h3>
                  <button
                    type="button"
                    onClick={() => openModule()}
                    className="text-xs text-accent hover:underline cursor-pointer"
                  >
                    Módulo Ejercicio →
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-card border border-line">
                    <span className="text-[10px] text-dim font-mono block">Ejercicios Totales</span>
                    <div className="flex items-baseline gap-1.5 mt-1">
                      <span className="text-base font-bold text-text font-mono">{eTotal}</span>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-card border border-line">
                    <span className="text-[10px] text-dim font-mono block">Completados</span>
                    <div className="flex items-baseline gap-1.5 mt-1">
                      <span className="text-base font-bold text-text font-mono">{eDone}</span>
                      <span className="text-[10px] text-emerald-400 font-mono font-semibold">✓</span>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-card border border-line">
                    <span className="text-[10px] text-dim font-mono block">Pendientes</span>
                    <div className="flex items-baseline gap-1.5 mt-1">
                      <span className="text-base font-bold text-text font-mono">{Math.max(0, eTotal - eDone)}</span>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-card border border-line">
                    <span className="text-[10px] text-dim font-mono block">Cumplimiento</span>
                    <div className="flex items-baseline gap-1.5 mt-1">
                      <span className="text-base font-bold text-text font-mono">
                        {eTotal > 0 ? Math.round((eDone / eTotal) * 100) : 0}%
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Resumen de series de hoy */}
              <div className="bg-surface border border-line rounded-xl p-4 space-y-3">
                <h3 className="text-xs font-semibold text-text uppercase font-mono tracking-wider">
                  Detalle de Cargas
                </h3>
                <div className="space-y-1.5 text-xs font-mono text-dim">
                  {exercise.rows.length > 0 ? (
                    exercise.rows.slice(0, 4).map((row) => (
                      <div key={row.id} className="flex justify-between py-1 border-b border-line last:border-b-0">
                        <span className="truncate max-w-[170px] text-text">{row.name}</span>
                        <span className={row.entry.done ? "text-emerald-400" : "text-faint"}>
                          {row.entry.done ? "✓ Completado" : "Pendiente"}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-faint text-xs py-2">Sin ejercicios asignados para esta fecha.</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
