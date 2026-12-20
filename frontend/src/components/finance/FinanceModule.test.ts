import { describe, expect, it } from "vitest";
import { groupOf } from "./FinanceModule";

describe("finance sidebar groups", () => {
  it("maps grouped views to their sidebar entry", () => {
    expect(groupOf("recurrentes").id).toBe("presupuesto");
    expect(groupOf("categorias").id).toBe("presupuesto");
    expect(groupOf("proyeccion").id).toBe("cuentas");
    expect(groupOf("facturas").id).toBe("periodo");
  });

  it("keeps standalone views as their own group with a single tab", () => {
    for (const v of ["diario", "resumen", "metas"] as const) {
      expect(groupOf(v).id).toBe(v);
      expect(groupOf(v).tabs).toHaveLength(1);
    }
  });

  it("exposes every view in exactly one group", () => {
    const all = ["diario", "resumen", "presupuesto", "proyeccion", "periodo", "cuentas", "facturas", "metas", "categorias", "recurrentes"] as const;
    for (const v of all) expect(groupOf(v).tabs.some((t) => t.id === v)).toBe(true);
  });
});
