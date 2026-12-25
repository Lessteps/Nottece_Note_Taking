import { describe, expect, it } from "vitest";
import { ISSUE_TYPES } from "../core/vaultFormat";
import { PROJECT_KINDS, projectKind, stepDates } from "./projectKinds";
import { ruleProblem, ruleText } from "./projectRules";

describe("project templates", () => {
  it("offers a blank one and one per kind of team", () => {
    expect(PROJECT_KINDS.map((k) => k.id)).toEqual(["software", "marketing", "diseno", "clientes", "clases", "evento", "personal", "blanco"]);
    expect(projectKind("nada")).toBeUndefined();
  });

  it("each one can be stored as it is", () => {
    for (const k of PROJECT_KINDS) {
      expect(new Set(k.columns).size, k.id).toBe(k.columns.length);
      expect(k.columns.length, k.id).toBeGreaterThan(2);
      expect(k.columns.join("|"), k.id).not.toContain(",");
      expect([0, 1, 2, 4], k.id).toContain(k.cycleWeeks);
      for (const t of k.tasks) expect(t.title.length, t.title).toBeLessThan(200);
    }
    const blank = projectKind("blanco")!;
    expect([blank.tasks, blank.types, blank.fields, blank.rules]).toEqual([[], [], [], []]);
  });

  it("each one but the blank brings types, fields and rules that work with its columns", () => {
    for (const k of PROJECT_KINDS.filter((x) => x.id !== "blanco")) {
      expect(k.tasks.length * k.types.length * k.fields.length * k.rules.length, k.id).toBeGreaterThan(0);
      for (const t of k.types) expect(ISSUE_TYPES, k.id).not.toContain(t.name);
      for (const f of k.fields) expect(f.kind === "list", `${k.id} ${f.name}`).toBe(f.options.length > 0);
      const world = { columns: k.columns, types: [...ISSUE_TYPES, ...k.types.map((t) => t.name)], people: [] };
      for (const r of k.rules) expect(ruleProblem(r, world), `${k.id} ${ruleText(r, "épica")}`).toBe("");
    }
  });

  it("the first tasks are counted back from the delivery, and none falls in the past", () => {
    const kind = { ...projectKind("evento")!, tasks: [{ title: "a", before: 30 }, { title: "b", before: 7 }, { title: "c" }] };
    expect(stepDates(kind, "2027-01-31", "2027-01-10")).toEqual(["2027-01-10", "2027-01-24", ""]);
    expect(stepDates(kind, "", "2027-01-10")).toEqual(["", "", ""]);
    expect(stepDates(kind, "2027-01-01", "2027-01-10")).toEqual(["", "", ""]);
  });

  it("a rule is told as a person says it", () => {
    expect(ruleText({ when: "overdue", of: "", then: "priority", to: "+1" }, "submeta")).toBe("Si una tarea vence, sube su prioridad");
    expect(ruleText({ when: "group", of: "", then: "status", to: "Hecho" }, "épica")).toBe("Al terminar todo lo de una épica, pasa a «Hecho»");
    expect(ruleText({ when: "created", of: "Error", then: "label", to: "por revisar" }, "épica")).toBe("Al crear «Error», lleva la etiqueta «por revisar»");
  });
});
