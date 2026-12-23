// The app without the Habits module: nothing that uses habits breaks, and nothing changes or drops them.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { todayIso, weekday } from "../core/dates";
import { WEEKDAY_KEYS } from "../core/vaultFormat";
import { AppConfig } from "./appConfig";
import { habitsProvider } from "./habitsProvider";
import { modulesWithData, trashModuleData } from "./moduleData";
import { getAppState, getRegistry, initRegistry, setRuntimeHabits } from "./registry";

let vault: string;
const today = todayIso();
const call = (name: string, ...args: unknown[]): any => getRegistry()[name]!(...args);
const at = (rel: string) => path.join(vault, ".notevault", rel);
const files = (dir: string): string[] => fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile()).map((f) => { const file = path.join(f.parentPath, f.name); return `${path.relative(dir, file)}\n${fs.readFileSync(file, "utf8")}`; }).sort();
const occurrences = () => Object.values(call("cal_range", today, today)).flat() as { id: string; source: string; start: string | null }[];
const exercise = (name = "Sentadilla") => call("ex_save", "", { name, day: WEEKDAY_KEYS[weekday(new Date())] }).id as string;

beforeEach(() => {
  vault = fs.mkdtempSync(path.join(os.tmpdir(), "nv-habits-boundary-"));
  vi.spyOn(AppConfig, "get_active_vault").mockReturnValue(vault);
  initRegistry(vault);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(vault, { recursive: true, force: true });
});

it("removes the habits everywhere and brings them back untouched", () => {
  const { id } = call("habits_add", { name: "Meditar", time: "07:30", in_calendar: true });
  call("habits_set_done", today, id, true);
  const before = files(at("habits"));
  const calendar = occurrences();
  expect(calendar.some((o) => o.source === "habit")).toBe(true);
  expect(call("app_info").habits_available).toBe(true);

  setRuntimeHabits(null);
  expect(call("app_info").habits_available).toBe(false);
  expect(Object.keys(getRegistry()).filter((name) => name.startsWith("habits_"))).toEqual([]);
  expect(call("home_overview").habits).toEqual([]);
  expect(occurrences().filter((o) => o.source === "habit")).toEqual([]);
  expect(() => call("cal_set_done", today, `habit:${id}`, false)).toThrow("Hábitos no está disponible.");
  expect(files(at("habits"))).toEqual(before);

  setRuntimeHabits(habitsProvider);
  expect(call("home_overview").habits).toContainEqual(expect.objectContaining({ id, done: true }));
  expect(occurrences()).toEqual(calendar);
  expect(files(at("habits"))).toEqual(before);
});

it("never writes the default habits when the module is missing", () => {
  setRuntimeHabits(null);
  call("home_overview");
  occurrences();
  exercise();
  call("ex_schedules_update", {});
  call("goals_list");
  expect(fs.existsSync(at("habits"))).toBe(false);
});

it("a sub-goal saved without the module keeps its habits", () => {
  const goal = call("goals_create", { name: "Salud" });
  const item = call("goals_item_create", goal.id, "Entrenar", "", { habit_links: ["gym", "no-existe"] });
  expect(item.habit_links).toEqual(["gym"]);
  setRuntimeHabits(null);
  expect(call("goals_item_update", goal.id, item.id, { name: "Entrenar fuerte", habit_links: ["gym"] }).habit_links).toEqual(["gym"]);
  expect(call("goals_list")[0].habits).toEqual([]);
  call("goals_set_done", goal.id, item.id, today, true);
  expect(fs.existsSync(at(`habits/${today.slice(0, 4)}`))).toBe(false);
});

it("exercise times do not need the module", () => {
  setRuntimeHabits(null);
  const [a, b] = [exercise("Sentadilla"), exercise("Remo")];
  expect(call("ex_schedules")).toEqual({});
  call("ex_schedules_update", { [a]: { time: "18:00", duration_min: 25, in_calendar: true } });
  // One more does not touch the others.
  expect(call("ex_schedules_update", { [b]: { time: "18:30", in_calendar: false } })).toEqual({
    [a]: { time: "18:00", duration_min: 25, in_calendar: true }, [b]: { time: "18:30", in_calendar: false } });
  expect(occurrences().filter((o) => o.id.startsWith("ex_")).map((o) => [o.id, o.start])).toEqual([[`ex_${a}_${today}`, "18:00"]]);
  expect(call("ex_schedules_update", { [a]: null })).toEqual({ [b]: { time: "18:30", in_calendar: false } });
});

it("the times saved before in the gym habit are read, and survive the habits leaving with their data", () => {
  const id = exercise();
  const times = { [id]: { time: "11:00", duration_min: 20, in_calendar: true } };
  call("habits_update", "gym", { exercise_schedules: times });
  expect(fs.existsSync(at("ejercicio/horarios.json"))).toBe(false);
  expect(call("ex_schedules")).toEqual(times);

  setRuntimeHabits(null);
  expect(call("ex_schedules")).toEqual(times);
  trashModuleData(getAppState()!, "habits");
  expect(fs.existsSync(at("habits"))).toBe(false);
  expect(call("ex_schedules")).toEqual(times);
  expect(occurrences().some((o) => o.id === `ex_${id}_${today}`)).toBe(true);
});

it("the habits leaving do not bring back the data of an Exercise already removed", () => {
  const id = exercise();
  call("habits_update", "gym", { exercise_schedules: { [id]: { time: "11:00" } } });
  const app = getAppState()!;
  trashModuleData(app, "ejercicio");
  trashModuleData(app, "habits");
  expect(fs.existsSync(at("ejercicio"))).toBe(false);
});

it("only counts as the user's what is not the defaults of the app", () => {
  const app = getAppState()!;
  call("habits_list");
  expect(fs.existsSync(at("habits/habits_config.json"))).toBe(true);
  expect(modulesWithData(app)).toEqual([]);
  call("habits_update", "gym", { time: "18:00" });
  expect(modulesWithData(app)).toEqual(["habits"]);
});
