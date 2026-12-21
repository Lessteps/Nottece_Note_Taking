import { describe, expect, it } from "vitest";
import { parseSeries } from "./exercisePrescription";
import { deloadWeekDue, isStalled, suggestNext } from "./exerciseProgression";

const rx = (t: string) => parseSeries(t);

describe("suggestNext (double progression)", () => {
  it("adds load and drops to the bottom of the range once every set hit the top", () => {
    const s = suggestNext([{ weight: 60, reps: 12 }, { weight: 60, reps: 12 }, { weight: 60, reps: 12 }], rx("3×8-12"));
    expect(s).toMatchObject({ weight: 62.5, reps: 8, kind: "up" });
  });

  it("keeps the load and aims for one more rep while a set is short of the top", () => {
    expect(suggestNext([{ weight: 60, reps: 12 }, { weight: 60, reps: 10 }, { weight: 60, reps: 9 }], rx("3×8-12")))
      .toMatchObject({ weight: 60, reps: 10, kind: "reps" });
  });

  it("does not add load when fewer sets than planned were done", () => {
    expect(suggestNext([{ weight: 60, reps: 12 }, { weight: 60, reps: 12 }], rx("3×8-12"))).toMatchObject({ weight: 60, kind: "reps" });
  });

  it("ignores warm-ups and judges the heaviest working load", () => {
    expect(suggestNext([{ weight: 40, reps: 5, kind: "warmup" }, { weight: 100, reps: 5 }, { weight: 100, reps: 5 }, { weight: 90, reps: 8 }], rx("2×5")))
      .toMatchObject({ weight: 102.5, reps: 5, kind: "up" });
  });

  it("uses 1 kg jumps for light dumbbells and works without a prescription", () => {
    expect(suggestNext([{ weight: 8, reps: 15 }], rx("1×12-15"))).toMatchObject({ weight: 9, reps: 12 });
    expect(suggestNext([{ weight: 50, reps: 8 }, { weight: 50, reps: 8 }], null)).toMatchObject({ weight: 52.5, reps: 8, kind: "up" });
  });

  it("bodyweight adds a rep; timed blocks and empty history get nothing", () => {
    expect(suggestNext([{ weight: 0, reps: 10 }, { weight: 0, reps: 8 }], rx("3×10"))).toMatchObject({ weight: 0, reps: 11, kind: "bodyweight" });
    expect(suggestNext([{ weight: 0, reps: 1 }], rx("20 min"))).toBeNull();
    expect(suggestNext([], rx("3×10"))).toBeNull();
  });
});

describe("deload", () => {
  it("a lift that has not beaten its best in 3 sessions is stalled", () => {
    expect(isStalled([90, 95, 94, 93, 95])).toBe(true);
    expect(isStalled([90, 95, 94, 96, 93])).toBe(false);
    expect(isStalled([95, 94, 93])).toBe(false);
  });

  it("a stalled lift gets a deload at ~90 % rounded down to a loadable weight", () => {
    const s = suggestNext([{ weight: 100, reps: 5 }, { weight: 100, reps: 4 }], parseSeries("2×5"), [110, 116, 115, 114, 116]);
    expect(s).toMatchObject({ kind: "deload", weight: 90, reps: 5 });
  });

  it("a deload week is due after 6 hard weeks in a row with none lighter", () => {
    const hard = { trainedDays: 3, volume: 10000 };
    expect(deloadWeekDue([...Array(6).fill(hard), { trainedDays: 1, volume: 0 }])).toEqual({ due: true, streak: 6 });
    expect(deloadWeekDue([...Array(5).fill(hard), { trainedDays: 0, volume: 0 }]).due).toBe(false);
    const withLight = [hard, hard, { trainedDays: 2, volume: 4000 }, hard, hard, hard, hard, { trainedDays: 0, volume: 0 }];
    expect(deloadWeekDue(withLight).due).toBe(false);
    const broken = [hard, hard, hard, { trainedDays: 1, volume: 2000 }, hard, hard, { trainedDays: 0, volume: 0 }];
    expect(deloadWeekDue(broken)).toEqual({ due: false, streak: 2 });
  });
});
