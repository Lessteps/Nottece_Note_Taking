import { describe, expect, it } from "vitest";
import { parseSeries } from "./exercisePrescription";
import { suggestNext } from "./exerciseProgression";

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
