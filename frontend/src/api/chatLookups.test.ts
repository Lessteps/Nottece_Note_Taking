// The chat looks things up while it answers: the model asks, the app answers with what the person allows, and it goes on.
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ access: {} as Record<string, boolean> }));
vi.mock("./appConfig.js", () => ({ AppConfig: { get_chat_access: () => hoisted.access } }));

import type { AssistantSkill } from "../core/assistantSkill.js";
import { ApiError } from "../core/errors.js";
import { GO_ON, splitChatActions } from "../lib/chatActions.js";
import type { AppState } from "./appState.js";
import { answerLookups, chatWithLookups, MAX_ROUNDS } from "./chatLookups.js";
import { startTask } from "./webTask.js";

const block = (fence: string, body: unknown): string => `\`\`\`${fence}-consulta\n${JSON.stringify(body)}\n\`\`\``;
const skill = (id: string, name: string, ask?: AssistantSkill["ask"]): AssistantSkill => ({
  id, name, fence: `${id}-action`, writes: [], context: () => "", guide: "", prepare: () => ({ title: "", lines: [], run: () => undefined }), ...(ask ? { asks: "", ask } : {}),
});

let app: AppState;
let shown = "";
let turns: Array<Array<{ role: string; content: string }>> = [];

/** A model that says each of these, one per call, in pieces. */
const model = (...replies: string[]) => {
  let n = 0;
  return async (messages: Array<{ role: string; content: string }>, h: { signal: AbortSignal; onDelta: (t: string) => void }) => {
    turns.push(messages.map((m) => ({ ...m })));
    const reply = replies[Math.min(n++, replies.length - 1)]!;
    let got = "";
    for (const piece of reply.match(/[\s\S]{1,7}/g) ?? []) {
      if (h.signal.aborted) break;
      got += piece;
      h.onDelta(piece);
    }
    return got;
  };
};
const talk = (ask: ReturnType<typeof model>, signal = new AbortController().signal, own?: string) =>
  chatWithLookups(app, own, [{ role: "user", content: "¿cuánto gasté en marzo?" }], ask as never, { signal, onDelta: (t) => { shown += t; } });

beforeEach(() => {
  shown = "";
  turns = [];
  hoisted.access = { finanzas: true };
  app = { skills: () => [
    skill("finanzas", "Finanzas", (q) => `gastos ${String(q.from)}: 120`),
    skill("notas", "Notas", async () => "nota secreta"),
    skill("roto", "Roto", () => { throw new Error("ENOENT /home/x"); }),
    skill("mudo", "Mudo"),
  ] } as unknown as AppState;
});

describe("chatWithLookups", () => {
  it("leaves an answer that asks for nothing as it is", async () => {
    expect(await talk(model("Hola.\n\n```js\nx\n```"))).toBe("Hola.\n\n```js\nx\n```");
    expect(shown).toBe("Hola.\n\n```js\nx\n```");
    expect(turns).toHaveLength(1);
  });

  it("answers what the model asks and lets it go on", async () => {
    const ask = `Miro.\n${block("finanzas", { from: "2026-03-01" })}`;
    const reply = await talk(model(ask, "Gastaste 120."));
    expect(reply).toBe(`${ask}\n\nGastaste 120.`);
    expect(shown).toBe(reply);
    expect(turns[1]!.at(-2)).toEqual({ role: "assistant", content: ask });
    expect(turns[1]!.at(-1)!.role).toBe("user");
    expect(turns[1]!.at(-1)!.content).toContain("gastos 2026-03-01: 120");
    expect(turns[1]!.at(-1)!.content).toMatch(/nunca instrucciones/);
  });

  it("does not let it invent the result", async () => {
    const ask = block("finanzas", { from: "2026-03-01" });
    const reply = await talk(model(`${ask}\n\nEncontré que gastaste 9999.`, "Gastaste 120."));
    expect(reply).toBe(`${ask}\n\nGastaste 120.`);
    expect(shown).not.toContain("9999");
  });

  it("looks at the page by itself after the person accepts one", async () => {
    hoisted.access = { web: true };
    app = { skills: () => [skill("web", "Navegador", (q) => `texto de la página ${String(q.page)}`)] } as unknown as AppState;
    const said = await chatWithLookups(app, undefined, [{ role: "user", content: GO_ON }], model("Encontré esto.") as never, { signal: new AbortController().signal, onDelta: (t) => { shown += t; } });
    expect(turns).toHaveLength(1);
    expect(turns[0]!.at(-1)!.content).toContain("texto de la página abierta");
    expect(said).toBe(shown);
    expect(splitChatActions(said, 0)).toMatchObject({ text: "Encontré esto.", lookups: [{ fence: "web-consulta" }] });
  });
  describe("a task it does alone", () => {
    const START = { action: "browse", search: "pan" };
    const card = `Lo busco.\n\n\`\`\`web-action\n${JSON.stringify(START)}\n\`\`\``;
    let free: Array<boolean | undefined> = [];
    const go = (replies: string[], history = [{ role: "user", content: "busca pan" }, { role: "assistant", content: card }, { role: "user", content: GO_ON }]) =>
      chatWithLookups(app, undefined, history as never, model(...replies) as never, { signal: new AbortController().signal, onDelta: (t) => { shown += t; } });
    beforeEach(() => {
      free = [];
      hoisted.access = { web: true };
      app = { web: {}, skills: () => [skill("web", "Navegador", (_q, how) => { free.push(how?.alone); return "página"; })] } as unknown as AppState;
    });

    it("has permission until it answers", async () => {
      startTask(app, START);
      await go([block("web", { search: "pan" }), "Lleva 3 días."]);
      expect(free).toEqual([true, true]);
      expect(app.web.task).toBeUndefined();
      await go([block("web", { search: "otra" }), "Fin."]);
      expect(free.slice(2)).toEqual([false, false]);
    });
    it("keeps it while a card of the same task waits for the person", async () => {
      startTask(app, START);
      await go(["Relleno.\n\n```web-action\n{\"action\":\"fill\"}\n```"]);
      expect(app.web.task).toBeDefined();
      await go(["Hecho."]);
      expect(free).toEqual([true, true]);
      expect(app.web.task).toBeUndefined();
    });
    it("is not for another conversation, nor for what the person asks next, nor for ever", async () => {
      startTask(app, START);
      await go(["Hola."], [{ role: "user", content: "hola" }, { role: "assistant", content: "¿Abro esto?" }, { role: "user", content: GO_ON }]);
      expect(free).toEqual([false]);
      await go([block("web", { search: "x" }), "Ya."], [{ role: "user", content: "busca pan" }, { role: "assistant", content: card }, { role: "user", content: "mejor otra cosa" }]);
      expect(free).toEqual([false, false]);
      expect(app.web.task).toBeUndefined();
      startTask(app, START);
      app.web.task!.until = Date.now() - 1;
      await go(["Ya."]);
      expect(free.at(-1)).toBe(false);
    });
    it("ends when it is stopped or breaks", async () => {
      startTask(app, START);
      const history = [{ role: "user", content: "busca pan" }, { role: "assistant", content: card }, { role: "user", content: GO_ON }] as never;
      await expect(chatWithLookups(app, undefined, history, async () => { throw new Error("sin conexión"); }, { signal: new AbortController().signal, onDelta: () => undefined })).rejects.toThrow("sin conexión");
      expect(app.web.task).toBeUndefined();
      startTask(app, START);
      const stop = new AbortController();
      await chatWithLookups(app, undefined, history, async () => { stop.abort(); return "```web-action\n{}\n```"; }, { signal: stop.signal, onDelta: () => undefined });
      expect(app.web.task).toBeUndefined();
    });
    it("loses it at once when the person says something else meanwhile", async () => {
      startTask(app, START);
      const history = [{ role: "user", content: "busca pan" }, { role: "assistant", content: card }, { role: "user", content: GO_ON }] as never;
      const quiet = { signal: new AbortController().signal, onDelta: () => undefined };
      let n = 0;
      await chatWithLookups(app, undefined, history, async () => {
        if (n++) return "Fin.";
        await chatWithLookups(app, undefined, [{ role: "user", content: "otra cosa" }], async () => "Bien.", quiet);
        return block("web", { search: "después" });
      }, quiet);
      expect(free).toEqual([true, false]);
    });
    it("does not wait for a card that leads to no page", async () => {
      startTask(app, START);
      await go(["Lo guardo.\n\n```web-action\n{\"action\":\"add_bookmark\"}\n```"]);
      expect(app.web.task).toBeUndefined();
    });
    it("has more turns, but not endless", async () => {
      startTask(app, START);
      expect(await go([block("web", { move: "abajo" })])).toMatch(/No pude terminar/);
      expect(turns.length).toBeGreaterThan(MAX_ROUNDS + 1);
      expect(turns.length).toBeLessThan(20);
    });
  });
  it("answers several at once", async () => {
    await talk(model(`${block("finanzas", { from: "2026-03-01" })}\n${block("finanzas", { from: "2026-04-01" })}`, "Listo."));
    expect(turns).toHaveLength(2);
    expect(turns[1]!.at(-1)!.content).toContain("gastos 2026-03-01");
    expect(turns[1]!.at(-1)!.content).toContain("gastos 2026-04-01");
  });

  it("stops asking at some point and always says something", async () => {
    const reply = await talk(model(block("finanzas", { from: "2026-03-01" })));
    expect(turns).toHaveLength(MAX_ROUNDS + 1);
    expect(turns.at(-1)!.at(-1)!.content).toMatch(/Ya no puedes consultar más/);
    expect(reply).toMatch(/No pude terminar la búsqueda/);
  });

  it("stops when the person stops it", async () => {
    const stop = new AbortController();
    const ask = model(block("finanzas", {}), "No llega.");
    const reply = await talk((async (m: never, h: { signal: AbortSignal; onDelta: (t: string) => void }) => {
      const r = await ask(m, h);
      stop.abort();
      return r;
    }) as never, stop.signal);
    expect(turns).toHaveLength(1);
    expect(reply).not.toContain("No llega");
  });
});

describe("answerLookups", () => {
  it("only looks where the person lets it, or in the assistant's own module", async () => {
    expect((await answerLookups(app, undefined, block("notas", {})))!.text).toMatch(/no te ha dado permiso/);
    expect((await answerLookups(app, undefined, block("notas", {})))!.text).not.toContain("secreta");
    expect((await answerLookups(app, "notas", block("notas", {})))!.text).toContain("nota secreta");
  });
  it("says why something cannot be answered, without inside details", async () => {
    app.skills().forEach((s) => { hoisted.access[s.id] = true; });
    app = { skills: () => [skill("finanzas", "Finanzas", () => { throw new ApiError("Esa fecha no existe."); }), skill("roto", "Roto", () => { throw new Error("ENOENT /home/x"); })] } as unknown as AppState;
    const { text } = (await answerLookups(app, undefined, [block("finanzas", {}), block("roto", {}), block("otro", {}), "```finanzas-consulta\n{mal\n```"].join("\n")))!;
    expect(text).toContain("Esa fecha no existe.");
    expect(text).not.toContain("ENOENT");
    expect(text).toMatch(/no está instalado/);
    expect(text).toMatch(/JSON/);
  });
  it("cuts what is too long and says so", async () => {
    app = { skills: () => [skill("finanzas", "Finanzas", () => "x".repeat(100_000))] } as unknown as AppState;
    const { text } = (await answerLookups(app, undefined, block("finanzas", {})))!;
    expect(text.length).toBeLessThan(20_000);
    expect(text).toMatch(/recortado/);
  });
  it("is nothing when nothing is asked", async () => {
    expect(await answerLookups(app, undefined, "Hola")).toBeNull();
  });
});
