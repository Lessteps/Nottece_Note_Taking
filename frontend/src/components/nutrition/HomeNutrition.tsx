import { Apple, ChevronRight, Plus } from "lucide-react";
import { api } from "../../lib/bridge";
import type { NutriDayLog, NutriDaySummary, NutriMealType } from "../../lib/nutritionTypes";
import { useApp } from "../../store/app";
import { FoodModal } from "../home/FoodModal";
import { cn } from "../ui";

type Props = {
  nutriSummary: NutriDaySummary | null;
  nutriDayLog: NutriDayLog | null;
  today: string;
  open: boolean;
  toggle: () => void;
  foodModalOpen: boolean;
  foodMealName: NutriMealType;
  closeMeal: () => void;
  openMeal: (meal: NutriMealType) => void;
  load: () => Promise<void>;
};

export default function HomeNutrition({ nutriSummary, nutriDayLog, today, open, toggle, foodModalOpen, foodMealName, closeMeal, openMeal, load }: Props) {
  const toast = useApp((s) => s.toast);
  return (
    <>
      <section
        id="alimentacion-section"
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
              <Apple size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-text tracking-tight">Registro de Alimentación &amp; Macros</h2>
                <span className="text-[10px] font-mono bg-accent-soft text-accent-text border border-accent/40 px-2 py-0.5 rounded-full">
                  {nutriSummary ? `${nutriSummary.totals.calories.toLocaleString()} / ${(nutriSummary.targets.calories || 2200).toLocaleString()} kcal` : "0 / 2,200 kcal"}
                </span>
              </div>
              <p className="text-xs text-dim">Ingesta calórica, macronutrientes esenciales y registro por comidas</p>
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openMeal("desayuno");
            }}
            className="px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-strong text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
          >
            <Plus size={14} strokeWidth={2.5} />
            <span>Añadir Alimento</span>
          </button>
        </div>

        {/* Contenido Desplegable */}
        {open && (
          <div className="p-5 pt-0 space-y-4 border-t border-line">
            {/* Cards de Métricas de Nutrición */}
            {(() => {
              const calTarget = nutriSummary?.targets.calories || 2200;
              const calActual = nutriSummary?.totals.calories || 0;
              const calPct = calTarget > 0 ? Math.min(100, Math.round((calActual / calTarget) * 100)) : 0;

              const protTarget = nutriSummary?.targets.protein_g || 150;
              const protActual = Math.round(nutriSummary?.totals.protein || 0);
              const protPct = protTarget > 0 ? Math.min(100, Math.round((protActual / protTarget) * 100)) : 0;

              const carbsTarget = nutriSummary?.targets.carbs_g || 220;
              const carbsActual = Math.round(nutriSummary?.totals.carbs || 0);
              const carbsPct = carbsTarget > 0 ? Math.min(100, Math.round((carbsActual / carbsTarget) * 100)) : 0;

              const fatTarget = nutriSummary?.targets.fat_g || 65;
              const fatActual = Math.round(nutriSummary?.totals.fat || 0);
              const fatPct = fatTarget > 0 ? Math.min(100, Math.round((fatActual / fatTarget) * 100)) : 0;

              const waterTarget = nutriSummary?.targets.water_ml || 2500;
              const waterActual = nutriSummary?.totals.water_ml || 0;
              const waterPct = waterTarget > 0 ? Math.min(100, Math.round((waterActual / waterTarget) * 100)) : 0;

              return (
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-4">
                  <div className="p-3 rounded-xl bg-surface border border-line flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[11px] text-dim font-mono">
                      <span className="flex items-center gap-1"><span className="text-amber-400">🔥</span> Calorías</span>
                      <span className="text-[10px] text-faint">{calTarget} meta</span>
                    </div>
                    <div className="mt-2 text-xl font-bold text-text font-mono">{calActual}</div>
                    <div className="w-full bg-surface h-1.5 rounded-full overflow-hidden mt-2">
                      <div className="bg-amber-400 h-full rounded-full transition-all" style={{ width: `${calPct}%` }} />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-surface border border-line flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[11px] text-dim font-mono">
                      <span className="flex items-center gap-1"><span className="text-accent">🥩</span> Proteínas</span>
                      <span className="text-[10px] text-faint">{protTarget}g meta</span>
                    </div>
                    <div className="mt-2 text-xl font-bold text-text font-mono">{protActual}g</div>
                    <div className="w-full bg-surface h-1.5 rounded-full overflow-hidden mt-2">
                      <div className="bg-accent h-full rounded-full transition-all" style={{ width: `${protPct}%` }} />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-surface border border-line flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[11px] text-dim font-mono">
                      <span className="flex items-center gap-1"><span className="text-emerald-400">🌾</span> Carbos</span>
                      <span className="text-[10px] text-faint">{carbsTarget}g meta</span>
                    </div>
                    <div className="mt-2 text-xl font-bold text-text font-mono">{carbsActual}g</div>
                    <div className="w-full bg-surface h-1.5 rounded-full overflow-hidden mt-2">
                      <div className="bg-emerald-400 h-full rounded-full transition-all" style={{ width: `${carbsPct}%` }} />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-surface border border-line flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[11px] text-dim font-mono">
                      <span className="flex items-center gap-1"><span className="text-rose-400">🥑</span> Grasas</span>
                      <span className="text-[10px] text-faint">{fatTarget}g meta</span>
                    </div>
                    <div className="mt-2 text-xl font-bold text-text font-mono">{fatActual}g</div>
                    <div className="w-full bg-surface h-1.5 rounded-full overflow-hidden mt-2">
                      <div className="bg-rose-400 h-full rounded-full transition-all" style={{ width: `${fatPct}%` }} />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-surface border border-line flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[11px] text-dim font-mono">
                      <span className="flex items-center gap-1"><span className="text-accent">💧</span> Agua</span>
                      <span className="text-[10px] text-faint">{(waterTarget / 1000).toFixed(1)}L meta</span>
                    </div>
                    <div className="mt-2 text-xl font-bold text-text font-mono">{(waterActual / 1000).toFixed(1)} L</div>
                    <div className="w-full bg-surface h-1.5 rounded-full overflow-hidden mt-2">
                      <div className="bg-accent h-full rounded-full transition-all" style={{ width: `${waterPct}%` }} />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Lista de Comidas del Día */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
              {(
                [
                  { id: "desayuno", label: "Desayuno", icon: "☕" },
                  { id: "almuerzo", label: "Almuerzo", icon: "🍽️" },
                  { id: "merienda", label: "Merienda", icon: "🍪" },
                  { id: "cena", label: "Cena", icon: "🌙" },
                ] as const
              ).map((meal) => {
                const mealItems = nutriDayLog?.meals ? (nutriDayLog.meals[meal.id] ?? []) : [];
                const mealSummary = nutriSummary?.byMeal ? nutriSummary.byMeal[meal.id] : null;
                const calories = mealSummary?.calories ?? mealItems.reduce((acc, it) => acc + (it.calories || 0), 0);

                return (
                  <div key={meal.id} className="p-3.5 rounded-xl bg-surface border border-line flex flex-col justify-between space-y-3">
                    <div>
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-semibold text-text flex items-center gap-1.5">
                          <span>{meal.icon}</span>
                          <span>{meal.label}</span>
                        </h4>
                        <span className="text-xs font-mono font-bold text-accent">{calories} kcal</span>
                      </div>

                      <div className="mt-2 min-h-[42px] space-y-1">
                        {mealItems.length > 0 ? (
                          mealItems.map((item) => (
                            <div key={item.id} className="flex justify-between text-[11px]">
                              <span className="text-text truncate mr-2">{item.name}</span>
                              <span className="font-mono text-dim shrink-0">{item.calories} kcal</span>
                            </div>
                          ))
                        ) : (
                          <p className="text-[11px] text-faint italic py-1">Sin alimentos registrados</p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        openMeal(meal.id);
                      }}
                      className="w-full py-1.5 rounded-lg bg-surface hover:bg-hover border border-line-strong text-[11px] font-medium text-text transition cursor-pointer"
                    >
                      + Añadir alimento
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
      <FoodModal
        open={foodModalOpen}
        mealName={foodMealName}
        onClose={() => closeMeal()}
        onAddFood={async (foodName, calories, macros) => {
          closeMeal();
          try {
            let p = 0, c = 0, f = 0;
            if (macros) {
              const pMatch = macros.match(/P\s*(\d+)g/i);
              const cMatch = macros.match(/C\s*(\d+)g/i);
              const fMatch = macros.match(/F\s*(\d+)g/i);
              if (pMatch) p = Number(pMatch[1]);
              if (cMatch) c = Number(cMatch[1]);
              if (fMatch) f = Number(fMatch[1]);
            }
            await api.nutriItemAdd(today, foodMealName, {
              name: foodName,
              calories,
              protein: p,
              carbs: c,
              fat: f,
              amount: 1,
              unit: "porción",
            });
            toast("info", `¡${foodName} (${calories} kcal) registrado para ${foodMealName}!`);
            await load();
          } catch (err) {
            toast("error", (err as Error).message);
          }
        }}
      />
    </>
  );
}

export const COMMON_FOODS = [
  { name: "Pechuga de Pollo 150g", cals: "248 kcal", macros: "P 46g · C 0g · F 5g" },
  { name: "Huevos Revueltos (3 enteros)", cals: "215 kcal", macros: "P 18g · C 1g · F 15g" },
  { name: "Avena con Plátano y Chía", cals: "320 kcal", macros: "P 10g · C 58g · F 6g" },
  { name: "Arroz Integral con Atún", cals: "380 kcal", macros: "P 32g · C 45g · F 7g" },
  { name: "Salmón a la Plancha 180g", cals: "360 kcal", macros: "P 36g · C 0g · F 22g" },
  { name: "Yogur Griego 0% con Frutos Rojos", cals: "160 kcal", macros: "P 18g · C 15g · F 0g" },
  { name: "Batido de Proteína Whey + Creatina", cals: "150 kcal", macros: "P 26g · C 3g · F 2g" },
  { name: "Aguacate entero mediano", cals: "240 kcal", macros: "P 3g · C 12g · F 22g" },
  { name: "Manzana verde / roja", cals: "95 kcal", macros: "P 0g · C 25g · F 0g" },
  { name: "Almendras crudas (30g)", cals: "175 kcal", macros: "P 6g · C 6g · F 15g" },
];
