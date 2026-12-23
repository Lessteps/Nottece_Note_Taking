// The app without the Mentor module: studying goes on, and the plans wait untouched but up to date.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const ai = vi.hoisted(() => ({ chat: vi.fn() }));
vi.mock("../core/aiClient.js", async (orig) => ({ ...(await orig<typeof import("../core/aiClient.js")>()), sendChat: (...args: unknown[]) => ai.chat(...args) }));

import { currentAiSignal } from "../core/aiAbort";
import { PRACTICA, THEORY } from "../core/mentor/designFixtures";
import { buildPlan, PlanStore } from "../core/mentor/plan";
import { todayIso } from "../core/dates";
import { addDays } from "../lib/planTime";
import { AppConfig } from "./appConfig";
import { mentorProvider } from "./mentorProvider";
import { modulesWithData, trashModuleData } from "./moduleData";
import { topicLearningContext } from "./modules/learningContext";
import { topicSnaps } from "./modules/topicSnapshots";
import { getAppState, getRegistry, initRegistry, setRuntimeMentor } from "./registry";
import { clearVaultScanCache, vaultScan } from "./vaultScan";

const AREA = "Programación/4 Backend";
const TOPIC = `${AREA}/4.1 Uno`;
const start = todayIso();
const end = addDays(start, 30);
let vault: string;
let planId: string;
const call = (name: string, ...args: unknown[]): any => getRegistry()[name]!(...args);
const at = (rel: string) => path.join(vault, ".notevault", rel);
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
  fs.writeFileSync(path.join(vault, rel), text);
};
const files = (dir: string): string[] => fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile()).map((f) => { const file = path.join(f.parentPath, f.name); return `${path.relative(dir, file).replaceAll("\\", "/")}\n${fs.readFileSync(file, "utf8")}`; }).sort();
const blocks = () => (Object.values(call("cal_range", start, end)).flat() as { source: string }[]).filter((o) => o.source === "mentor");
const wait = async (ready: () => boolean) => { for (let i = 0; !ready(); i++) { if (i > 200) throw new Error("timeout"); await new Promise((ok) => setTimeout(ok, 20)); } };

beforeEach(() => {
  vault = fs.mkdtempSync(path.join(os.tmpdir(), "nv-mentor-boundary-"));
  vi.spyOn(AppConfig, "get_active_vault").mockReturnValue(vault);
  vi.spyOn(AppConfig, "get_ai_config").mockReturnValue({ provider: "openai", api_key: "k", model: "m", base_url: "http://x" } as never);
  ai.chat.mockReset();
  clearVaultScanCache();
  put("Programación/Programación.resumen.md", "---\nsubject: programming\ntitle: Programación\n---\n# P\n");
  put(`${TOPIC}/4.1 Uno.md`, THEORY("mixed"));
  put(`${TOPIC}/4.1 Uno.practica.md`, PRACTICA(["pg_true_false", "implement"]));
  const settings = { start, end, minutesPerDay: 240, studyDays: [1, 2, 3, 4, 5, 6, 7], pace: "intenso" };
  const topics = [TOPIC, `${AREA}/4.2 Dos`].map((folder, i) => ({ folder, title: folder.split("/").pop()!, estMinutes: 60, targetWeek: i + 1 }));
  const { plan } = buildPlan([{ area: "Programación", objective: "Backend", topics }], {
    ...settings, id: `${start}_${end}`, from: start, name: "Plan",
    preconditions: { ...settings, goalIds: [], subjects: ["Programación"], levels: {}, deliverables: "no", freeObjective: "backend" },
  } as never);
  new PlanStore(vault).save({
    ...plan,
    structure: "areas",
    subplans: plan.subplans.map((s) => ({ ...s, areaId: "backend", area: "Backend", groups: [{ id: "core", title: "Backend", kind: "knowledge" as const, order: 100 }], topics: s.topics.map((t) => ({ ...t, group: "core" })) })),
  });
  planId = plan.id;
  initRegistry(vault);
});
afterEach(async () => {
  await setRuntimeMentor(null);
  vi.restoreAllMocks();
  fs.rmSync(vault, { recursive: true, force: true });
});

it("takes Mentor out of the app and brings it back with its plans untouched", async () => {
  expect(call("app_info").mentor_available).toBe(true);
  const calendar = blocks();
  expect(calendar.length).toBeGreaterThan(0);
  expect(topicLearningContext(getAppState()!, TOPIC)).not.toBe("");
  const before = files(at("mentor"));

  await setRuntimeMentor(null);
  expect(call("app_info").mentor_available).toBe(false);
  expect(Object.keys(getRegistry()).filter((name) => /^(mentor|atomic)_/.test(name))).toEqual([]);
  expect(blocks()).toEqual([]);
  expect(topicLearningContext(getAppState()!, TOPIC)).toBe("");
  // Studying does not need it.
  expect(topicSnaps(getAppState()!)).toHaveLength(1);
  for (const name of ["home_overview", "goals_list", "study_folders", "skill_gym_events_read"]) await expect(Promise.resolve(call(name)), name).resolves.toBeDefined();
  expect(files(at("mentor"))).toEqual(before);

  await setRuntimeMentor(mentorProvider);
  expect(blocks()).toEqual(calendar);
  expect(call("mentor_plan_list")).toEqual([expect.objectContaining({ id: planId })]);
});

it("keeps the plan pointing to a folder that is renamed without Mentor", async () => {
  await setRuntimeMentor(null);
  await call("rename", AREA, "4 Servidor");
  const { subplans } = new PlanStore(vault).load(planId)!;
  expect(subplans.flatMap((s) => s.topics.map((t) => t.folder))).toEqual(["Programación/4 Servidor/4.1 Uno", "Programación/4 Servidor/4.2 Dos"]);
});

it("opens a kata the plan had blocked: there is no plan to unblock it in", async () => {
  const store = new PlanStore(vault);
  const plan = store.load(planId)!;
  const foundation = { ...plan.subplans[0]!, id: "se", areaId: "software-engineering", area: "Software Engineering", topics: [{ folder: "SE/Requisitos", title: "Requisitos", group: "foundation", estMinutes: 60, targetWeek: 1 }], groups: [{ id: "foundation", title: "Fundamentos", kind: "knowledge" as const, order: 1 }] };
  store.save({ ...plan, programmingPractice: { kata: { minutesPerDay: 25, days: [1, 2, 3, 4, 5, 6, 7] } }, subplans: [...plan.subplans, foundation] } as never);
  const kata = "Programación/programming_practice/backend/katas/kata-001.md";
  put(kata, "---\ntype: exercise\nid: k1\nsubject: programming\nmode: pp_kata\narea: backend\nkata_day: 1\ndifficulty: 1\n---\n# Kata 1\n\n## Enunciado\n\nSuma dos números.\n");
  const open = async () => call("practice_load", kata);
  await expect(open()).rejects.toThrow(/fundamentos/i);
  await setRuntimeMentor(null);
  await expect(open()).resolves.toBeDefined();
  await setRuntimeMentor(mentorProvider);
  await expect(open()).rejects.toThrow(/fundamentos/i);
});

it("reads the topics again when the vault changes, also without Mentor", async () => {
  await setRuntimeMentor(null);
  const count = topicSnaps(getAppState()!).length;
  put(`${AREA}/4.3 Tres/4.3 Tres.md`, THEORY("mixed"));
  put(`${AREA}/4.3 Tres/4.3 Tres.practica.md`, PRACTICA(["pg_true_false", "implement"]));
  clearVaultScanCache();
  expect(topicSnaps(getAppState()!)).toHaveLength(count + 1);
});

/** A slow AI: it stops when it is told to, as the real one does, and otherwise its answer comes late. */
const silentAi = () => {
  ai.chat.mockImplementation((_config: unknown, _messages: unknown, options?: { signal?: AbortSignal }) => new Promise((ok, fail) => {
    const signal = options?.signal ?? currentAiSignal();
    const stop = () => setTimeout(() => fail(Object.assign(new Error("Cancelado."), { name: "AbortError" })), 60);
    if (!signal) setTimeout(() => ok("{}"), 400);
    else if (signal.aborted) stop();
    else signal.addEventListener("abort", stop);
  }));
};

it("stops what the AI was doing, and nothing is written in the plans after that", async () => {
  silentAi();
  vaultScan(getAppState()!); // the app reads the vault when it opens
  await call("mentor_execution_start", { id: planId, confirm: true });
  const chat = Promise.resolve(call("mentor_chat", { message: "Hola" })).catch((e: Error) => e);
  await wait(() => ai.chat.mock.calls.length >= 2);

  await setRuntimeMentor(null);
  await chat;
  const after = files(at("mentor"));
  const [execution] = after.filter((f) => f.startsWith("executions/"));
  expect(execution).toContain('"status": "paused"');
  await new Promise((ok) => setTimeout(ok, 300));
  expect(files(at("mentor"))).toEqual(after);
  trashModuleData(getAppState()!, "mentor");
  await new Promise((ok) => setTimeout(ok, 100));
  expect(fs.existsSync(at("mentor"))).toBe(false);
});

it.each([
  ["mentor_records_rethink", {}],
  ["mentor_handoff_scheme", { ai: true, perCell: 1, maxFiles: 30 }],
])("does not bring back the trashed data when %s was waiting for the AI", async (method, options) => {
  silentAi();
  vaultScan(getAppState()!);
  put(`${AREA}/4.2 Dos/4.2 Dos.practica.md`, PRACTICA(["pg_true_false", "implement"]));
  call("mentor_record_save", { id: planId, areaKey: "backend", date: start, startedAt: Date.now() - 3_000_000, minutes: 45, mode: "theory", assigned: [{ folder: TOPIC, title: "Uno" }], assessment: { understood: 1, doubts: "no entiendo", notes: "x" } });
  const pending = Promise.resolve(call(method, { id: planId, ...options })).catch((e: Error) => e);
  await wait(() => ai.chat.mock.calls.length >= 1);

  await setRuntimeMentor(null);
  trashModuleData(getAppState()!, "mentor");
  await pending;
  expect(fs.existsSync(at("mentor"))).toBe(false);
});

it("only counts what the user has: not the index the app writes by itself", async () => {
  await setRuntimeMentor(null);
  expect(modulesWithData(getAppState()!)).toContain("mentor");
  fs.rmSync(at("mentor"), { recursive: true });
  put(".notevault/mentor/topic_id_index.json", "{}");
  expect(modulesWithData(getAppState()!)).not.toContain("mentor");
});
