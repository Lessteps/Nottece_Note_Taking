import { describe, expect, it } from "vitest";
import { pickMovement, splitFinanceAction } from "./financeCoachActions.js";

describe("financeCoachActions", () => {
  it("extrae una acción add_movement de un mensaje", () => {
    const raw = `Te sugiero registrar este gasto para que quede computado:

\`\`\`finance-action
{
  "action": "add_movement",
  "movement": {
    "type": "gasto",
    "amount": 15000,
    "what": "Supermercado Coto",
    "category": "Alimentación",
    "date": "2026-10-13"
  }
}
\`\`\`

¡Cuidemos no pasarnos del tope semanal!`;

    const res = splitFinanceAction(raw);
    expect(res.action).not.toBeNull();
    expect(res.action?.action).toBe("add_movement");
    if (res.action?.action === "add_movement") {
      expect(res.action.movement.type).toBe("gasto");
      expect(res.action.movement.amount).toBe(15000);
      expect(res.action.movement.what).toBe("Supermercado Coto");
      expect(res.action.movement.category).toBe("Alimentación");
      expect(res.action.movement.date).toBe("2026-10-13");
    }
    expect(res.text).toContain("Te sugiero registrar este gasto");
    expect(res.text).toContain("¡Cuidemos no pasarnos del tope semanal!");
    expect(res.text).not.toContain("```finance-action");
  });

  it("extrae una acción set_budget de un mensaje", () => {
    const raw = `Vamos a fijar tu presupuesto mensual para este mes:

\`\`\`finance-action
{
  "action": "set_budget",
  "budget": 85000
}
\`\`\`

Con este límite podremos ahorrar $35.000 a fin de mes.`;

    const res = splitFinanceAction(raw);
    expect(res.action).not.toBeNull();
    expect(res.action?.action).toBe("set_budget");
    if (res.action?.action === "set_budget") {
      expect(res.action.budget).toBe(85000);
    }
    expect(res.text).toContain("Vamos a fijar tu presupuesto mensual");
    expect(res.text).not.toContain("```finance-action");
  });

  it("extrae una acción create_category de un mensaje", () => {
    const raw = `Te sugiero crear esta categoría para controlar tus gastos de comida:

\`\`\`finance-action
{
  "action": "create_category",
  "category": {
    "name": "Comida y Super",
    "kind": "gasto",
    "icon": "🛒",
    "budget": 60000
  }
}
\`\`\`

¡Quedará lista para registrar tus compras!`;

    const res = splitFinanceAction(raw);
    expect(res.action).not.toBeNull();
    expect(res.action?.action).toBe("create_category");
    if (res.action?.action === "create_category") {
      expect(res.action.category.name).toBe("Comida y Super");
      expect(res.action.category.kind).toBe("gasto");
      expect(res.action.category.icon).toBe("🛒");
      expect(res.action.category.budget).toBe(60000);
    }
    expect(res.text).toContain("Te sugiero crear esta categoría");
    expect(res.text).not.toContain("```finance-action");
  });

  it("extrae una acción add_saving de un mensaje", () => {
    const raw = `Te preparé el aporte para tu meta:

\`\`\`finance-action
{
  "action": "add_saving",
  "saving": {
    "goal_name": "Fondo de emergencia",
    "amount": 25000,
    "date": "2026-10-14"
  }
}
\`\`\`

¡Cada aporte te acerca a tu objetivo!`;

    const res = splitFinanceAction(raw);
    expect(res.action).not.toBeNull();
    expect(res.action?.action).toBe("add_saving");
    if (res.action?.action === "add_saving") {
      expect(res.action.saving.goal_name).toBe("Fondo de emergencia");
      expect(res.action.saving.amount).toBe(25000);
      expect(res.action.saving.date).toBe("2026-10-14");
    }
    expect(res.text).toContain("Te preparé el aporte para tu meta:");
    expect(res.text).not.toContain("```finance-action");
  });

  it("extrae una acción remove_movement de un mensaje", () => {
    const raw = `Te preparé la tarjeta para eliminar ese movimiento erróneo:

\`\`\`finance-action
{
  "action": "remove_movement",
  "movement": {
    "what": "Cena restaurante",
    "amount": 18000,
    "day": "2026-10-13"
  }
}
\`\`\`

Haz clic para confirmar el borrado.`;

    const res = splitFinanceAction(raw);
    expect(res.action).not.toBeNull();
    expect(res.action?.action).toBe("remove_movement");
    if (res.action?.action === "remove_movement") {
      expect(res.action.movement.what).toBe("Cena restaurante");
      expect(res.action.movement.amount).toBe(18000);
      expect(res.action.movement.day).toBe("2026-10-13");
    }
    expect(res.text).toContain("Te preparé la tarjeta para eliminar");
    expect(res.text).not.toContain("```finance-action");
  });

  it("extrae una acción create_recurring de un mensaje", () => {
    const raw = `Te configuré la regla para registrar tu suscripción:

\`\`\`finance-action
{
  "action": "create_recurring",
  "recurring": {
    "what": "Spotify Premium",
    "amount": 4500,
    "type": "gasto",
    "frequency": "mensual",
    "category": "Ocio"
  }
}
\`\`\`

Se ejecutará periódicamente.`;

    const res = splitFinanceAction(raw);
    expect(res.action).not.toBeNull();
    expect(res.action?.action).toBe("create_recurring");
    if (res.action?.action === "create_recurring") {
      expect(res.action.recurring.what).toBe("Spotify Premium");
      expect(res.action.recurring.amount).toBe(4500);
      expect(res.action.recurring.frequency).toBe("mensual");
      expect(res.action.recurring.category).toBe("Ocio");
    }
    expect(res.text).toContain("Te configuré la regla para registrar");
    expect(res.text).not.toContain("```finance-action");
  });

  it("devuelve null cuando no hay bloque de acción", () => {
    const raw = "Tu presupuesto va muy bien este mes, venís un 12% por debajo de la media.";
    const res = splitFinanceAction(raw);
    expect(res.action).toBeNull();
    expect(res.text).toBe(raw);
  });

  it("parsea transfer, set_category_budget y create_goal", () => {
    const wrap = (j: string) => "Listo.\n```finance-action\n" + j + "\n```";
    const t = splitFinanceAction(wrap('{"action":"transfer","transfer":{"from":"Banco","to":"Efectivo","amount":50000}}'));
    expect(t.action).toEqual({ action: "transfer", transfer: { from: "Banco", to: "Efectivo", amount: 50000, date: undefined, what: undefined } });
    expect(t.text).toBe("Listo.");
    const b = splitFinanceAction(wrap('{"action":"set_category_budget","category_budget":{"category":"Comida","budget":90000}}'));
    expect(b.action).toEqual({ action: "set_category_budget", category_budget: { category: "Comida", budget: 90000 } });
    const g = splitFinanceAction(wrap('{"action":"create_goal","goal":{"name":"Viaje","target":1200000,"deadline":"2027-12-01"}}'));
    expect(g.action?.action).toBe("create_goal");
  });

  it("rechaza transfer sin importe válido o cuentas", () => {
    const wrap = (j: string) => "x\n```finance-action\n" + j + "\n```";
    expect(splitFinanceAction(wrap('{"action":"transfer","transfer":{"from":"A","to":"B","amount":0}}')).action).toBeNull();
    expect(splitFinanceAction(wrap('{"action":"transfer","transfer":{"from":"A","amount":10}}')).action).toBeNull();
  });

  it("extrae una acción edit_movement con solo los cambios indicados", () => {
    const msg = 'Listo, lo paso a Comida.\n```finance-action\n{"action":"edit_movement","target":{"movement_id":"mv7","day":"2026-12-19","what":"Carrefour"},"changes":{"category":"Comida","amount":"14500"}}\n```';
    const { text, action } = splitFinanceAction(msg);
    expect(text).toBe("Listo, lo paso a Comida.");
    expect(action).toEqual({
      action: "edit_movement",
      target: { movement_id: "mv7", day: "2026-12-19", what: "Carrefour", amount: undefined },
      changes: { category: "Comida", amount: 14500 },
    });
  });

  it("descarta edit_movement sin cambios, sin identificar el movimiento o con importe inválido", () => {
    const wrap = (o: unknown) => "```finance-action\n" + JSON.stringify(o) + "\n```";
    expect(splitFinanceAction(wrap({ action: "edit_movement", target: { what: "x" }, changes: {} })).action).toBeNull();
    expect(splitFinanceAction(wrap({ action: "edit_movement", target: {}, changes: { what: "y" } })).action).toBeNull();
    expect(splitFinanceAction(wrap({ action: "edit_movement", target: { what: "x" }, changes: { amount: -5 } })).action).toBeNull();
  });

  it("descarta remove_movement si no trae nada que identifique el registro", () => {
    const wrap = (m: unknown) => "```finance-action\n" + JSON.stringify({ action: "remove_movement", movement: m }) + "\n```";
    expect(splitFinanceAction(wrap({ day: "2026-10-13" })).action).toBeNull();
    expect(splitFinanceAction(wrap({ day: "2026-10-13", amount: 0 })).action).toBeNull();
    expect(splitFinanceAction(wrap({ movement_id: "mv1" })).action).not.toBeNull();
    expect(splitFinanceAction(wrap({ what: "Cena" })).action).not.toBeNull();
    expect(splitFinanceAction(wrap({ amount: 15000 })).action).not.toBeNull();
  });
});

describe("pickMovement", () => {
  const day = [
    { id: "a", what: "Café", amount_cents: 300 },
    { id: "b", what: "Café", amount_cents: 350 },
    { id: "c", what: "Cena restaurante", amount_cents: 1800000 },
    { id: "d", what: "", amount_cents: 999 },
  ];

  it("returns the movement with that id, or an error when it is not on the day", () => {
    expect(pickMovement(day, { movement_id: "c" }, "2026-10-13").movement?.what).toBe("Cena restaurante");
    expect(pickMovement(day, { movement_id: "zzz" }, "2026-10-13").error).toContain("2026-10-13");
  });

  it("never guesses: a hint without description or amount identifies nothing", () => {
    const r = pickMovement(day, {}, "2026-10-13");
    expect(r.movement).toBeUndefined();
    expect(r.error).toContain("descripción o su importe");
  });

  it("matches by description and amount, and refuses when several match or none does", () => {
    expect(pickMovement(day, { what: "cena", amount: 18000 }, "d").movement?.id).toBe("c");
    expect(pickMovement(day, { what: "café", amount: 3.5 }, "d").movement?.id).toBe("b");
    expect(pickMovement(day, { what: "café" }, "d").error).toContain("2 movimientos");
    expect(pickMovement(day, { what: "gimnasio" }, "d").error).toContain("No se encontró");
  });

  it("does not let a description match a movement that has no description", () => {
    expect(pickMovement(day, { what: "algo" }, "d").error).toContain("No se encontró");
    expect(pickMovement(day, { amount: 9.99 }, "d").movement?.id).toBe("d");
  });
});
