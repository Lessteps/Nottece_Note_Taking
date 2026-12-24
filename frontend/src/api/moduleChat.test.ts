// The same rules for the assistant of every module, through the names the UI calls.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ ai: {} as Record<string, unknown>, access: {} as Record<string, boolean>, dirs: { ex: "", fin: "", nutri: "" } }));

vi.mock("./appConfig.js", () => ({
  AppConfig: {
    get_ai_config: () => hoisted.ai,
    get_chat_access: () => hoisted.access,
    get_exercise_coach_conversations_dir: () => hoisted.dirs.ex,
    get_finance_coach_conversations_dir: () => hoisted.dirs.fin,
    get_nutrition_coach_conversations_dir: () => hoisted.dirs.nutri,
  },
}));

import { AppState } from "./appState.js";
import { exerciseCoachApi } from "./modules/exerciseCoach.js";
import { financeCoachApi } from "./modules/financeCoach.js";
import { nutritionCoachApi } from "./modules/nutritionCoach.js";

type Fn = (...args: unknown[]) => any;

const OLLAMA = { provider: "ollama", base_url: "http://localhost:11434/v1", model: "m", api_key: "" };
const sse = (...parts: string[]): Response =>
  new Response(parts.map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`).join("") + "data: [DONE]\n\n", {
    headers: { "content-type": "text/event-stream" },
  });

describe.each([
  { id: "ex" as const, module: "ejercicio", make: exerciseCoachApi, who: "Coach de Entrenamiento", stop: "_shutdown_exercise_coach" },
  { id: "fin" as const, module: "finanzas", make: financeCoachApi, who: "Asesor Financiero", stop: "_shutdown_finance_coach" },
  { id: "nutri" as const, module: "alimentacion", make: nutritionCoachApi, who: "Asesor Nutricional", stop: "_shutdown_nutrition_coach" },
])("chat of $who", ({ id, module, make, who, stop }) => {
  let vault = "";
  let methods: Record<string, Fn>;
  let sent: Array<{ id: string; type: string; text?: string }>;
  const call = (name: string, ...args: unknown[]) => methods[`${id}_coach_${name}`]!(...args);

  beforeEach(() => {
    vault = fs.mkdtempSync(path.join(os.tmpdir(), "nv-chat-vault-"));
    hoisted.dirs[id] = fs.mkdtempSync(path.join(os.tmpdir(), "nv-chat-convs-"));
    hoisted.ai = { ...OLLAMA };
    sent = [];
    hoisted.access = {};
    const app = new AppState(vault);
    const skill = (own: string) => ({
      id: own, name: `Módulo ${own}`, fence: `${own}-action`, writes: [], context: () => `datos de ${own}`, guide: `acciones de ${own}`, prepare: () => ({ title: "", lines: [], run: () => undefined }),
    });
    app.skills = () => [skill("tareas"), skill(module), skill("notas")];
    app.window = { webContents: { send: (_: string, data: { id: string; type: string }) => sent.push(data) } };
    methods = make(app) as unknown as Record<string, Fn>;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fs.rmSync(vault, { recursive: true, force: true });
    fs.rmSync(hoisted.dirs[id], { recursive: true, force: true });
  });

  it("sends who it is, the conversation and the question, and streams the answer", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => sse("Hola", " mundo"));
    vi.stubGlobal("fetch", fetchMock);
    const history = [{ role: "user", content: "antes" }, { role: "assistant", content: "sí" }, { role: "system", content: "aviso" }];
    expect(await call("chat_stream", "a1", history, " ¿y ahora? ")).toEqual({ reply: "Hola mundo", stopped: false });
    const { messages } = JSON.parse(String(fetchMock.mock.calls[0]![1].body));
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain(who);
    expect(messages.slice(1)).toEqual([
      { role: "user", content: "antes" }, { role: "assistant", content: "sí" }, { role: "user", content: "¿y ahora?" },
    ]);
    expect(sent.map((e) => e.type)).toEqual(["start", "delta", "delta", "done"]);
    expect(sent.filter((e) => e.type === "delta").map((e) => e.text).join("")).toBe("Hola mundo");
  });

  it("can always change its own module, and the others only when the person allows it", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => sse("ok"));
    vi.stubGlobal("fetch", fetchMock);
    hoisted.access = { tareas: true, [module]: false };
    await call("chat_stream", "a1", [], "hola");
    const system: string = JSON.parse(String(fetchMock.mock.calls[0]![1].body)).messages[0].content;
    expect(system).toContain(`acciones de ${module}`);
    expect(system).not.toContain(`datos de ${module}`); // its own prompt already has them, in more detail
    expect(system).toContain("datos de tareas");
    expect(system).not.toContain("datos de notas");
    expect(system).toContain("ver ni cambiar: Módulo notas");
  });

  it("rejects a turn without id or question", async () => {
    await expect(call("chat_stream", "", [], "hola")).rejects.toThrow();
    await expect(call("chat_stream", "a1", [], "  ")).rejects.toThrow();
  });

  it("hands a copy-and-paste provider the prompt, its page and its readable name", async () => {
    hoisted.ai = { provider: "bridge_claude", base_url: "", model: "", api_key: "" };
    const r = await call("chat_stream", "a1", [], "¿qué hago?");
    expect(r).toMatchObject({ bridge: true });
    expect(r.prompt).toContain(who);
    expect(r.prompt).toContain("¿qué hago?");
    expect(r.url).toMatch(/^https:\/\/claude\.ai/);
    expect(r.label).toMatch(/Claude/);
  });

  it("cancels one answer, and all of them when the module goes away", async () => {
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))));
    const one = call("chat_stream", "a1", [], "hola").catch(() => ({ stopped: true }));
    expect(call("chat_cancel", "a1")).toEqual({ ok: true });
    expect((await one).stopped).toBe(true);
    expect(call("chat_cancel", "a1")).toEqual({ ok: false });
    const two = call("chat_stream", "a2", [], "hola").catch(() => ({ stopped: true }));
    methods[stop]!();
    expect((await two).stopped).toBe(true);
  });

  it("names the conversation with the model, and with the question when there is none", async () => {
    const conv = call("conversation_save", null, [{ role: "user", content: "¿Cómo sigo?" }], "m", "");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "Plan semanal" } }] })));
    vi.stubGlobal("fetch", fetchMock);
    expect((await call("ai_title", conv.id, "¿Cómo sigo?", "Así")).title).toBe("Plan semanal");
    expect(call("conversation_get", conv.id).title).toBe("Plan semanal");
    const calls = fetchMock.mock.calls.length;
    hoisted.ai = { provider: "deepseek", base_url: "https://api.deepseek.com/v1", model: "m", api_key: "" };
    expect((await call("ai_title", conv.id, "Otra pregunta", "x")).title).toBe("Otra pregunta");
    expect(fetchMock.mock.calls.length).toBe(calls);
    expect(call("conversation_get", conv.id).title).toBe("Otra pregunta");
  });

  it("keeps opening, renaming and deleting what is already saved", () => {
    const conv = call("conversation_save", null, [{ role: "user", content: "hola", at: 5 }], "m", "Mi charla");
    expect(fs.existsSync(path.join(hoisted.dirs[id], `${conv.id}.json`))).toBe(true);
    expect(call("conversations").map((c: { title: string }) => c.title)).toEqual(["Mi charla"]);
    expect(call("conversation_rename", conv.id, "Otra").title).toBe("Otra");
    expect(() => call("conversation_rename", "c20260101000000-aaaaaa", "x")).toThrow();
    expect(call("conversation_delete", conv.id)).toEqual({ ok: true });
    expect(call("conversations")).toEqual([]);
  });
});
