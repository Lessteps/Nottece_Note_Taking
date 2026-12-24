import {
  answer, block, counted, dayOrToday, daysOf, lastDays, lines, listed, numberOf, objectOf, periodOf, pick, requiredNumber, requiredText, says,
  textOf, unknownAction, type AssistantSkill, type Proposal,
} from "../../core/assistantSkill.js";
import { ApiError } from "../../core/errors.js";
import { todayIso } from "../../core/dates.js";
import { foodRestrictions } from "../../core/foodRestrictions.js";
import { LAYOUT } from "../../core/vaultFormat.js";
import { NUTRI_MEALS, type NutriMealType } from "../../lib/nutritionTypes.js";
import type { AppState } from "../appState.js";
import { nutritionApi } from "../modules/nutrition.js";

const SHOWN_FOODS = 30;

const one = (n: number): number => Math.round(n * 10) / 10;

export function nutritionSkill(app: AppState): AssistantSkill {
  const api = nutritionApi(app);
  const mgr = () => app.mgrs().nutrition;
  const labelOf = (meal: string): string => NUTRI_MEALS.find((m) => m.id === meal)?.label ?? meal;
  const mealOf = (value: unknown): NutriMealType => {
    const text = textOf(value).toLowerCase();
    const meal = NUTRI_MEALS.find((m) => m.id === text || m.label.toLowerCase() === text);
    if (!meal) throw new ApiError(text ? `La comida «${text.slice(0, 40)}» no existe.` : "Falta decir en qué comida.");
    return meal.id as NutriMealType;
  };
  const macros = (f: Proposal) => ({
    calories: Math.round(numberOf(f.calories, "Las calorías", { max: 100_000 }) ?? 0),
    protein: one(numberOf(f.protein, "La proteína", { max: 10_000 }) ?? 0),
    carbs: one(numberOf(f.carbs, "Los carbohidratos", { max: 10_000 }) ?? 0),
    fat: one(numberOf(f.fat, "La grasa", { max: 10_000 }) ?? 0),
  });
  const shown = (m: { calories: number; protein: number; carbs: number; fat: number }): string => `${m.calories} kcal · ${m.protein} g proteína · ${m.carbs} g carbohidratos · ${m.fat} g grasa`;
  /** The person has to see it even if the model forgot. */
  const restricted = (name: string): string => {
    const text = name.toLowerCase();
    return foodRestrictions(mgr().getProfile()).split(/[,;\n]/).map((s) => s.trim()).filter((s) => s.length > 2 && text.includes(s.toLowerCase())).join(", ");
  };

  return {
    id: "alimentacion",
    name: "Alimentación",
    fence: "nutrition-action",
    writes: [LAYOUT.nutrition_dir],
    context() {
      const { targets, totals, log } = mgr().daySummary(todayIso());
      const meals = NUTRI_MEALS.flatMap((m) => {
        const list = log.meals[m.id as NutriMealType] ?? [];
        return list.length ? [`- ${m.label}: ${list.map((i) => `[${i.id}] ${i.name} (${i.amount} ${i.unit}, ${i.calories} kcal)`).join("; ")}`] : [];
      });
      const foods = mgr().foods();
      return [
        `Alergias y alimentos que le hacen daño (nunca los propongas): ${foodRestrictions(mgr().getProfile()) || "ninguno registrado"}.`,
        `Hoy: ${totals.calories} de ${targets.calories} kcal; proteína ${totals.protein} de ${targets.protein_g} g; agua ${totals.water_ml} de ${targets.water_ml} ml.`,
        meals.length ? `Comidas de hoy:\n${meals.join("\n")}` : "Todavía no hay comidas registradas hoy.",
        foods.length ? `Despensa: ${foods.slice(0, SHOWN_FOODS).map((f) => `${f.name} (${f.serving_size} ${f.serving_unit}: ${f.calories} kcal)`).join(", ")}.` : "",
      ].filter(Boolean).join("\n");
    },
    asks: [
      "Lo que comió y bebió en cualquier fecha, con sus promedios (sin fechas, los últimos 7 días). \"text\" busca un alimento:",
      block("nutrition-consulta", { from: "2026-03-01", to: "2026-03-31", text: "pollo" }),
      "Toda su despensa y sus recetas:",
      block("nutrition-consulta", { ask: "foods" }),
    ].join("\n"),
    ask(q) {
      if (q.ask === "foods") {
        return answer(
          listed("Despensa", mgr().foods().filter((f) => says(q.text, f.name)).map((f) => `[${f.id}] ${f.name} (${f.serving_size} ${f.serving_unit}): ${shown(f)}`)),
          listed("Recetas", mgr().recipes().filter((x) => says(q.text, x.name, ...x.ingredients.map((i) => i.name))).map((x) =>
            `[${x.id}] ${x.name}, ${counted(x.servings, "ración", "raciones")} de ${shown(x.per_serving)} · ${x.ingredients.map((i) => `${i.name} ${i.amount} ${i.unit}`).join(", ")}`), 40),
        ) || "No hay nada guardado en la despensa ni en las recetas.";
      }
      const days = daysOf(periodOf(q) ?? lastDays(7)).map((d) => mgr().daySummary(d)).map(({ date, log, totals }) => ({
        date, totals, notes: log.notes ?? "",
        items: NUTRI_MEALS.flatMap((m) => (log.meals[m.id as NutriMealType] ?? []).filter((i) => says(q.text, i.name)).map((i) => ({ ...i, meal: m.label }))),
      })).filter((d) => d.items.length || (!textOf(q.text) && d.totals.water_ml));
      if (!days.length) return "No hay registros así en esas fechas.";
      const eaten = days.filter((d) => d.items.length);
      const mean = (of: (d: (typeof days)[number]) => number): number => Math.round(eaten.reduce((n, d) => n + of(d), 0) / (eaten.length || 1));
      const { targets } = mgr().daySummary(todayIso());
      const detail = textOf(q.text) || days.length <= 10;
      return answer(
        `${counted(days.length, "día con registros", "días con registros")}.`,
        !textOf(q.text) && eaten.length > 0 && `Promedio de los días con comidas: ${mean((d) => d.totals.calories)} kcal, proteína ${mean((d) => d.totals.protein)} g, carbohidratos ${mean((d) => d.totals.carbs)} g, grasa ${mean((d) => d.totals.fat)} g. Objetivo: ${targets.calories} kcal y ${targets.protein_g} g de proteína.`,
        listed("Por día", days.map((d) => [
          `${d.date}${textOf(q.text) ? "" : `: ${d.totals.calories} kcal, proteína ${d.totals.protein} g, agua ${d.totals.water_ml} ml`}`,
          detail && d.items.map((i) => `${i.meal}: ${i.name} (${i.amount} ${i.unit}, ${i.calories} kcal)`).join("; "),
          detail && textOf(d.notes),
        ].filter(Boolean).join(" · ")), 200),
      );
    },
    guide: [
      `Registrar algo que comió, un bloque por alimento o plato. "meal": ${NUTRI_MEALS.map((m) => `"${m.id}"`).join(", ")}. Estima los valores si no los dice:`,
      block("nutrition-action", { action: "add_meal_item", meal: "cena", date: "2026-01-30", item: { name: "Pechuga de pollo a la plancha", amount: 200, unit: "g", calories: 330, protein: 62, carbs: 0, fat: 7.2 } }),
      "Sumar agua (\"add_ml\"), o fijar el total del día (\"water_ml\"):",
      block("nutrition-action", { action: "set_water", add_ml: 500, date: "2026-01-30" }),
      "Quitar un alimento de un día, solo si lo pide:",
      block("nutrition-action", { action: "remove_meal_item", meal: "cena", date: "2026-01-30", item: "id o nombre exacto" }),
      "Guardar un alimento en la despensa:",
      block("nutrition-action", { action: "add_food_to_pantry", entry: { name: "Panqueques de avena", serving_size: 1, serving_unit: "porción", calories: 280, protein: 14, carbs: 42, fat: 6, category: "Desayunos" } }),
      "Quitar algo de la despensa o borrar una receta, solo si lo pide:",
      block("nutrition-action", { action: "remove_food_from_pantry", food: "nombre exacto" }),
      block("nutrition-action", { action: "delete_recipe", recipe: "nombre exacto" }),
    ].join("\n"),
    prepare(p) {
      switch (p.action) {
        case "add_meal_item": {
          const item = objectOf(p.item);
          const name = requiredText(item.name, "Falta decir qué comió.", 120);
          const meal = mealOf(p.meal);
          const day = dayOrToday(p.date);
          const amount = numberOf(item.amount, "La cantidad", { max: 1_000_000 }) || 1;
          const unit = textOf(item.unit, 40) || "porción";
          const m = macros(item);
          return {
            title: `Añadir a ${labelOf(meal).toLowerCase()}`,
            lines: lines(["Alimento", name], ["Cantidad", `${amount} ${unit}`], ["Aporta", shown(m)], ["Día", day], ["Atención", restricted(name) && `Lo tienes registrado como alimento que te hace daño: ${restricted(name)}`]),
            run: () => void api.nutri_item_add(day, meal, { name, amount, unit, ...m }),
          };
        }
        case "set_water": {
          const day = dayOrToday(p.date);
          const now = mgr().daySummary(day).totals.water_ml;
          const add = numberOf(p.add_ml, "La cantidad de agua", { max: 20_000 });
          const total = add !== null ? now + add : Math.round(requiredNumber(p.water_ml, "La cantidad de agua", { max: 20_000 }));
          return { title: "Agua del día", lines: lines(["Ahora", `${now} ml`], ["Queda en", `${total} ml`], ["Día", day]), run: () => void api.nutri_water_set(day, total) };
        }
        case "remove_meal_item": {
          const day = dayOrToday(p.date);
          const log = mgr().daySummary(day).log;
          const only = textOf(p.meal) ? mealOf(p.meal) : null;
          const list = NUTRI_MEALS.flatMap((m) => (only && m.id !== only ? [] : (log.meals[m.id as NutriMealType] ?? []).map((i) => ({ ...i, id: String(i.id), meal: m.id }))));
          const item = pick(list, textOf(p.item) || objectOf(p.item).name, `alimento del ${day}`);
          return {
            title: "Quitar alimento", danger: true, lines: lines(["Alimento", item.name], ["Comida", labelOf(item.meal)], ["Día", day]),
            run: () => void api.nutri_item_delete(day, item.meal, item.id),
          };
        }
        case "add_food_to_pantry": {
          const f = objectOf(p.entry, objectOf(p.food));
          const name = requiredText(f.name, "El alimento necesita un nombre.", 120);
          if (mgr().foods().some((x) => x.name.toLowerCase() === name.toLowerCase())) throw new ApiError(`«${name}» ya está en tu despensa.`);
          const size = numberOf(f.serving_size, "La porción", { max: 1_000_000 }) || 100;
          const unit = textOf(f.serving_unit, 40) || "g";
          const m = macros(f);
          return {
            title: "Nuevo alimento en la despensa",
            lines: lines(["Alimento", name], ["Porción", `${size} ${unit}`], ["Aporta", shown(m)], ["Categoría", f.category]),
            run: () => void api.nutri_food_save({ name, serving_size: size, serving_unit: unit, ...m, category: textOf(f.category, 60) || undefined }),
          };
        }
        case "remove_food_from_pantry": {
          const f = pick(mgr().foods(), textOf(p.food) || objectOf(p.food).name, "alimento de tu despensa");
          return { title: "Quitar de la despensa", danger: true, lines: lines(["Alimento", f.name], ["Aporta", shown(f)]), run: () => void api.nutri_food_delete(f.id) };
        }
        case "delete_recipe": {
          const x = pick(mgr().recipes(), p.recipe, "receta");
          return { title: "Borrar receta", danger: true, lines: lines(["Receta", x.name], ["Ingredientes", x.ingredients.map((i) => i.name).join(", ")]), run: () => void api.nutri_recipe_delete(x.id) };
        }
        default: return unknownAction(p.action);
      }
    },
  };
}
