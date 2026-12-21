import { describe, expect, it } from "vitest";
import { formatRest, formatSeries, parseRest, parseSeries } from "./exercisePrescription";

describe("parseSeries", () => {
  it("reads sets × reps in every way the module has seen", () => {
    expect(parseSeries("4x10")).toEqual({ sets: 4, repsMin: 10, repsMax: 10, minutes: null });
    expect(parseSeries("4 × 8-12")).toEqual({ sets: 4, repsMin: 8, repsMax: 12, minutes: null });
    expect(parseSeries("5*5")).toMatchObject({ sets: 5, repsMin: 5 });
    expect(parseSeries("3 series de 10")).toMatchObject({ sets: 3, repsMin: 10, repsMax: 10 });
    expect(parseSeries("5 series")).toMatchObject({ sets: 5, repsMin: null });
    expect(parseSeries("4")).toMatchObject({ sets: 4, repsMin: null });
  });

  it("a timed block is one set with its minutes, not thirty sets", () => {
    expect(parseSeries("20-30 min")).toEqual({ sets: 1, repsMin: null, repsMax: null, minutes: 30 });
  });

  it("says when it cannot read the text", () => {
    expect(parseSeries("")).toBeNull();
    expect(parseSeries("AMRAP")).toBeNull();
    expect(parseSeries("al fallo")).toBeNull();
    expect(parseSeries("50x10")).toBeNull();
  });
});

describe("parseRest", () => {
  it("reads seconds, minutes, clocks and ranges at their upper bound", () => {
    expect(parseRest("90")).toBe(90);
    expect(parseRest("90 s")).toBe(90);
    expect(parseRest("45 seg")).toBe(45);
    expect(parseRest("1:30")).toBe(90);
    expect(parseRest("2 min")).toBe(120);
    expect(parseRest("2m")).toBe(120);
    expect(parseRest("1.5m")).toBe(90);
    expect(parseRest("60-90s")).toBe(90);
    expect(parseRest("90-120")).toBe(120);
  });

  it("a range in minutes is minutes, not seconds", () => {
    expect(parseRest("2-3 min")).toBe(180);
  });

  it("returns null for what it cannot read", () => {
    expect(parseRest("")).toBeNull();
    expect(parseRest("cuando puedas")).toBeNull();
    expect(parseRest("noventa")).toBeNull();
  });
});

describe("format", () => {
  it("writes back text that reads the same", () => {
    expect(formatSeries(4, 8, 12)).toBe("4×8-12");
    expect(formatSeries(4, 10, 10)).toBe("4×10");
    expect(formatSeries(5, null, null)).toBe("5");
    expect(formatRest(90)).toBe("1:30");
    expect(formatRest(120)).toBe("2 min");
    expect(formatRest(45)).toBe("45 s");
    for (const [s, a, b] of [[4, 8, 12], [3, 10, 10]] as const) expect(parseSeries(formatSeries(s, a, b))).toMatchObject({ sets: s, repsMin: a, repsMax: b });
    for (const secs of [45, 90, 120, 150]) expect(parseRest(formatRest(secs))).toBe(secs);
  });
});
