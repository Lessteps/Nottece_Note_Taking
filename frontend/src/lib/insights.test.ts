import { describe, expect, it } from "vitest";
import { findInsights, type TrainingDayFact } from "./insights";

const day = (i: number, record: boolean, sleep_h: number | null, protein: number | null): TrainingDayFact => ({
  date: `2026-11-${String(i + 1).padStart(2, "0")}`,
  record,
  sleep_h,
  protein,
});

describe("findInsights", () => {
  it("finds the sleep and protein that come with your records and says it in one sentence", () => {
    const facts = [
      day(0, true, 8, 160), day(1, true, 7.5, 150), day(2, true, 7, 145), day(3, true, 7, 150),
      day(4, false, 6, 90), day(5, false, 5, 100), day(6, false, 6.5, 80), day(7, true, 8, 170),
      day(8, false, 5.5, 120), day(9, false, 6, 130),
    ];
    const r = findInsights(facts);
    expect(r.headline).toBe("Tus récords llegan cuando duermes 7 h o más y comes 140 g de proteína o más el día antes.");
    expect(r.insights[0]).toMatchObject({ factor: "sleep", threshold: 7, above: { days: 5, records: 5 }, below: { days: 5, records: 0 } });
    expect(r.insights[0]!.text).toBe(
      "Tus récords llegan cuando duermes 7 h o más: récord en 5 de 5 entrenamientos (100 %), frente a 0 de 5 (0 %) el resto.",
    );
    expect(r.missing).toEqual({ sleep: 0, protein: 0 });
  });

  it("says nothing without enough days, and tells how many are missing", () => {
    const r = findInsights([day(0, true, 8, null), day(1, false, 6, null), day(2, true, 7, null)]);
    expect(r).toEqual({ insights: [], headline: null, missing: { sleep: 5, protein: 8 } });
  });

  it("says nothing when records do not depend on the factor", () => {
    const facts = Array.from({ length: 10 }, (_, i) => day(i, i % 2 === 0, i % 2 === 0 ? 6 + (i % 4) : 6 + ((i + 1) % 4), null));
    expect(findInsights(facts).insights.filter((x) => x.factor === "sleep")).toEqual([]);
  });
});
