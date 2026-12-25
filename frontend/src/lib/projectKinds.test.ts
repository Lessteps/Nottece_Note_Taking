import { describe, expect, it } from "vitest";
import { PROJECT_KINDS, projectKind } from "./projectKinds";

describe("project templates", () => {
  it("offers a blank one and one per kind of team", () => {
    expect(PROJECT_KINDS.map((k) => k.id)).toEqual(["blanco", "software", "marketing", "clases", "evento", "clientes"]);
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
    expect(projectKind("blanco")!.tasks).toEqual([]);
  });
});
