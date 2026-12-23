import { afterEach, describe, expect, it, vi } from "vitest";
import { ANTHROPIC, AIConfig, DEEPSEEK, OPENAI, OPENAI_COMPATIBLE, PROVIDER_BY_KEY, listModels, sendChat, streamChat } from "./aiClient.js";
import { anthropicBody, openAiBody, THINKING_ROOM } from "./aiRequest.js";

const msgs = [{ role: "system", content: "SYS" }, { role: "user", content: "hola" }];
const claude = (model: string, extra = {}) => new AIConfig({ provider: ANTHROPIC, base_url: "https://api.anthropic.com/v1", model, api_key: "k", ...extra });
const openai = (model: string, extra = {}) => new AIConfig({ provider: OPENAI, base_url: "https://api.openai.com/v1", model, api_key: "k", ...extra });

function reply(body: unknown, status = 200) {
  const f = vi.fn(async (_url: string, _init?: RequestInit) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", f);
  return f;
}
const sse = (...events: unknown[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");

afterEach(() => vi.unstubAllGlobals());

describe("Claude requests", () => {
  it.each(["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-4-7", "claude-fable-5-2", "claude-future-9"])(
    "%s gets no temperature and has room to think", (model) => {
      const b = anthropicBody(claude(model), msgs);
      expect(b).not.toHaveProperty("temperature");
      expect(b.max_tokens).toBe(1500 + THINKING_ROOM);
    });

  it.each(["claude-sonnet-4-6", "claude-opus-4-6", "claude-haiku-4-5", "claude-haiku-4-5-20251001", "claude-3-haiku-20240307"])(
    "%s keeps its temperature (at most 1) and its limit", (model) => {
      expect(anthropicBody(claude(model, { temperature: 1.6 }), msgs)).toMatchObject({ temperature: 1, max_tokens: 1500 });
    });

  it("sends the system prompt apart, and none when there is none", () => {
    expect(anthropicBody(claude("claude-opus-5-6"), msgs)).toMatchObject({ system: "SYS", messages: [{ role: "user", content: "hola" }] });
    expect(anthropicBody(claude("claude-opus-5-6"), [msgs[1]!])).not.toHaveProperty("system");
  });

  it("explains a refusal instead of returning an empty answer", async () => {
    reply({ content: [], stop_reason: "refusal" });
    await expect(sendChat(claude("claude-opus-5-6"), msgs)).rejects.toThrow(/no quiso responder/);
    reply(sse({ type: "message_delta", delta: { stop_reason: "refusal" } }));
    await expect(streamChat(claude("claude-opus-5-6"), msgs)).rejects.toThrow(/no quiso responder/);
  });

  it("both ways of asking send that body", async () => {
    const f = reply({ content: [{ type: "thinking", thinking: "" }, { type: "text", text: "hola" }], stop_reason: "end_turn" });
    expect(await sendChat(claude("claude-opus-5-6"), msgs)).toBe("hola");
    const g = reply(sse({ type: "content_block_delta", delta: { type: "text_delta", text: "hola" } }));
    expect(await streamChat(claude("claude-opus-5-6"), msgs)).toBe("hola");
    for (const call of [f, g]) expect(JSON.parse(String(call.mock.calls[0]![1]!.body))).not.toHaveProperty("temperature");
  });

  it("lists the models of the account", async () => {
    const f = reply({ data: [{ id: "claude-opus-5-6" }, { id: "claude-haiku-5-5" }] });
    expect(await listModels(claude("x"))).toEqual(["claude-haiku-5-5", "claude-opus-5-6"]);
    expect(f.mock.calls[0]![0]).toBe("https://api.anthropic.com/v1/models?limit=1000");
    expect(f.mock.calls[0]![1]!.headers).toMatchObject({ "x-api-key": "k", "anthropic-version": "2023-06-01" });
  });
});

describe("OpenAI requests", () => {
  it.each(["gpt-6-luna", "gpt-6.2-sol", "gpt-5.4-mini", "o3"])("%s uses max_completion_tokens and no temperature", (model) => {
    const b = openAiBody(openai(model), msgs, false);
    expect(b).not.toHaveProperty("temperature");
    expect(b).not.toHaveProperty("max_tokens");
    expect(b.max_completion_tokens).toBe(1500 + THINKING_ROOM);
  });

  it("gpt-4o keeps its temperature", () => {
    expect(openAiBody(openai("gpt-4o-mini"), msgs, false)).toMatchObject({ temperature: 0.7, max_completion_tokens: 1500 });
  });

  it.each([
    new AIConfig({ provider: DEEPSEEK }),
    new AIConfig({ provider: OPENAI_COMPATIBLE, base_url: "http://localhost:8000/v1", model: "gpt-6-luna" }),
    openai("gpt-6-luna", { base_url: "https://proxy.example.com/v1" }),
  ])("other servers keep the usual format", (cfg) => {
    const b = openAiBody(cfg, msgs, true);
    expect(b).toMatchObject({ temperature: 0.7, max_tokens: 1500, stream: true });
    expect(b).not.toHaveProperty("max_completion_tokens");
  });
});

describe("answers and errors", () => {
  const cfg = new AIConfig({ api_key: "k" });

  it("an answer cut before its first word says what to change", async () => {
    reply(sse({ choices: [{ delta: { reasoning_content: "hmm" } }] }, { choices: [{ delta: {}, finish_reason: "length" }] }));
    await expect(streamChat(cfg, msgs)).rejects.toThrow(/Máx\. tokens/);
  });

  it("a cut answer with text is still an answer", async () => {
    reply(sse({ choices: [{ delta: { content: "hola" } }] }, { choices: [{ delta: {}, finish_reason: "length" }] }));
    expect(await streamChat(cfg, msgs)).toBe("hola");
  });

  it("sendChat still returns the empty answer: its callers retry with a bigger budget", async () => {
    reply({ choices: [{ message: { content: "" }, finish_reason: "length" }] });
    expect(await sendChat(cfg, msgs)).toBe("");
  });

  it.each([[401, /API key/], [404, /modelo/]])("HTTP %i is explained and keeps the detail", async (status, why) => {
    reply("detalle del servidor", status);
    const e = await sendChat(cfg, msgs).catch((x) => x);
    expect(e.message).toMatch(why);
    expect(e.message).toContain(`HTTP ${status}: detalle del servidor`);
    expect(e.status).toBe(status);
  });
});

it("offers no model that is retired or about to be", () => {
  expect(PROVIDER_BY_KEY[OPENAI]!.default_models.join()).not.toMatch(/gpt-4o/);
  expect(PROVIDER_BY_KEY[ANTHROPIC]!.default_models).toEqual(["claude-sonnet-5-6", "claude-opus-5-6", "claude-haiku-5-5"]);
  for (const k of [OPENAI, ANTHROPIC]) expect(PROVIDER_BY_KEY[k]!.default_models).toContain(PROVIDER_BY_KEY[k]!.default_model);
});
