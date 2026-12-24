// @vitest-environment jsdom
// The same behaviour for the assistant of every module.
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const listeners = new Set<(ev: unknown) => void>();
  const wire = (prefix: string) => Object.fromEntries(
    ["Context", "Conversations", "ConversationGet", "ConversationSave", "ConversationRename", "ConversationDelete", "AiTitle", "ChatStream", "ChatCancel"]
      .map((name) => [`${prefix}Coach${name}`, vi.fn()]),
  );
  return {
    listeners,
    copyText: vi.fn(async (_text: string) => true),
    api: {
      ...wire("ex"), ...wire("fin"), ...wire("nutri"),
      aiSettings: vi.fn(), aiSettingsSave: vi.fn(), aiModels: vi.fn(),
      openExternal: vi.fn(async (_url: string) => ({ ok: true })),
      onAiStream: (cb: (ev: unknown) => void) => { listeners.add(cb); return () => listeners.delete(cb); },
    } as Record<string, any>,
  };
});
vi.mock("../lib/bridge", () => ({ api: h.api }));
vi.mock("../lib/clipboard", () => ({ copyText: h.copyText, readClipboard: vi.fn() }));

import { GO_ON } from "../lib/chatActions";
import { useExerciseCoach } from "./exerciseCoach";
import { useFinanceCoach } from "./financeCoach";
import { useNutritionCoach } from "./nutritionCoach";

const emit = (ev: Record<string, unknown>) => h.listeners.forEach((cb) => cb(ev));

describe.each([
  { prefix: "ex", hook: useExerciseCoach },
  { prefix: "fin", hook: useFinanceCoach },
  { prefix: "nutri", hook: useNutritionCoach },
])("chat store: $prefix", ({ prefix, hook }) => {
  const store = hook as unknown as { getState(): any };
  const wire = (name: string) => h.api[`${prefix}Coach${name}`];
  const s = () => store.getState();
  const shown = () => s().messages.map((m: { role: string; content: string }) => [m.role, m.content]);

  beforeEach(() => {
    vi.clearAllMocks();
    h.copyText.mockResolvedValue(true);
    let n = 0;
    wire("ConversationSave").mockImplementation(async (id: string | null, _m: unknown, _model: string, title: string) => ({ id: id ?? `c${++n}`, title: title || "Pregunta" }));
    wire("AiTitle").mockResolvedValue({ title: "Título" });
    wire("ChatCancel").mockResolvedValue({ ok: true });
    wire("Conversations").mockResolvedValue([]);
    wire("ConversationDelete").mockResolvedValue({ ok: true });
    s().newConversation();
  });

  it("opening the conversation already on screen does not cut its answer", async () => {
    let finish = (_: unknown) => {};
    wire("ChatStream").mockImplementation(async (id: string) => {
      emit({ id, type: "delta", text: "par" });
      return new Promise((ok) => { finish = ok; }).then(() => ({ reply: "parcial y final", stopped: false }));
    });
    wire("ConversationGet").mockResolvedValue({ id: "c1", title: "q1", messages: [{ role: "user", content: "q1" }] });
    const asked = s().ask("q1");
    await vi.waitFor(() => expect(shown()).toEqual([["user", "q1"], ["assistant", "par"]]));
    s().setHistory(true);
    await s().openConversation(s().conversationId);
    expect(s().historyOpen).toBe(false);
    expect(shown()).toEqual([["user", "q1"], ["assistant", "par"]]);
    expect(wire("ChatCancel")).not.toHaveBeenCalled();
    finish(null);
    await asked;
    expect(s().busy).toBe(false);
    expect(wire("ConversationSave").mock.calls.at(-1)![1].map((m: { content: string }) => m.content)).toEqual(["q1", "parcial y final"]);
  });

  it("goes on by itself after a page, and by hand it leaves the page copied", async () => {
    h.api.aiSettings.mockResolvedValue({ config: { is_bridge: false } });
    wire("ChatStream").mockResolvedValue({ reply: "Sigo.", stopped: false });
    await s().goOn()();
    expect(wire("ChatStream").mock.calls.at(-1)![2]).toBe(GO_ON);
    expect(s().messages[0]).toMatchObject({ role: "user", content: GO_ON, auto: true });
    s().newConversation();
    h.api.aiSettings.mockResolvedValue({ config: { is_bridge: true } });
    h.api.chatLookup = vi.fn(async () => ({ text: "LA PÁGINA" }));
    wire("ChatStream").mockClear();
    await s().goOn()();
    expect(wire("ChatStream")).not.toHaveBeenCalled();
    expect(h.copyText).toHaveBeenLastCalledWith("LA PÁGINA");
    expect(s()).toMatchObject({ awaitingPaste: true, messages: [{ role: "system" }] });
  });

  it("does not go on in another conversation, nor over something else that was said", async () => {
    h.api.aiSettings.mockResolvedValue({ config: { is_bridge: false } });
    wire("ChatStream").mockResolvedValue({ reply: "Uno.", stopped: false });
    await s().ask("abre");
    let go = s().goOn();
    s().newConversation();
    await go();
    expect(wire("ChatStream")).toHaveBeenCalledTimes(1);
    await s().ask("abre");
    go = s().goOn();
    await s().ask("otra cosa");
    await go();
    expect(wire("ChatStream")).toHaveBeenCalledTimes(3);
  });

  it("stopping before the request leaves does not send it", async () => {
    let saved = (_: unknown) => {};
    wire("ConversationSave").mockImplementationOnce(() => new Promise((ok) => { saved = ok; }));
    const asked = s().ask("q1");
    await s().stop();
    saved({ id: "c1", title: "q1" });
    await asked;
    expect(wire("ChatStream")).not.toHaveBeenCalled();
    expect(s().busy).toBe(false);
    expect(s().messages.at(-1).stopped).toBe(true);
  });

  it("shows the answer as it arrives, saves it and names the conversation", async () => {
    wire("ChatStream").mockImplementation(async (id: string) => {
      emit({ id: "other", type: "delta", text: "ajeno" });
      emit({ id, type: "thinking", text: "mm" });
      emit({ id, type: "delta", text: "Ho" });
      emit({ id, type: "delta", text: "la" });
      return { reply: "Hola", stopped: false };
    });
    await s().ask("  ¿qué tal?  ");
    expect(shown()).toEqual([["user", "¿qué tal?"], ["assistant", "Hola"]]);
    expect(s().messages[1].thinking).toBe("mm");
    expect(s()).toMatchObject({ busy: false, conversationId: "c1", title: "Título" });
    const last = wire("ConversationSave").mock.calls.at(-1);
    expect(last[1].map((m: { content: string }) => m.content)).toEqual(["¿qué tal?", "Hola"]);
    expect(wire("AiTitle")).toHaveBeenCalledWith("c1", "¿qué tal?", "Hola");
  });

  it("sends the previous turns, without notices or errors", async () => {
    wire("ChatStream").mockRejectedValueOnce(new Error("sin red")).mockResolvedValue({ reply: "ok", stopped: false });
    await s().ask("uno");
    expect(s().messages[1]).toMatchObject({ role: "assistant", error: true });
    expect(s().messages[1].content).toContain("sin red");
    await s().ask("dos");
    expect(wire("ChatStream").mock.calls[1][1]).toEqual([{ role: "user", content: "uno" }]);
  });

  it("uses the whole reply when nothing was streamed, and marks a stopped one", async () => {
    wire("ChatStream").mockResolvedValue({ reply: "Entera", stopped: true });
    await s().ask("hola");
    expect(s().messages[1]).toMatchObject({ content: "Entera", stopped: true });
  });

  it("stops the answer being written", async () => {
    let end!: (v: unknown) => void;
    wire("ChatStream").mockImplementation(() => new Promise((r) => { end = r; }));
    const turn = s().ask("hola");
    await vi.waitFor(() => expect(wire("ChatStream")).toHaveBeenCalled());
    await s().stop();
    expect(wire("ChatCancel")).toHaveBeenCalledWith(wire("ChatStream").mock.calls[0][0]);
    end({ reply: "", stopped: true });
    await turn;
    expect(s().busy).toBe(false);
  });

  it("saves the question before the answer arrives", async () => {
    let end!: (v: unknown) => void;
    wire("ChatStream").mockImplementation(() => new Promise((r) => { end = r; }));
    const turn = s().ask("no me pierdas");
    await vi.waitFor(() => expect(wire("ChatStream")).toHaveBeenCalled());
    expect(wire("ConversationSave").mock.calls[0][1].map((m: { content: string }) => m.content)).toEqual(["no me pierdas"]);
    end({ reply: "ok", stopped: false });
    await turn;
  });

  it("copy and paste: copies the prompt, opens the page and takes the answer back", async () => {
    wire("ChatStream").mockResolvedValue({ bridge: true, prompt: "PROMPT", url: "https://claude.ai/new", label: "Claude web" });
    await s().ask("hola");
    expect(h.copyText).toHaveBeenCalledWith("PROMPT");
    expect(h.api.openExternal).toHaveBeenCalledWith("https://claude.ai/new");
    expect(s().awaitingPaste).toBe(true);
    expect(s().messages.at(-1)).toMatchObject({ role: "system" });
    expect(s().messages.at(-1).content).toMatch(/Claude web.*«Pegar respuesta»/s);
    s().pasteReply("  la respuesta ");
    expect(s().awaitingPaste).toBe(false);
    expect(s().messages.at(-1)).toMatchObject({ role: "assistant", content: "la respuesta" });
    await vi.waitFor(() => expect(wire("ConversationSave").mock.calls.at(-1)[1].at(-1).content).toBe("la respuesta"));
  });

  it("copy and paste: says so when it could not copy", async () => {
    h.copyText.mockResolvedValue(false);
    wire("ChatStream").mockResolvedValue({ bridge: true, prompt: "PROMPT", url: "https://claude.ai/new", label: "Claude web" });
    await s().ask("hola");
    expect(s().awaitingPaste).toBe(false);
    expect(h.api.openExternal).not.toHaveBeenCalled();
    expect(s().messages.at(-1).content).toContain("No se pudo copiar");
  });

  it("an answer never lands in, nor renames, the conversation opened meanwhile", async () => {
    let end!: (v: unknown) => void;
    wire("ChatStream").mockImplementation((id: string) => new Promise((r) => { end = r; emit({ id, type: "delta", text: "a medias" }); }));
    wire("ConversationGet").mockResolvedValue({ id: "vieja", title: "Vieja", messages: [{ role: "user", content: "antes", at: 1 }] });
    const turn = s().ask("nueva");
    await vi.waitFor(() => expect(wire("ChatStream")).toHaveBeenCalled());
    await s().openConversation("vieja");
    expect(wire("ChatCancel")).toHaveBeenCalled();
    end({ reply: "tarde", stopped: false });
    await turn;
    expect(shown()).toEqual([["user", "antes"]]);
    expect(s()).toMatchObject({ busy: false, conversationId: "vieja", title: "Vieja" });
    expect(wire("AiTitle")).not.toHaveBeenCalled();
    // What was already written stays in its own conversation.
    const own = wire("ConversationSave").mock.calls.filter((c: unknown[]) => c[0] === "c1").at(-1);
    expect(own[1].map((m: { content: string }) => m.content)).toEqual(["nueva", "a medias"]);
    expect(wire("ConversationSave").mock.calls.some((c: unknown[]) => c[0] === "vieja")).toBe(false);
  });

  it("deleting the open conversation stops it and does not bring it back", async () => {
    let end!: (v: unknown) => void;
    wire("ChatStream").mockImplementation(() => new Promise((r) => { end = r; }));
    const turn = s().ask("bórrame");
    await vi.waitFor(() => expect(wire("ChatStream")).toHaveBeenCalled());
    const saves = wire("ConversationSave").mock.calls.length;
    await s().deleteConversation("c1");
    end({ reply: "tarde", stopped: false });
    await turn;
    expect(wire("ConversationDelete")).toHaveBeenCalledWith("c1");
    expect(wire("ConversationSave").mock.calls.length).toBe(saves);
    expect(s()).toMatchObject({ messages: [], conversationId: null, busy: false });
  });

  it("opens, renames and votes in a saved conversation", async () => {
    wire("ConversationGet").mockResolvedValue({ id: "v", title: "Vieja", messages: [
      { role: "user", content: "a", at: 1 }, { role: "assistant", content: "b", at: 2, thinking: "t", ms: 3, stopped: true, vote: 1 },
    ] });
    await s().openConversation("v");
    expect(s().messages[1]).toMatchObject({ content: "b", thinking: "t", ms: 3, stopped: true, vote: 1 });
    wire("ConversationRename").mockResolvedValue({ ok: true, title: "Otra" });
    await s().renameConversation("v", "Otra");
    expect(s().title).toBe("Otra");
    s().vote(s().messages[1].id, -1);
    expect(s().messages[1].vote).toBe(-1);
    s().vote(s().messages[1].id, -1);
    expect(s().messages[1].vote).toBeUndefined();
  });
});
