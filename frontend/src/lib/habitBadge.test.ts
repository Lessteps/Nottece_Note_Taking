import { describe, expect, it } from "vitest";
import { habitsTodayBadge } from "./habitBadge";
import type { HabitDayLog } from "./types";

const log = (date: string, active: string[], done: string[]): HabitDayLog => ({
  date, active, completed: Object.fromEntries(done.map((id) => [id, true])), subtasks: {}, notes: "", journal: "",
});

describe("habitsTodayBadge", () => {
  it("counts only the habits scheduled today, like the overview", () => {
    // 15 habits exist, 14 are due today; one done habit is not scheduled today and must not count
    expect(habitsTodayBadge(log("2026-12-15", Array.from({ length: 14 }, (_, i) => `h${i}`), ["h0", "h1", "off"]), "2026-12-15")).toBe("2/14");
  });

  it("gives no count when the loaded day is not today or nothing is loaded", () => {
    expect(habitsTodayBadge(log("2026-12-14", ["h0"], ["h0"]), "2026-12-15")).toBeNull();
    expect(habitsTodayBadge(null, "2026-12-15")).toBeNull();
  });

  it("gives no count when nothing is scheduled today", () => {
    expect(habitsTodayBadge(log("2026-12-15", [], []), "2026-12-15")).toBeNull();
  });
});
