import {
  block, dayOf, dayOrToday, lines, numberOf, objectOf, pick, requiredText, textOf, unknownAction, type AssistantSkill,
} from "../../core/assistantSkill.js";
import { ApiError } from "../../core/errors.js";
import { GOAL_STATUSES, LAYOUT } from "../../core/vaultFormat.js";
import type { AppState } from "../appState.js";
import { goalsApi } from "../modules/goals.js";

const SHOWN_GOALS = 15;
const SHOWN_ITEMS = 12;

type Goal = Record<string, any> & { id: string; name: string };

export function goalsSkill(app: AppState): AssistantSkill {
  const api = goalsApi(app);
  const goals = () => api.goals_list() as Goal[];
  const items = (goal: string) => (api.goals_get(goal) as unknown as { items: Goal[] }).items;

  return {
    id: "metas",
    name: "Metas",
    fence: "metas-action",
    // Completing a step may also mark the habits it is linked to.
    writes: [LAYOUT.goals_dir, LAYOUT.habits_dir],
    context() {
      const open = goals().filter((g) => g.status === "Activa" || g.status === "En pausa");
      if (!open.length) return "No hay metas en marcha.";
      return open.slice(0, SHOWN_GOALS).map((g) => {
        const steps = items(g.id).filter((i) => i.status !== "Hecha").slice(0, SHOWN_ITEMS).map((i) => `  - [${i.id}] ${i.name}${i.due ? ` · vence ${i.due}` : ""}${i.unit ? ` · se mide en ${i.unit}` : ""}`);
        return [`- [${g.id}] ${g.name} · ${Math.round(Number(g.progress) || 0)} %${g.status === "Activa" ? "" : ` · ${g.status}`}${g.end ? ` · hasta ${g.end}` : ""}`, ...steps].join("\n");
      }).join("\n");
    },
    guide: [
      "Crear una meta con sus submetas (\"end\" es la fecha límite; \"priority\" va de 1 a 4):",
      block("metas-action", { action: "create_goal", name: "Correr 10 km", end: "2026-06-30", description: "Opcional", items: ["Correr 3 km", "Correr 5 km"] }),
      "Añadir una submeta a una meta:",
      block("metas-action", { action: "add_item", goal: "id o nombre exacto", name: "Correr 7 km", due: "2026-04-30" }),
      "Marcar una submeta como hecha (\"value\" solo si se mide con un número):",
      block("metas-action", { action: "complete_item", goal: "id o nombre exacto", item: "id o nombre exacto", date: "2026-01-30", done: true }),
      `Cambiar una meta, solo con lo que cambia ("status": ${GOAL_STATUSES.map((s) => `"${s}"`).join(", ")}):`,
      block("metas-action", { action: "update_goal", goal: "id o nombre exacto", changes: { status: "En pausa" } }),
      "Las metas no se borran desde aquí: si lo pide, dile que lo haga en Metas.",
    ].join("\n"),
    prepare(p) {
      switch (p.action) {
        case "create_goal": {
          const g = objectOf(p.goal, p);
          const name = requiredText(g.name, "La meta necesita un nombre.", 160);
          const end = dayOf(g.end);
          const start = dayOf(g.start);
          const priority = numberOf(g.priority, "La prioridad", { min: 1, max: 4 });
          const steps = (Array.isArray(g.items) ? g.items : []).map((s) => textOf(objectOf(s).name ?? s)).filter(Boolean).slice(0, 50);
          return {
            title: "Nueva meta",
            lines: lines(["Meta", name], ["Empieza", start], ["Hasta", end], ["Descripción", g.description], ["Submetas", steps.join(", ")]),
            run: () => void api.goals_create({
              name, ...(start ? { start } : {}), ...(end ? { end } : {}), ...(priority ? { priority } : {}), description: String(g.description ?? ""),
            }, steps),
          };
        }
        case "add_item": {
          const goal = pick(goals(), p.goal, "meta");
          const name = requiredText(p.name ?? p.item, "La submeta necesita un nombre.");
          const parent = textOf(p.parent) ? pick(items(goal.id), p.parent, "submeta") : null;
          const due = dayOf(p.due);
          return {
            title: "Nueva submeta",
            lines: lines(["Meta", goal.name], parent && ["Dentro de", parent.name], ["Submeta", name], ["Vence", due]),
            run: () => void api.goals_item_create(goal.id, name, parent?.id ?? "", due ? { due } : {}),
          };
        }
        case "complete_item": {
          const goal = pick(goals(), p.goal, "meta");
          const item = pick(items(goal.id), p.item, `submeta de «${goal.name}»`);
          const day = dayOrToday(p.date);
          const value = numberOf(p.value, "El valor");
          const done = p.done !== false;
          return {
            title: done ? "Submeta hecha" : "Submeta pendiente otra vez",
            lines: lines(["Meta", goal.name], ["Submeta", item.name], ["Día", day], value !== null && ["Valor", `${value} ${item.unit || ""}`]),
            run: () => void api.goals_set_done(goal.id, item.id, day, done, value),
          };
        }
        case "update_goal": {
          const goal = pick(goals(), p.goal, "meta");
          const c = objectOf(p.changes);
          const status = textOf(c.status);
          if (status && !(GOAL_STATUSES as readonly string[]).includes(status)) throw new ApiError(`El estado «${status.slice(0, 40)}» no existe.`);
          const changes = { ...(textOf(c.name) ? { name: textOf(c.name, 160) } : {}), ...(status ? { status } : {}), ...(dayOf(c.end) ? { end: dayOf(c.end) } : {}) };
          if (!Object.keys(changes).length) throw new ApiError("La propuesta no dice qué cambiar.");
          return {
            title: "Cambiar meta",
            lines: lines(["Meta", goal.name], ["Nuevo nombre", changes.name], ["Estado", changes.status], ["Hasta", changes.end]),
            run: () => void api.goals_update(goal.id, changes),
          };
        }
        default: return unknownAction(p.action);
      }
    },
  };
}
