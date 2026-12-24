// Undoing the card that created a file, once something else was written in it.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { todayIso } from "../../core/dates.js";
import { AppConfig } from "../appConfig.js";
import { AppState } from "../appState.js";
import { buildRegistry } from "../registry.js";

let dir = "";
let app: AppState;
let api: any;
let n = 0;
const today = todayIso();
const card = (fence: string, body: unknown) => ({ key: `r${n++}`, fence: `${fence}-action`, body: JSON.stringify(body) });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nv-undo-new-"));
  vi.spyOn(AppConfig, "get_chat_access").mockReturnValue(new Proxy({}, { get: () => true })); // everything is allowed
  vi.spyOn(AppConfig, "get_chat_actions_file").mockReturnValue(join(dir, ".journal", "j.json"));
  app = new AppState(dir);
  api = buildRegistry(app);
  for (const s of app.skills()) s.context();
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe("the history of a task", () => {
  it("forgets what was undone, and keeps what came after without getting in the way", () => {
    const p = api.projects_create({ name: "Web" });
    const [a, b] = ["Portada", "Menú"].map((title) => api.projects_issue_create(p.id, { title }));
    const change = card("proyectos", { action: "update_issue", project: p.id, issue: a.key, changes: { priority: 4 } });
    api.chat_action_apply(change);
    api.projects_issue_update(p.id, b.id, { priority: 1 });
    expect(api.chat_action_undo(change)).toMatchObject({ state: "undone" });
    const told = (id: string) => api.projects_issue_activity(p.id, id).history.map((h: any) => h.field);
    expect([told(a.id), told(b.id)]).toEqual([["created"], ["created", "priority"]]);
  });
});

describe("values that are not what they look like", () => {
  const preview = (fence: string, body: unknown) => api.chat_actions_preview([card(fence, body)])[0];
  it("does not take the names of the language for a type or a date", () => {
    expect(preview("finance", { action: "add_movement", movement: { type: "constructor", amount: 1 } })).toMatchObject({ state: "blocked", error: "El tipo «constructor» no existe." });
    expect(preview("tareas", { action: "create_task", name: "a", due: "constructor" })).toMatchObject({ state: "blocked", error: "No se entiende la fecha «constructor»." });
  });
  it("does not take a short name for a longer one", () => {
    api.chat_action_apply(card("tareas", { action: "create_task", name: "Pagar" }));
    api.chat_action_apply(card("tareas", { action: "create_task", name: "Llamar al banco" }));
    const done = (task: string) => preview("tareas", { action: "complete_task", task });
    expect(done("Pagar gastos de la casa").state).toBe("blocked");
    expect(done("Llamar al banco hoy").state).toBe("ready");
    expect(done("banco").state).toBe("ready");
  });
});

describe("undo of the card that created a file", () => {
  it("takes the water back after a meal was added, and applying it again adds it once", () => {
    const water = card("nutrition", { action: "set_water", add_ml: 500 });
    api.chat_action_apply(water);
    api.chat_action_apply(card("nutrition", { action: "add_meal_item", meal: "cena", item: { name: "Pan", calories: 100 } }));
    api.chat_action_undo(water);
    const day = () => app.mgrs().nutrition.daySummary(today).totals;
    expect(day().water_ml).toBe(0);
    expect(day().calories).toBe(100);
    api.chat_action_apply(water);
    expect(day().water_ml).toBe(500);
  });
  it("takes an exercise mark back after another was made", () => {
    const day = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"][(new Date().getDay() + 6) % 7]!;
    api.ex_save("", { day, name: "A" });
    api.ex_save("", { day, name: "B" });
    const done = card("coach", { action: "log_exercise", exercise_name: "A", weight: 60 });
    api.chat_action_apply(done);
    api.ex_mark(today, `${day}_b`, true, 1, 1);
    api.chat_action_undo(done);
    const marks = app.mgrs().exercise.day(today);
    expect(Object.keys(marks)).toEqual([`${day}_b`]);
  });
  it("takes a weight back after a measurement was added, and keeps the profile", () => {
    const weight = card("coach", { action: "record_weight", weight: 76, date: today });
    api.chat_action_apply(weight);
    api.ex_weight_add("2026-01-02", 80);
    api.chat_action_undo(weight);
    const profile = JSON.stringify(api.ex_profile());
    expect(profile).toContain("80");
    expect(profile).not.toContain("76");
    expect(profile).toContain('"goal":"salud"');
    expect(profile).toContain('"reminders":true');
  });
  it("takes a meal back after the water of that day was changed by hand", () => {
    const meal = card("nutrition", { action: "add_meal_item", meal: "cena", item: { name: "Pan", calories: 100 } });
    api.chat_action_apply(meal);
    api.nutri_water_set(today, 700);
    api.chat_action_undo(meal);
    expect(app.mgrs().nutrition.daySummary(today).totals).toMatchObject({ calories: 0, water_ml: 700 });
  });
  it("takes a weight back after the rest of the profile was written", () => {
    const weight = card("coach", { action: "record_weight", weight: 76, date: today });
    api.chat_action_apply(weight);
    api.ex_profile_save({ goal: "fuerza", health_limitations: "rodilla" });
    api.chat_action_undo(weight);
    const profile = JSON.stringify(api.ex_profile());
    expect(profile).toContain("rodilla");
    expect(profile).toContain('"goal":"fuerza"');
    expect(profile).not.toContain("76");
  });
  it("refuses to undo the first of two budgets", () => {
    const first = card("finance", { action: "set_budget", budget: 100 });
    const second = card("finance", { action: "set_budget", budget: 200 });
    api.chat_action_apply(first);
    api.chat_action_apply(second);
    expect(() => api.chat_action_undo(first)).toThrow(/Lo cambiaste después/);
    expect(app.mgrs().finances.budgetMonth()).toBe(20000);
    api.chat_action_undo(second);
    api.chat_action_undo(first);
    expect(app.mgrs().finances.budgetMonth()).toBe(0);
  });
});
