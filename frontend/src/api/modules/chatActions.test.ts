import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { skillsPrompt } from "../../core/assistantSkill.js";
import { AppConfig } from "../appConfig.js";
import { AppState } from "../appState.js";
import { exerciseProvider } from "../exerciseProvider.js";
import { financeProvider } from "../financeProvider.js";
import { getRegistry, initRegistry, setRuntimeExercise, setRuntimeFinance, setRuntimeGoals, setRuntimeHabits, setRuntimeMentor, setRuntimeNutrition, setRuntimePlayer, setRuntimeProjects } from "../registry.js";

let dir = "";
let journal = "";
let access: Record<string, boolean> = {};
let app: AppState;
const call = (name: string, ...args: unknown[]): any => (getRegistry()[name] as (...a: unknown[]) => unknown)(...args);
const ref = (key: string, fence: string, body: unknown) => ({ key, fence, body: typeof body === "string" ? body : JSON.stringify(body) });
const task = (key: string, name = "Pagar la luz") => ref(key, "tareas-action", { action: "create_task", name });
const expense = (key: string) => ref(key, "finance-action", { action: "add_movement", movement: { amount: 15000, what: "Súper", date: `${new Date().getFullYear()}-12-15` } });
const ALWAYS = ["tareas", "calendario", "app", "web", "notas", "vocabulario"];

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "nv-chat-actions-"));
  journal = join(dir, ".journal", "chat_actions.json");
  access = {};
  vi.spyOn(AppConfig, "get_chat_actions_file").mockImplementation(() => journal);
  vi.spyOn(AppConfig, "get_chat_access").mockImplementation(() => access);
  vi.spyOn(AppConfig, "set_chat_access").mockImplementation((a) => { access = a; });
  vi.spyOn(AppConfig, "get_mentor_testing_mode").mockReturnValue(false);
  app = initRegistry(join(dir));
  for (const off of [setRuntimeExercise, setRuntimeFinance, setRuntimeGoals, setRuntimeHabits, setRuntimeNutrition, setRuntimePlayer, setRuntimeProjects]) off(null);
  await setRuntimeMentor(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe("with any set of modules", () => {
  it("offers what is always there, and each module only while it is installed", () => {
    const ids = () => call("chat_skills").skills.map((s: { id: string }) => s.id);
    expect(ids()).toEqual(ALWAYS);
    setRuntimeFinance(financeProvider);
    expect(ids()).toEqual([...ALWAYS, "finanzas"]);
    setRuntimeExercise(exerciseProvider);
    expect(ids().sort()).toEqual([...ALWAYS, "ejercicio", "finanzas"].sort());
    setRuntimeFinance(null);
    expect(ids()).toEqual([...ALWAYS, "ejercicio"]);
  });
  it("says that the module of a card is missing, and works again when it is back", () => {
    expect(call("chat_actions_preview", [expense("a")])).toMatchObject([{ state: "blocked", error: "El módulo de esta propuesta no está instalado." }]);
    expect(() => call("chat_action_apply", expense("a"))).toThrow(/no está instalado/);
    setRuntimeFinance(financeProvider);
    expect(call("chat_action_apply", expense("a"))).toMatchObject({ state: "applied", module: "Finanzas", undoable: true });
    setRuntimeFinance(null);
    expect(call("chat_actions_preview", [expense("a")])).toMatchObject([{ state: "applied", undoable: false }]);
    expect(() => call("chat_action_undo", expense("a"))).toThrow(/no está instalado/);
    setRuntimeFinance(financeProvider);
    expect(call("chat_action_undo", expense("a"))).toMatchObject({ state: "undone" });
    expect(call("fin_range", `${new Date().getFullYear()}-12-01`, `${new Date().getFullYear()}-12-31`)).not.toEqual(expect.arrayContaining([expect.objectContaining({ what: "Súper" })]));
  });
});

describe("a card", () => {
  it("saves nothing until it is applied, and only once", () => {
    expect(call("chat_actions_preview", [task("a")])).toMatchObject([{ state: "ready", title: "Nueva tarea", lines: [["Tarea", "Pagar la luz"]] }]);
    expect(call("tasks_list")).toEqual([]);
    call("chat_action_apply", task("a"));
    call("chat_action_apply", task("a"));
    expect(call("tasks_list")).toHaveLength(1);
    expect(call("chat_actions_preview", [task("a"), task("b")])).toMatchObject([{ state: "applied" }, { state: "ready" }]);
  });
  it("is undone alone, and can be applied again", () => {
    call("chat_action_apply", task("a"));
    call("chat_action_apply", task("b", "Otra"));
    call("chat_action_undo", task("a"));
    expect(call("tasks_list").map((t: { name: string }) => t.name)).toEqual(["Otra"]);
    expect(() => call("chat_action_undo", task("a"))).toThrow(/no está aplicada/);
    expect(call("chat_action_apply", task("a"))).toMatchObject({ state: "applied" });
    expect(call("tasks_list")).toHaveLength(2);
  });
  it("is not undone over what the person changed later", () => {
    call("chat_action_apply", task("a"));
    const [t] = call("tasks_list");
    call("tasks_update", t.id, { name: "Pagar la luz y el gas" });
    expect(() => call("chat_action_undo", task("a"))).toThrow(/Lo cambiaste después/);
    expect(call("tasks_list")[0].name).toBe("Pagar la luz y el gas");
  });
  it("can be discarded and brought back", () => {
    expect(call("chat_action_discard", task("a"))).toMatchObject({ state: "discarded", title: "Nueva tarea" });
    expect(call("chat_actions_preview", [task("a")])).toMatchObject([{ state: "discarded" }]);
    expect(call("chat_action_discard", task("a"), false)).toMatchObject({ state: "ready" });
    call("chat_action_apply", task("a"));
    expect(() => call("chat_action_discard", task("a"))).toThrow(/ya está aplicada/);
  });
  it("belongs to the vault where it was applied", () => {
    call("chat_action_apply", task("a"));
    const root = app.root;
    app.root = mkdtempSync(join(tmpdir(), "nv-other-"));
    expect(call("chat_actions_preview", [task("a")])).toMatchObject([{ state: "ready" }]);
    expect(() => call("chat_action_undo", task("a"))).toThrow(/no está aplicada/);
    rmSync(app.root, { recursive: true, force: true });
    app.root = root;
  });
  it("is not left applied without a note of it", () => {
    journal = join(dir, "blocked", "\0");
    expect(() => call("chat_action_apply", task("a"))).toThrow();
    expect(call("tasks_list")).toEqual([]);
  });
  it("explains a broken proposal", () => {
    expect(call("chat_actions_preview", [ref("a", "tareas-action", "{oops"), ref("b", "tareas-action", '{"action":"create_task"}')])).toMatchObject([
      { state: "blocked", error: expect.stringContaining("incompleta") }, { state: "blocked", error: "La tarea necesita un nombre." },
    ]);
  });
  it("explains the errors of an installed module, which has its own copy of the error class", () => {
    class ApiError extends Error { override name = "ApiError"; }
    const [tasks] = app.skills();
    app.skills = () => [{ ...tasks!, prepare: () => { throw new ApiError("Falta la cuenta."); } }];
    expect(call("chat_actions_preview", [task("a")])).toMatchObject([{ state: "blocked", error: "Falta la cuenta." }]);
    app.skills = () => [{ ...tasks!, prepare: () => { throw new TypeError("x is undefined"); } }];
    expect(call("chat_actions_preview", [task("a")])).toMatchObject([{ state: "blocked", error: "No se entendió la propuesta." }]);
  });
  it("keeps its journal small", () => {
    call("chat_action_apply", task("a"));
    expect(Object.keys(JSON.parse(readFileSync(journal, "utf8")).entries[0]).sort()).toEqual(["at", "changes", "key", "lines", "skill", "state", "title", "vault"]);
  });
});

describe("permission", () => {
  it("is asked for each module and remembered", () => {
    expect(call("chat_skills").skills.every((s: { allowed: unknown }) => s.allowed === null)).toBe(true);
    call("chat_skills_save", { tareas: true, notas: false, inventado: true, calendario: "si" });
    expect(access).toEqual({ tareas: true, notas: false });
    setRuntimeFinance(financeProvider);
    const { skills } = call("chat_skills");
    expect(Object.fromEntries(skills.map((s: { id: string; allowed: unknown }) => [s.id, s.allowed]))).toEqual({ tareas: true, calendario: null, app: null, web: null, notas: false, vocabulario: null, finanzas: null });
  });
  it.each([
    [{ provider: "lmstudio", base_url: "http://localhost:1234/v1" }, true], [{ provider: "ollama", base_url: "http://127.0.0.1:11434" }, true],
    [{ provider: "ollama", base_url: "http://localhost:11434/v1", model: "gpt-oss:120b-cloud" }, false], [{ provider: "ollama", base_url: "http://localhost:11434/v1", model: "glm-4.6:cloud" }, false],
    [{ provider: "ollama", base_url: "https://ollama.example.com" }, false], [{ provider: "openai", base_url: "https://api.openai.com/v1" }, false],
  ])("says whether what it reads leaves the computer: %j", (cfg, local) => {
    vi.spyOn(AppConfig, "get_ai_config").mockReturnValue(cfg as never);
    expect(call("chat_skills").local).toBe(local);
  });
});

describe("the general chat", () => {
  const prompt = async (mode = "") => {
    vi.spyOn(AppConfig, "get_ai_config").mockReturnValue({ provider: "bridge_claude" } as never);
    return (await call("ai_chat_stream", "s1", [], "hola", "", "", mode)).prompt as string;
  };
  it("sends nothing of a module until it is allowed", async () => {
    call("tasks_create", { name: "Secreto" });
    expect(await prompt()).not.toContain("Secreto");
    access = { tareas: true };
    expect(await prompt()).toContain("Secreto");
    access = { tareas: false };
    expect(await prompt()).not.toContain("Secreto");
  });
  it("leaves out the modes that write files, and the questions that are not a conversation", async () => {
    access = { tareas: true };
    expect(await prompt("canvas")).not.toContain("tareas-action");
    expect((await call("ai_chat", [], "hola")).prompt).not.toContain("tareas-action");
  });
});

describe("skillsPrompt", () => {
  it("gives the data and actions of what is allowed, and only the name of what is not", () => {
    call("tasks_create", { name: "Secreto" });
    const [tasks, calendar] = app.skills();
    const now = new Date(2026, 11, 23, 9, 5);
    expect(skillsPrompt([], {})).toBe("");
    expect(skillsPrompt([calendar!], { hidden: ["Tareas"], now })).not.toContain("Secreto");
    const text = skillsPrompt([tasks!], { hidden: ["Calendario"], now });
    for (const part of ["miércoles 2026-12-23", "09:05", "Secreto", "tareas-action", "Un bloque por cambio", "ver ni cambiar: Calendario"]) expect(text).toContain(part);
    expect(skillsPrompt([tasks!], { own: "tareas", now })).not.toContain("Secreto");
  });
  it("keeps going when the data of a module cannot be read", () => {
    const [tasks] = app.skills();
    expect(skillsPrompt([{ ...tasks!, context: () => { throw new Error("x"); } }])).toContain("no se pudieron leer");
  });
});
