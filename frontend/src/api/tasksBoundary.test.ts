// The app without the Tasks module: the calendar and everything else keep working, and no task is changed.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { todayIso } from "../core/dates";
import { AppConfig } from "./appConfig";
import { modulesWithData, moduleDataSummary, trashModuleData } from "./moduleData";
import { getAppState, getRegistry, initRegistry, setRuntimeTasks } from "./registry";
import { tasksProvider } from "./tasksProvider";

const MISSING = "Tareas no está disponible.";
let vault: string;
const today = todayIso();
const call = (name: string, ...args: unknown[]): any => getRegistry()[name]!(...args);
const tasksDir = () => path.join(vault, ".notevault/tareas");
const files = (): string[] => fs.readdirSync(tasksDir()).sort().map((f) => `${f}\n${fs.readFileSync(path.join(tasksDir(), f), "utf8")}`);
const occurrences = () => Object.values(call("cal_range", today, today)).flat() as { id: string; source: string; title: string }[];

beforeEach(() => {
  vault = fs.mkdtempSync(path.join(os.tmpdir(), "nv-tasks-boundary-"));
  vi.spyOn(AppConfig, "get_active_vault").mockReturnValue(vault);
  initRegistry(vault);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(vault, { recursive: true, force: true });
});

it("removes the tasks everywhere and brings them back untouched", () => {
  const { id } = call("tasks_create", { name: "Pagar la luz", due: today, due_time: "18:00" });
  const before = files();
  const calendar = occurrences();
  expect(calendar.some((o) => o.source === "task")).toBe(true);
  expect(call("app_info").tasks_available).toBe(true);

  setRuntimeTasks(null);
  expect(call("app_info").tasks_available).toBe(false);
  expect(Object.keys(getRegistry()).filter((name) => name.startsWith("tasks_") || name === "_assistant_skill_tareas")).toEqual([]);
  expect(call("home_overview").tasks).toEqual({ today: [], overdue: [] });
  expect(occurrences().filter((o) => o.source === "task")).toEqual([]);
  expect(files()).toEqual(before);

  setRuntimeTasks(tasksProvider);
  expect(call("home_overview").tasks.today).toContainEqual(expect.objectContaining({ id }));
  expect(occurrences()).toEqual(calendar);
  expect(files()).toEqual(before);
});

it("the calendar keeps its own events and refuses to touch a task", () => {
  const { id } = call("tasks_create", { name: "Pagar la luz", due: today, due_time: "18:00" });
  const before = files();
  setRuntimeTasks(null);
  const event = { mode: "create", kind: "event", title: "Dentista", date: today, start: "10:00", duration: 30 };
  expect(call("cal_save", event)).toMatchObject({ ok: true });
  expect(occurrences().map((o) => o.title)).toContain("Dentista");

  const task = { kind: "task", id: `task_${id}`, date: today };
  expect(() => call("cal_save", { ...event, kind: "task" })).toThrow(MISSING);
  expect(() => call("cal_delete", task)).toThrow(MISSING);
  expect(() => call("cal_move", task, today, "12:00", 30)).toThrow(MISSING);
  expect(() => call("cal_set_done", today, task.id, true)).toThrow(MISSING);
  expect(files()).toEqual(before);
});

it("a task deleted from the calendar goes to the trash of the vault", () => {
  const { id } = call("tasks_create", { name: "Pagar la luz", due: today });
  expect(call("cal_delete", { kind: "task", id: `task_${id}`, date: today })).toEqual({ ok: true });
  expect(fs.existsSync(path.join(tasksDir(), `${id}.md`))).toBe(false);
  expect(fs.existsSync(path.join(vault, ".trash", `${id}.md`))).toBe(true);
  expect(() => call("cal_delete", { kind: "task", id: `task_${id}`, date: today })).toThrow("La tarea ya no existe.");
});

it("never writes the folder of the tasks when the module is missing", () => {
  setRuntimeTasks(null);
  call("home_overview");
  occurrences();
  expect(fs.existsSync(tasksDir())).toBe(false);
});

it("its data is kept, or leaves with it", () => {
  const app = getAppState()!;
  expect(modulesWithData(app)).toEqual([]);
  call("tasks_create", { name: "Pagar la luz" });
  setRuntimeTasks(null);
  expect(modulesWithData(app)).toEqual(["tareas"]);
  expect(moduleDataSummary(app, "tareas")?.items.map((i) => i.path)).toEqual([".notevault/tareas"]);
  trashModuleData(app, "tareas");
  expect(fs.existsSync(tasksDir())).toBe(false);
});
