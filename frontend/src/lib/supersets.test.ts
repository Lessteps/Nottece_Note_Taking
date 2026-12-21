import { describe, expect, it } from "vitest";
import { blockLabel, exerciseBlocks } from "./supersets";

describe("supersets", () => {
  it("groups exercises sharing a letter at the first one's place, and ignores a lone letter", () => {
    const ex = [
      { id: "squat" },
      { id: "curl", superset: "A" },
      { id: "dips", superset: "B" },
      { id: "pushdown", superset: "A" },
      { id: "plank", superset: "C" },
    ];
    const blocks = exerciseBlocks(ex);
    expect(blocks.map((b) => [b.letter, b.items.map((i) => i.id)])).toEqual([
      [null, ["squat"]],
      ["A", ["curl", "pushdown"]],
      [null, ["dips"]],
      [null, ["plank"]],
    ]);
    expect(blockLabel(blocks[1]!)).toBe("Superserie A");
    expect(blockLabel({ letter: "B", items: [1, 2, 3] })).toBe("Circuito B");
  });
});
