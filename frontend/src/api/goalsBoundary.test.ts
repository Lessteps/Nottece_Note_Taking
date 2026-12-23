// The app without the Goals module: nothing that uses goals breaks, and nothing reads or changes them.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppConfig } from "./appConfig";
import { getAppState, getRegistry, initRegistry, setRuntimeGoals } from "./registry";
import { goalsProvider } from "./goalsProvider";
import { vaultScan } from "./vaultScan";

let vault: string;
let goalId: string;
let itemId: string;
const call = (name: string, ...args: unknown[]): any => getRegistry()[name]!(...args);
const files = (dir: string): string[] => fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile()).map((f) => { const file = path.join(f.parentPath, f.name); return `${path.relative(dir, file)}\n${fs.readFileSync(file, "utf8")}`; }).sort();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

beforeEach(() => {
  vault = fs.mkdtempSync(path.join(os.tmpdir(), "nv-goals-boundary-"));
  vi.spyOn(AppConfig, "get_active_vault").mockReturnValue(vault);
  initRegistry(vault);
  const goal = call("goals_create", { name: "Leer más", in_overview: true, start: today(), end: today() });
  goalId = goal.id;
  itemId = call("goals_item_create", goal.id, "Un capítulo", "", { due: today(), in_calendar: true }).id;
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(vault, { recursive: true, force: true });
});

const occurrences = () => (Object.values(call("cal_range", today(), today())).flat() as { source?: string }[]).filter((o) => o.source === "metas");

it("removes the goals everywhere and brings them back untouched", () => {
  const dir = path.join(vault, ".notevault/metas");
  const before = files(dir);
  expect(call("app_info").goals_available).toBe(true);
  expect(call("home_overview").goals).toMatchObject({ any: true, list: [{ name: "Leer más" }] });
  const calendar = occurrences();
  expect(calendar).not.toEqual([]);

  setRuntimeGoals(null);
  expect(call("app_info").goals_available).toBe(false);
  expect(Object.keys(getRegistry()).filter((name) => name.startsWith("goals_"))).toEqual([]);
  expect(call("home_overview").goals).toEqual({ list: [], items: [], any: false });
  expect(occurrences()).toEqual([]);
  expect(files(dir)).toEqual(before);

  setRuntimeGoals(goalsProvider);
  expect(call("home_overview").goals.list).toHaveLength(1);
  expect(occurrences()).toEqual(calendar);
  expect(files(dir)).toEqual(before);
});

it("keeps Mentor working, and says what to install to create a goal", () => {
  setRuntimeGoals(null);
  const before = files(path.join(vault, ".notevault/metas"));
  expect(() => call("mentor_goal_create", { draft: { name: "Nueva", topics: [] } })).toThrow("Instala Metas para crear la meta.");
  vaultScan(getAppState()!); // otherwise these answer that they are still loading
  for (const name of ["mentor_brief", "mentor_candidates"]) expect(() => call(name), name).not.toThrow();
  expect(call("mentor_overview")).toMatchObject({ objectives: { goals: [] } });
  expect(call("mentor_panels")).toMatchObject({ loading: false, goals: [] });
  expect(call("mentor_plan_options")).toMatchObject({ goals: [] });
  expect(files(path.join(vault, ".notevault/metas"))).toEqual(before);
});

it("keeps the goals a Mentor plan is linked to when it is saved again without the module", () => {
  const links = { goalId, requiredGoals: [{ goalId, itemId, note: "x" }] };
  const draft = (extra: object) => ({ draft: { hoursPerWeek: 5, subplans: [
    { id: "s1", area: "Datos", objective: "SQL", topics: [], deliverable: { title: "App", description: "", criteria: [] }, ...extra }] } });
  vaultScan(getAppState()!);
  const { id } = call("mentor_plan_draft_accept", draft(links));
  const saved = () => call("mentor_plan_get", { id }).plan.subplans[0];
  expect(saved()).toMatchObject(links);

  setRuntimeGoals(null);
  // The same draft, and a new one written without the module, which knows nothing about goals.
  for (const extra of [links, {}]) {
    expect(call("mentor_plan_draft_accept", draft(extra)).id).toBe(id);
    expect(saved()).toMatchObject(links);
  }
  // Another subplan does not inherit them.
  call("mentor_plan_draft_accept", draft({ area: "Otra", objective: "Otra cosa" }));
  expect(call("mentor_plan_get", { id }).plan.subplans.map((s: { area: string; requiredGoals: unknown[] }) => [s.area, s.requiredGoals.length]).sort()).toEqual([["Datos", 1], ["Otra", 0]]);
  // With the module, a draft without goals still means "no goals".
  setRuntimeGoals(goalsProvider);
  call("mentor_plan_draft_accept", draft({}));
  expect(call("mentor_plan_get", { id }).plan.subplans.flatMap((s: { requiredGoals: unknown[] }) => s.requiredGoals)).toEqual([]);
});
