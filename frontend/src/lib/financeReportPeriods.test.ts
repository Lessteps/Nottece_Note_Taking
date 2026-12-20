import { describe, expect, it } from "vitest";
import { precedingRange, reportPresets, shiftMonths } from "./financeReportPeriods";

describe("financeReportPeriods", () => {
  it("shifts by months and clamps to the end of a shorter month", () => {
    expect(shiftMonths("2026-03-31", 1)).toBe("2026-02-28");
    expect(shiftMonths("2026-01-15", 1)).toBe("2025-12-15");
    expect(shiftMonths("2026-05-20", 12)).toBe("2025-05-20");
  });

  it("builds the range right before another, with the same length", () => {
    expect(precedingRange({ from: "2026-03-01", to: "2026-03-10" })).toEqual({ from: "2026-02-19", to: "2026-02-28" });
    expect(precedingRange({ from: "2026-03-10", to: "2026-03-01" })).toBeNull();
    expect(precedingRange({ from: "nope", to: "2026-03-01" })).toBeNull();
  });

  it("offers to-date presets compared with the equivalent slice of the previous period", () => {
    const byId = Object.fromEntries(reportPresets("2026-05-20").map((p) => [p.id, p]));

    expect(byId["month"]).toMatchObject({
      period: { from: "2026-05-01", to: "2026-05-20" },
      previous: { from: "2026-04-01", to: "2026-04-20" },
    });
    expect(byId["quarter"]).toMatchObject({
      period: { from: "2026-04-01", to: "2026-05-20" },
      previous: { from: "2026-01-01", to: "2026-02-20" },
    });
    expect(byId["year"]).toMatchObject({
      period: { from: "2026-01-01", to: "2026-05-20" },
      previous: { from: "2025-01-01", to: "2025-05-20" },
    });
    expect(byId["last-month"]).toMatchObject({
      period: { from: "2026-04-01", to: "2026-04-30" },
      previous: { from: "2026-03-01", to: "2026-03-31" },
    });
    expect(byId["last-90"]!.period).toEqual({ from: "2026-02-20", to: "2026-05-20" });
    expect(byId["last-90"]!.previous).toEqual({ from: "2025-11-22", to: "2026-02-19" });
  });
});
