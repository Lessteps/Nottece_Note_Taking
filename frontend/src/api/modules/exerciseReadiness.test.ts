import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, todayIso } from "../../core/dates.js";
import { ApiError } from "../../core/errors.js";
import { AppState } from "../appState.js";
import { DAY_KEYS, exerciseApi } from "./exercise.js";
import { exerciseReadinessApi } from "./exerciseReadiness.js";
import { weekday } from "../../core/dates.js";

describe("exercise readiness API", () => {
  let tmp: string;
  let app: AppState;
  let ex: ReturnType<typeof exerciseApi>;
  let api: ReturnType<typeof exerciseReadinessApi>;
  const day = new Date(2026, 11, 16); // a Wednesday
  const date = todayIso(day);

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nv_ready_"));
    app = new AppState(tmp);
    ex = exerciseApi(app);
    api = exerciseReadinessApi(app);
    const key = DAY_KEYS[weekday(day)]!;
    for (const [name, series] of [["Sentadilla", "5x5"], ["Press banca", "4x8"], ["Remo", "3x10"], ["Curl", "3x12"]]) {
      ex.ex_save("", { day: key, name, series_reps: series });
    }
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it("without a check-in or data, the full session with the day's exercises", () => {
    const r = api.ex_readiness(date);
    expect(r).toMatchObject({ date, checkin: null, plan: "full", suggested_plan: "full" });
    expect(r.adapted.map((a) => a.sets)).toEqual([5, 4, 3, 3]);
  });

  it("saves the check-in in the vault and adapts the day to it and to yesterday's food", () => {
    const n = app.mgrs().nutrition;
    n.saveSettings({ ...n.settings(), protein_g: 150, calories: 2200 });
    n.addMealItem(addDays(day, -1), "almuerzo", { name: "Pollo", calories: 1900, protein: 60 });
    const r = api.ex_checkin_save(date, { sleep_h: "5", energy: 2, soreness: 2 });
    expect(r.checkin).toEqual({ sleep_h: 5, energy: 2, soreness: 2 });
    expect(r.plan).toBe("reduced");
    expect(r.readiness.advice).toContain("ayer comiste 60 g de proteína (tu meta es 150)");
    expect(r.adapted.map((a) => (a.skip ? "-" : a.sets))).toEqual([4, 3, 2, "-"]);
    const file = path.join(tmp, ".notevault", "ejercicio", "checkin", "2026.json");
    expect(JSON.parse(fs.readFileSync(file, "utf-8")).days[date]).toEqual({ sleep_h: 5, energy: 2, soreness: 2 });
  });

  it("an exam on today's calendar proposes the express circuit", () => {
    app.mgrs().schedule.addEvent(day, { title: "Examen de Cálculo", start: "10:00", duration_min: 120 });
    const r = api.ex_readiness(date);
    expect(r.plan).toBe("express");
    expect(r.inputs.calendar.events).toEqual([{ title: "Examen de Cálculo", start: "10:00" }]);
    expect(r.adapted.map((a) => a.sets)).toEqual([2, 2, 2, 2]);
  });

  it("a chosen plan overrides the suggestion and keeps the check-in", () => {
    api.ex_checkin_save(date, { sleep_h: 8, energy: 3, soreness: 1 });
    const r = api.ex_checkin_save(date, { plan: "express" });
    expect(r).toMatchObject({ plan: "express", suggested_plan: "full", checkin: { sleep_h: 8, plan: "express" } });
  });

  it("rejects an incomplete check-in", () => {
    expect(() => api.ex_checkin_save(date, { sleep_h: 7, energy: 9, soreness: 1 })).toThrow(ApiError);
    expect(() => api.ex_checkin_save(date, { energy: 3, soreness: 1 })).toThrow("Anota horas de sueño");
  });
});
