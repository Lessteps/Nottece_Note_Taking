// Parser y tipos para acciones ejecutables del Coach Financiero.
//
// Permite que el modelo sugiera registros de gastos/ingresos o ajustes de presupuesto
// mediante bloques estructurados ```finance-action { ... } ``` que la UI transforma
// en tarjetas interactivas de un solo clic.

export type FinanceMovementType = "gasto" | "ingreso" | "ahorro" | "retiro";

export interface CoachMovementItem {
  type: FinanceMovementType;
  amount: number;
  what: string;
  category?: string;
  date?: string;
  goal?: string;
}

export interface FinanceActionAddMovement {
  action: "add_movement";
  movement: CoachMovementItem;
}

export interface FinanceActionSetBudget {
  action: "set_budget";
  budget: number;
}

export interface FinanceActionCreateCategory {
  action: "create_category";
  category: {
    name: string;
    kind: "gasto" | "ingreso";
    icon?: string;
    colour?: string;
    budget?: number;
  };
}

export interface CoachSavingItem {
  goal_name: string;
  amount: number;
  date?: string;
  goal_id?: string;
}

export interface FinanceActionAddSaving {
  action: "add_saving";
  saving: CoachSavingItem;
}

export interface CoachRemoveMovementItem {
  movement_id?: string;
  day?: string;
  what?: string;
  amount?: number;
}

export interface FinanceActionRemoveMovement {
  action: "remove_movement";
  movement: CoachRemoveMovementItem;
}

export interface CoachRecurringItem {
  what: string;
  amount: number;
  type?: "gasto" | "ingreso";
  frequency?: "diaria" | "semanal" | "mensual" | "anual";
  category?: string;
  dayOfMonth?: number;
}

export interface FinanceActionCreateRecurring {
  action: "create_recurring";
  recurring: CoachRecurringItem;
}

export interface FinanceActionTransfer {
  action: "transfer";
  transfer: { from: string; to: string; amount: number; date?: string; what?: string };
}

export interface FinanceActionSetCategoryBudget {
  action: "set_category_budget";
  category_budget: { category: string; budget: number };
}

export interface FinanceActionCreateGoal {
  action: "create_goal";
  goal: { name: string; target: number; deadline?: string; colour?: string };
}

export interface CoachEditTarget {
  movement_id?: string;
  /** Day the movement is on, `YYYY-MM-DD`; defaults to today. */
  day?: string;
  what?: string;
  amount?: number;
}

export interface CoachMovementChanges {
  amount?: number;
  what?: string;
  category?: string;
  /** Move the movement to this day, `YYYY-MM-DD`. */
  date?: string;
}

export interface FinanceActionEditMovement {
  action: "edit_movement";
  target: CoachEditTarget;
  changes: CoachMovementChanges;
}

export type FinanceAction =
  | FinanceActionEditMovement
  | FinanceActionTransfer
  | FinanceActionSetCategoryBudget
  | FinanceActionCreateGoal
  | FinanceActionAddMovement
  | FinanceActionSetBudget
  | FinanceActionCreateCategory
  | FinanceActionAddSaving
  | FinanceActionRemoveMovement
  | FinanceActionCreateRecurring;

export interface SplitFinanceActionResult {
  text: string;
  action: FinanceAction | null;
}

export interface MovementHint {
  movement_id?: string;
  what?: string;
  /** Amount in currency units (not cents), as the advisor writes it. */
  amount?: number;
}

export type PickResult<T> = { movement: T; error?: undefined } | { movement?: undefined; error: string };

/**
 * Finds the single movement of `day` a hint points at. Never guesses: a hint with nothing to go on,
 * no match, or several matches is an error, so the advisor can never change or delete the wrong record.
 */
export function pickMovement<T extends { id?: string; what?: string; amount_cents: number }>(
  dayMovements: T[],
  hint: MovementHint,
  day: string,
): PickResult<T> {
  if (hint.movement_id) {
    const byId = dayMovements.find((m) => m.id === hint.movement_id);
    return byId ? { movement: byId } : { error: `No se encontró ese movimiento el ${day}.` };
  }
  const what = (hint.what ?? "").toLowerCase().trim();
  const amountCents = hint.amount ? Math.round(hint.amount * 100) : 0;
  if (!what && !amountCents) return { error: "No sé qué movimiento es: indica su descripción o su importe." };
  const matches = dayMovements.filter((m) => {
    const itemWhat = String(m.what ?? "").toLowerCase().trim();
    const okWhat = !what || (itemWhat !== "" && (itemWhat.includes(what) || what.includes(itemWhat)));
    const okAmount = !amountCents || Math.abs(m.amount_cents - amountCents) < 50;
    return okWhat && okAmount;
  });
  if (matches.length === 0) return { error: `No se encontró el movimiento el ${day}.` };
  if (matches.length > 1) return { error: `Hay ${matches.length} movimientos que coinciden el ${day}; indica cuál con más detalle.` };
  return { movement: matches[0]! };
}

const FINANCE_ACTION_RE = /```finance-action\s*([\s\S]*?)\s*```/;

export function splitFinanceAction(content: string): SplitFinanceActionResult {
  if (!content || typeof content !== "string") {
    return { text: "", action: null };
  }

  const match = FINANCE_ACTION_RE.exec(content);
  if (!match || !match[1]) {
    return { text: content, action: null };
  }

  try {
    const parsed = JSON.parse(match[1]);
    if (parsed && typeof parsed === "object") {
      if (parsed.action === "add_movement" && parsed.movement && typeof parsed.movement === "object") {
        const rawM = parsed.movement;
        const validTypes: FinanceMovementType[] = ["gasto", "ingreso", "ahorro", "retiro"];
        const type = validTypes.includes(rawM.type) ? (rawM.type as FinanceMovementType) : "gasto";
        const amount = Number(rawM.amount);

        if (!Number.isNaN(amount) && amount > 0) {
          const textWithoutBlock = content.replace(FINANCE_ACTION_RE, "").trim();
          return {
            text: textWithoutBlock,
            action: {
              action: "add_movement",
              movement: {
                type,
                amount,
                what: String(rawM.what || "Movimiento").trim(),
                category: rawM.category ? String(rawM.category).trim() : undefined,
                date: rawM.date ? String(rawM.date).trim() : undefined,
                goal: rawM.goal ? String(rawM.goal).trim() : undefined,
              },
            },
          };
        }
      } else if (parsed.action === "set_budget") {
        const budget = Number(parsed.budget);
        if (!Number.isNaN(budget) && budget > 0) {
          const textWithoutBlock = content.replace(FINANCE_ACTION_RE, "").trim();
          return {
            text: textWithoutBlock,
            action: {
              action: "set_budget",
              budget,
            },
          };
        }
      } else if (parsed.action === "create_category" && parsed.category && typeof parsed.category === "object") {
        const rawC = parsed.category;
        const name = String(rawC.name || "").trim();
        const kind = rawC.kind === "ingreso" ? "ingreso" : "gasto";
        if (name) {
          const textWithoutBlock = content.replace(FINANCE_ACTION_RE, "").trim();
          return {
            text: textWithoutBlock,
            action: {
              action: "create_category",
              category: {
                name,
                kind,
                icon: rawC.icon ? String(rawC.icon).trim() : undefined,
                colour: rawC.colour ? String(rawC.colour).trim() : undefined,
                budget: rawC.budget ? Number(rawC.budget) : undefined,
              },
            },
          };
        }
      } else if (parsed.action === "add_saving" && parsed.saving && typeof parsed.saving === "object") {
        const rawS = parsed.saving;
        const amount = Number(rawS.amount);
        const name = String(rawS.goal_name || rawS.goal || "").trim();
        if (name && !Number.isNaN(amount) && amount > 0) {
          const textWithoutBlock = content.replace(FINANCE_ACTION_RE, "").trim();
          return {
            text: textWithoutBlock,
            action: {
              action: "add_saving",
              saving: {
                goal_name: name,
                amount,
                date: rawS.date ? String(rawS.date).trim() : undefined,
                goal_id: rawS.goal_id ? String(rawS.goal_id).trim() : undefined,
              },
            },
          };
        }
      } else if (parsed.action === "remove_movement" && parsed.movement && typeof parsed.movement === "object") {
        const rawM = parsed.movement;
        // Without anything that identifies the record there is nothing safe to delete.
        if (!rawM.movement_id && !rawM.what && !(Number(rawM.amount) > 0)) return { text: content, action: null };
        const textWithoutBlock = content.replace(FINANCE_ACTION_RE, "").trim();
        return {
          text: textWithoutBlock,
          action: {
            action: "remove_movement",
            movement: {
              movement_id: rawM.movement_id ? String(rawM.movement_id).trim() : undefined,
              day: rawM.day ? String(rawM.day).trim() : undefined,
              what: rawM.what ? String(rawM.what).trim() : undefined,
              amount: rawM.amount ? Number(rawM.amount) : undefined,
            },
          },
        };
      } else if (parsed.action === "edit_movement" && parsed.target && typeof parsed.target === "object"
        && parsed.changes && typeof parsed.changes === "object") {
        const t = parsed.target;
        const c = parsed.changes;
        const target: CoachEditTarget = {
          movement_id: t.movement_id ? String(t.movement_id).trim() : undefined,
          day: t.day ? String(t.day).trim() : undefined,
          what: t.what ? String(t.what).trim() : undefined,
          amount: t.amount ? Number(t.amount) : undefined,
        };
        const changes: CoachMovementChanges = {};
        if (c.amount !== undefined && c.amount !== null && c.amount !== "") {
          const amount = Number(c.amount);
          if (Number.isNaN(amount) || amount <= 0) return { text: content, action: null };
          changes.amount = amount;
        }
        if (c.what) changes.what = String(c.what).trim();
        if (c.category) changes.category = String(c.category).trim();
        if (c.date) changes.date = String(c.date).trim();
        // Without an identifying hint the target could be the wrong movement; without a change there is nothing to apply.
        const identified = Boolean(target.movement_id || target.what || target.amount);
        if (identified && Object.keys(changes).length > 0) {
          return {
            text: content.replace(FINANCE_ACTION_RE, "").trim(),
            action: { action: "edit_movement", target, changes },
          };
        }
      } else if (parsed.action === "transfer" && parsed.transfer && typeof parsed.transfer === "object") {
        const rawT = parsed.transfer;
        const from = String(rawT.from || "").trim();
        const to = String(rawT.to || "").trim();
        const amount = Number(rawT.amount);
        if (from && to && !Number.isNaN(amount) && amount > 0) {
          return {
            text: content.replace(FINANCE_ACTION_RE, "").trim(),
            action: {
              action: "transfer",
              transfer: {
                from,
                to,
                amount,
                date: rawT.date ? String(rawT.date).trim() : undefined,
                what: rawT.what ? String(rawT.what).trim() : undefined,
              },
            },
          };
        }
      } else if (parsed.action === "set_category_budget" && parsed.category_budget && typeof parsed.category_budget === "object") {
        const rawB = parsed.category_budget;
        const category = String(rawB.category || "").trim();
        const budget = Number(rawB.budget);
        if (category && !Number.isNaN(budget) && budget >= 0) {
          return {
            text: content.replace(FINANCE_ACTION_RE, "").trim(),
            action: { action: "set_category_budget", category_budget: { category, budget } },
          };
        }
      } else if (parsed.action === "create_goal" && parsed.goal && typeof parsed.goal === "object") {
        const rawG = parsed.goal;
        const name = String(rawG.name || "").trim();
        const target = Number(rawG.target);
        if (name && !Number.isNaN(target) && target > 0) {
          return {
            text: content.replace(FINANCE_ACTION_RE, "").trim(),
            action: {
              action: "create_goal",
              goal: {
                name,
                target,
                deadline: rawG.deadline ? String(rawG.deadline).trim() : undefined,
                colour: rawG.colour ? String(rawG.colour).trim() : undefined,
              },
            },
          };
        }
      } else if (parsed.action === "create_recurring" && parsed.recurring && typeof parsed.recurring === "object") {
        const rawR = parsed.recurring;
        const what = String(rawR.what || "").trim();
        const amount = Number(rawR.amount);
        if (what && !Number.isNaN(amount) && amount > 0) {
          const textWithoutBlock = content.replace(FINANCE_ACTION_RE, "").trim();
          return {
            text: textWithoutBlock,
            action: {
              action: "create_recurring",
              recurring: {
                what,
                amount,
                type: rawR.type === "ingreso" ? "ingreso" : "gasto",
                frequency: rawR.frequency || "mensual",
                category: rawR.category ? String(rawR.category).trim() : undefined,
                dayOfMonth: rawR.dayOfMonth ? Number(rawR.dayOfMonth) : undefined,
              },
            },
          };
        }
      }
    }
  } catch {
    /* JSON malformado durante streaming; se muestra como texto regular */
  }

  return { text: content, action: null };
}
