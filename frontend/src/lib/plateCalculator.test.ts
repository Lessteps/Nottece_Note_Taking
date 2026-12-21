import { describe, expect, it } from "vitest";
import { platesFor } from "./plateCalculator";

describe("platesFor", () => {
  it("loads the heaviest plates first, per side", () => {
    expect(platesFor(100)).toEqual({ perSide: [25, 15], total: 100, exact: true });
    expect(platesFor(142.5)).toEqual({ perSide: [25, 25, 10, 1.25], total: 142.5, exact: true });
    expect(platesFor(60, 15)).toEqual({ perSide: [20, 2.5], total: 60, exact: true });
  });

  it("the bar alone, and the closest lower load when the target cannot be matched", () => {
    expect(platesFor(20)).toEqual({ perSide: [], total: 20, exact: true });
    expect(platesFor(15)).toEqual({ perSide: [], total: 20, exact: false });
    expect(platesFor(101)).toEqual({ perSide: [25, 15], total: 100, exact: false });
  });

  it("works with a custom plate set", () => {
    expect(platesFor(70, 20, [20, 10, 5])).toEqual({ perSide: [20, 5], total: 70, exact: true });
  });
});
