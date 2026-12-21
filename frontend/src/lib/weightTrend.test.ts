import { describe, expect, it } from "vitest";
import { movingAverage, weeklyTrendChange } from "./weightTrend";

describe("weight trend", () => {
  it("averages the weigh-ins of the last 7 days, by date not by count", () => {
    const h = [
      { date: "2026-10-01", weight: 80 },
      { date: "2026-10-03", weight: 81 },
      { date: "2026-10-07", weight: 79 },
      { date: "2026-10-08", weight: 78 }, // 10-01 falls out of the window
    ];
    expect(movingAverage(h)).toEqual([80, 80.5, 80, 79.3]);
  });

  it("reports how the trend moved over the last week", () => {
    const h = [
      { date: "2026-10-01", weight: 80 },
      { date: "2026-10-08", weight: 79 },
    ];
    expect(weeklyTrendChange(h)).toBe(-1);
    expect(weeklyTrendChange([{ date: "2026-10-01", weight: 80 }, { date: "2026-10-03", weight: 79 }])).toBeNull();
  });
});
