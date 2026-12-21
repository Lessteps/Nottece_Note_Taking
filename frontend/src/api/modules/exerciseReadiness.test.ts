import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, todayIso } from "../../core/dates.js";
import { ApiError } from "../../core/errors.js";
import { streakBefore } from "../../core/exerciseReminders.js";
import { AppState } from "../appState.js";
import { DAY_KEYS, exerciseApi } from "./exercise.js";
import { exerciseReadinessApi, missedSession, trainingFacts } from "./exerciseReadiness.js";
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

describe("missed sessions", () => {
  let tmp: string;
  let app: AppState;
  let ex: ReturnType<typeof exerciseApi>;
  let api: ReturnType<typeof exerciseReadinessApi>;
  // Wednesday 16 Dec 2026, 10:00. Monday and Tuesday have a session, Wednesday and Thursday do not.
  const now = new Date(2026, 11, 16, 10, 0);
  const tuesday = "2026-12-15";
  let squat = "";

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nv_missed_"));
    app = new AppState(tmp);
    ex = exerciseApi(app);
    api = exerciseReadinessApi(app);
    const press = ex.ex_save("", { day: "lunes", name: "Press" }) as { id: string };
    squat = (ex.ex_save("", { day: "martes", name: "Sentadilla" }) as { id: string }).id;
    ex.ex_mark("2026-12-14", press.id, true, 60, 8);
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it("finds yesterday's missed session and the nearest free hour today, around the calendar", () => {
    app.mgrs().schedule.addEvent(now, { title: "Clase", start: "11:00", duration_min: 300 });
    expect(missedSession(app, now)).toEqual({
      missed: { date: tuesday, day: "martes", names: ["Sentadilla"] },
      slot: { date: "2026-12-16", start: "16:00" },
    });
  });

  it("moving it makes yesterday a rest day (the streak survives) and puts the session today", () => {
    api.ex_reschedule(tuesday, "2026-12-16", "16:00");
    expect(missedSession(app, now)).toBeNull();
    const [tue, wed] = ex.ex_days(tuesday, "2026-12-16") as Array<{ exercises: Array<{ id: string }>; moved_from: string | null; moved_to: string | null }>;
    expect(tue).toMatchObject({ exercises: [], moved_to: "2026-12-16" });
    expect(wed).toMatchObject({ moved_from: tuesday });
    expect(wed!.exercises.map((e) => e.id)).toEqual([squat]);
    ex.ex_mark("2026-12-16", squat, true, 100, 5);
    expect(app.mgrs().exercise.dayPct(new Date(2026, 11, 16))).toBe(1);
    // Monday trained, Tuesday moved away (no longer due), Wednesday trained: a streak of 2.
    expect(streakBefore(app.mgrs().exercise, new Date(2026, 11, 17))).toBe(2);
    const cal = app.mgrs().schedule.day(new Date(2026, 11, 16)).find((o) => o.id === "exercise_2026-12-16");
    expect(cal).toMatchObject({ title: "Ejercicio (sesión movida)", start: "16:00", duration_min: 60 });
    const file = path.join(tmp, ".notevault", "ejercicio", "reprogramadas.json");
    expect(JSON.parse(fs.readFileSync(file, "utf-8"))).toEqual({ moves: [{ from: tuesday, to: "2026-12-16", start: "16:00" }] });
    expect(api.ex_reschedule_undo(tuesday)).toBe(true);
    expect((ex.ex_days(tuesday, tuesday) as Array<{ exercises: unknown[] }>)[0]!.exercises).toHaveLength(1);
  });

  it("offers nothing to someone who has not trained lately, nor for a day without session", () => {
    const fresh = fs.mkdtempSync(path.join(os.tmpdir(), "nv_missed_"));
    try {
      const a2 = new AppState(fresh);
      exerciseApi(a2).ex_save("", { day: "martes", name: "Sentadilla" });
      expect(missedSession(a2, now)).toBeNull();
    } finally {
      fs.rmSync(fresh, { recursive: true, force: true });
    }
    expect(() => api.ex_reschedule("2026-12-16", "2026-12-17", null)).toThrow("Ese día no tenía sesión que mover.");
    expect(() => api.ex_reschedule(tuesday, tuesday, null)).toThrow(ApiError);
    expect(() => api.ex_reschedule(tuesday, "2026-12-17", "25:00")).toThrow("Hora inválida.");
  });
});

describe("training facts for insights", () => {
  let tmp: string;
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it("marks record days with a running best per movement, with that morning's sleep and the day before's protein", () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nv_facts_"));
    const app = new AppState(tmp);
    const ex = exerciseApi(app);
    const api = exerciseReadinessApi(app);
    const squat = (ex.ex_save("", { day: "lunes", name: "Sentadilla" }) as { id: string }).id;
    const log = (date: string, weight: number) => ex.ex_mark(date, squat, true, 0, 0, "", [{ weight, reps: 5 }]);
    log("2026-12-01", 100);
    log("2026-12-03", 105);
    log("2026-12-05", 100);
    api.ex_checkin_save("2026-12-03", { sleep_h: 8, energy: 4, soreness: 1 });
    app.mgrs().nutrition.addMealItem("2026-12-02", "cena", { name: "Pollo", calories: 600, protein: 150 });
    expect(trainingFacts(app, new Date(2026, 11, 10))).toEqual([
      { date: "2026-12-01", record: false, sleep_h: null, protein: null },
      { date: "2026-12-03", record: true, sleep_h: 8, protein: 150 },
      { date: "2026-12-05", record: false, sleep_h: null, protein: null },
    ]);
  });
});

describe("without Alimentación installed", () => {
  let tmp: string;
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it("the adaptive day still works from the check-in, the calendar and training, and says food is out", () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nv_nonutri_"));
    const app = new AppState(tmp);
    app.setNutritionProvider(null);
    const ex = exerciseApi(app);
    const api = exerciseReadinessApi(app);
    const day = new Date(2026, 11, 16);
    const date = todayIso(day);
    ex.ex_save("", { day: DAY_KEYS[weekday(day)]!, name: "Sentadilla", series_reps: "5x5" });
    const r = api.ex_checkin_save(date, { sleep_h: 4.5, energy: 2, soreness: 3 });
    expect(r).toMatchObject({ plan: "reduced", sources: { nutrition: false }, inputs: { nutrition: null } });
    expect(r.readiness.advice).toBe("Dormiste 4,5 h y tienes poca energía: hoy haz solo las series principales, sin las accesorias.");
    app.mgrs().schedule.addEvent(day, { title: "Entrega del proyecto", start: "09:00" });
    expect(api.ex_readiness(date).plan).toBe("express");
    expect(api.ex_insights()).toMatchObject({ sources: { nutrition: false }, missing: { protein: 0 } });
  });
});
