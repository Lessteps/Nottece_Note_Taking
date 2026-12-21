import { describe, expect, it } from "vitest";
import { bestSet, cardioTotals, e1rm, entrySets, formatPace, paceSecPerKm, rirOf, sanitizeSets, setsVolume, summarizeSets } from "./exerciseSets";

describe("exerciseSets", () => {
  it("keeps well-formed sets, clamps numbers, drops empty ones and normal kinds", () => {
    expect(sanitizeSets([
      { weight: 60, reps: 10 },
      { weight: "62,5", reps: "8.9", kind: "failure" },
      { weight: 0, reps: 0 },
      { weight: -5, reps: 12, kind: "warmup" },
      { weight: 9999, reps: 1, kind: "normal" },
      { weight: 40, reps: 10, kind: "bogus" },
      "x",
    ])).toEqual([
      { weight: 60, reps: 10 },
      { weight: 62.5, reps: 8, kind: "failure" },
      { weight: 0, reps: 12, kind: "warmup" },
      { weight: 2000, reps: 1 },
      { weight: 40, reps: 10 },
    ]);
    expect(sanitizeSets(Array.from({ length: 50 }, () => ({ weight: 1, reps: 1 })))).toHaveLength(30);
    expect(sanitizeSets("nope")).toEqual([]);
  });

  it("reads an entry from before sets existed as a single set", () => {
    expect(entrySets({ weight: 60, reps: 5 })).toEqual([{ weight: 60, reps: 5 }]);
    expect(entrySets({ weight: 0, reps: 0 })).toEqual([]);
    expect(entrySets({ weight: 60, reps: 5, sets: [{ weight: 50, reps: 10 }, { weight: 55, reps: 8 }] }))
      .toEqual([{ weight: 50, reps: 10 }, { weight: 55, reps: 8 }]);
    expect(entrySets(null)).toEqual([]);
  });

  it("adds up the volume of every working set, not just one, and leaves warm-ups out", () => {
    const sets = [{ weight: 20, reps: 10, kind: "warmup" as const }, ...Array.from({ length: 4 }, () => ({ weight: 60, reps: 10 }))];
    expect(setsVolume(sets)).toBe(2400);
    expect(setsVolume([{ weight: 0, reps: 12 }, { weight: 0, reps: 10 }])).toBe(22);
  });

  it("picks the set with the highest estimated 1RM, ignoring warm-ups, and summarises with it", () => {
    const sets = [{ weight: 100, reps: 3, kind: "warmup" as const }, { weight: 60, reps: 10 }, { weight: 70, reps: 5 }];
    // 70×5 ≈ 81.7 kg 1RM beats 60×10 = 80; the 100×3 warm-up does not count.
    expect(bestSet(sets)).toEqual({ weight: 70, reps: 5 });
    expect(summarizeSets(sets)).toEqual({ weight: 70, reps: 5 });
    expect(bestSet([{ weight: 0, reps: 8 }, { weight: 0, reps: 12 }])).toEqual({ weight: 0, reps: 12 });
    expect(summarizeSets([])).toEqual({ weight: 0, reps: 0 });
    expect(e1rm(60, 10)).toBeCloseTo(80);
    expect(e1rm(0, 10)).toBeNull();
  });

  it("keeps RPE in half steps between 6 and 10 and derives RIR", () => {
    expect(sanitizeSets([
      { weight: 100, reps: 5, rpe: 8 },
      { weight: 100, reps: 5, rpe: "8,7" },
      { weight: 100, reps: 5, rpe: 11 },
      { weight: 100, reps: 5, rpe: "" },
    ])).toEqual([
      { weight: 100, reps: 5, rpe: 8 },
      { weight: 100, reps: 5, rpe: 8.5 },
      { weight: 100, reps: 5 },
      { weight: 100, reps: 5 },
    ]);
    expect(rirOf(8)).toBe(2);
    expect(rirOf(10)).toBe(0);
  });

  it("keeps cardio bouts with time and distance, computes the pace, and adds nothing to kg volume", () => {
    const sets = sanitizeSets([{ weight: 0, reps: 0, duration_sec: 1560, distance_km: 5 }, { duration_sec: 600 }]);
    expect(sets).toEqual([{ weight: 0, reps: 0, duration_sec: 1560, distance_km: 5 }, { weight: 0, reps: 0, duration_sec: 600 }]);
    expect(formatPace(paceSecPerKm(sets[0]!)!)).toBe("5:12 /km");
    expect(paceSecPerKm(sets[1]!)).toBeNull();
    expect(cardioTotals(sets)).toEqual({ duration_sec: 2160, distance_km: 5 });
    expect(setsVolume(sets)).toBe(0);
  });
});
