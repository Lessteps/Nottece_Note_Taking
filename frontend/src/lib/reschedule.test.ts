import { describe, expect, it } from "vitest";
import { freeSlot } from "./reschedule";

describe("freeSlot", () => {
  it("returns the first free hour around timed items, ignoring all-day ones", () => {
    expect(freeSlot([])).toBe("07:00");
    expect(freeSlot([{ start: "07:00", duration_min: 120 }, { start: null, duration_min: null }])).toBe("09:00");
    expect(freeSlot([{ start: "07:00", duration_min: 90 }, { start: "09:00", duration_min: null }])).toBe("10:00");
  });

  it("starts from the given time rounded up to the half hour and gives up past the end", () => {
    expect(freeSlot([], { from: "17:10" })).toBe("17:30");
    expect(freeSlot([], { from: "21:10" })).toBeNull();
    expect(freeSlot([{ start: "18:00", duration_min: 240 }], { from: "18:00" })).toBeNull();
  });
});
