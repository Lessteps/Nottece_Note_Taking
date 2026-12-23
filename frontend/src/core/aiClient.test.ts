import { describe, expect, it, vi } from "vitest";
import { withAiSignal } from "./aiAbort.js";
import {
  AI_MODES,
  AIConfig,
  DEEPSEEK,
  PROVIDERS,
  buildBridgePrompt,
  buildMessages,
  isTransientAiError,
  sendChat,
  sendMultimodalChat,
  streamChat,
  supportsImageInput,
} from "./aiClient.js";

describe("AI modes and prompt building", () => {
  it("defines exactly the 6 modes", () => {
    expect(new Set(Object.keys(AI_MODES))).toEqual(
      new Set(["tutor", "socratic", "examiner", "evaluator", "generator", "debugger"]),
    );
  });

  it("defaults to DeepSeek and offers its models", () => {
    expect(new AIConfig().provider).toBe(DEEPSEEK);
    expect(new AIConfig().base_url).toBe("https://api.deepseek.com/v1");
    expect(PROVIDERS[0]!.key).toBe(DEEPSEEK);
    expect(PROVIDERS[0]!.default_models).toContain("deepseek-flash");
    for (const p of PROVIDERS) {
      expect(Array.isArray(p.default_models)).toBe(true);
    }
  });

  it("builds messages with mode and workspace prompt", () => {
    const cfg = new AIConfig({ include_note: true });
    const messages = buildMessages(cfg, [], "¿Cómo resolver esta integral?", {
      note_title: "Cálculo 1",
      note_body: "f(x) = x^2",
      mode: "socratic",
      workspace_prompt: "Act as mathematics tutor.",
    });

    const sysMsg = messages[0]!.content;
    expect(sysMsg).toContain("Modo Socrático");
    expect(sysMsg).toContain("Act as mathematics tutor.");

    const ctxMsg = messages[1]!.content;
    expect(ctxMsg).toContain("Cálculo 1");
    expect(ctxMsg).toContain("f(x) = x^2");

    const userMsg = messages[2]!.content;
    expect(userMsg).toBe("¿Cómo resolver esta integral?");
  });

  it("omits the context message when the note is excluded", () => {
    const cfg = new AIConfig({ include_note: false });
    const messages = buildMessages(cfg, [], "hola", { note_title: "N", note_body: "body" });
    expect(messages).toHaveLength(2);
    expect(messages[1]!.role).toBe("user");
  });

  it("flattens a bridge prompt with role labels", () => {
    const prompt = buildBridgePrompt([
      { role: "system", content: "sys" },
      { role: "user", content: "q" },
      { role: "assistant", content: "a" },
    ]);
    expect(prompt).toBe("sys\n\n---\n\n[Usuario]\nq\n\n---\n\n[Asistente]\na");
  });

  it("round-trips config through dict", () => {
    const cfg = new AIConfig({ provider: "openai", api_key: "sk-x", max_tokens: 42 });
    const back = AIConfig.fromDict(cfg.toDict());
    expect(back.provider).toBe("openai");
    expect(back.api_key).toBe("sk-x");
    expect(back.max_tokens).toBe(42);
    expect(back.is_bridge).toBe(false);
  });
});

/** Serve a fixed list of SSE frames as one fetch response. */
function stubFetch(frames: string[]): () => void {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const frame of frames) controller.enqueue(encoder.encode(frame));
      controller.close();
    },
  });
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } })) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

describe("sendMultimodalChat: solo habla el formato OpenAI", () => {
  const msgs = [{ role: "user" as const, content: [{ type: "text" as const, text: "hola" }, { type: "image_url" as const, image_url: { url: "data:image/png;base64,AAAA" } }] }];

  it.each(["claude_code", "anthropic", "bridge_claude"])("%s se rechaza sin hacer ninguna petición", async (provider) => {
    const original = globalThis.fetch;
    const spy = vi.fn();
    globalThis.fetch = spy as unknown as typeof fetch;
    try {
      const cfg = new AIConfig({ provider, api_key: "k", model: "m" });
      expect(supportsImageInput(cfg)).toBe(false);
      await expect(sendMultimodalChat(cfg, msgs)).rejects.toThrow();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = original;
    }
  });

  it("un proveedor compatible con OpenAI sí envía la petición", async () => {
    const original = globalThis.fetch;
    const spy = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 }));
    globalThis.fetch = spy as unknown as typeof fetch;
    try {
      const cfg = new AIConfig({ provider: "openai", base_url: "https://x.test/v1", api_key: "k", model: "m" });
      expect(supportsImageInput(cfg)).toBe(true);
      await expect(sendMultimodalChat(cfg, msgs)).resolves.toBe("ok");
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("sendChat: el plazo y la cancelación duran hasta leer el cuerpo entero", () => {
  /** A provider that sends the headers, then stalls the body until the request is aborted. */
  const stalledBody = () => {
    const original = globalThis.fetch;
    globalThis.fetch = ((_url: unknown, init?: RequestInit) =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          new Promise<string>((_ok, no) => {
            init?.signal?.addEventListener("abort", () => no(Object.assign(new Error("aborted"), { name: "AbortError" })));
          }),
      })) as unknown as typeof fetch;
    return () => { globalThis.fetch = original; };
  };
  const cfg = () => new AIConfig({ provider: "deepseek", api_key: "k", model: "m" });

  it("cancelar con el cuerpo a medias rechaza con «Cancelado» en vez de quedarse esperando", async () => {
    const restore = stalledBody();
    try {
      const ctl = new AbortController();
      const p = sendChat(cfg(), [{ role: "user", content: "hola" }], { signal: ctl.signal });
      setTimeout(() => ctl.abort(), 10);
      await expect(p).rejects.toThrow(/Cancelado/);
    } finally {
      restore();
    }
  });

  it("también se cancela con la señal de la tarea que la hace, sin pasársela", async () => {
    const restore = stalledBody();
    try {
      const ctl = new AbortController();
      const p = withAiSignal(ctl.signal, () => sendChat(cfg(), [{ role: "user", content: "hola" }]));
      setTimeout(() => ctl.abort(), 10);
      await expect(p).rejects.toThrow(/Cancelado/);
    } finally {
      restore();
    }
  });

  it("el plazo también corta un cuerpo que no termina, y ese fallo es transitorio", async () => {
    const restore = stalledBody();
    try {
      const err = await sendChat(cfg(), [{ role: "user", content: "hola" }], { timeoutMs: 30 }).catch((e) => e);
      expect(String(err.message)).toMatch(/tardó demasiado/);
      expect(isTransientAiError(err)).toBe(true);
    } finally {
      restore();
    }
  });
});

describe("clasificación de errores del proveedor", () => {
  const reply = (status: number) => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => new Response("nope", { status })) as typeof fetch;
    return () => { globalThis.fetch = original; };
  };
  const cfg = () => new AIConfig({ provider: "deepseek", api_key: "k", model: "m" });

  it.each([[401, false], [403, false], [400, false], [408, true], [429, true], [500, true], [503, true]])(
    "HTTP %i: transitorio = %s",
    async (status, transient) => {
      const restore = reply(status);
      try {
        const err = await sendChat(cfg(), [{ role: "user", content: "x" }]).catch((e) => e);
        expect(err.status).toBe(status);
        expect(isTransientAiError(err)).toBe(transient);
      } finally {
        restore();
      }
    },
  );

  it("un fallo de red es transitorio; una cancelación del usuario no", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error("ECONNRESET"); }) as unknown as typeof fetch;
    try {
      expect(isTransientAiError(await sendChat(cfg(), [{ role: "user", content: "x" }]).catch((e) => e))).toBe(true);
      const ctl = new AbortController();
      ctl.abort();
      expect(isTransientAiError(await sendChat(cfg(), [{ role: "user", content: "x" }], { signal: ctl.signal }).catch((e) => e))).toBe(false);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("streaming", () => {
  it("delivers OpenAI-style deltas, reasoning and the whole answer", async () => {
    const restore = stubFetch([
      `data: {"choices":[{"delta":{"reasoning_content":"pienso"}}]}\n\n`,
      `data: {"choices":[{"delta":{"content":"Ho"}}]}\n\n`,
      `data: {"choices":[{"delta":{"content":"la"}}]}\n\n`,
      `data: [DONE]\n\n`,
    ]);
    const deltas: string[] = [];
    const thinking: string[] = [];
    try {
      const text = await streamChat(
        new AIConfig({ provider: DEEPSEEK, api_key: "sk-x" }),
        [{ role: "user", content: "hola" }],
        { onDelta: (t) => deltas.push(t), onThinking: (t) => thinking.push(t) },
      );
      expect(text).toBe("Hola");
      expect(deltas).toEqual(["Ho", "la"]);
      expect(thinking).toEqual(["pienso"]);
    } finally {
      restore();
    }
  });

  it("reassembles a frame split across two reads", async () => {
    const restore = stubFetch([`data: {"choices":[{"delta":{"content":"Ho`, `la"}}]}\n\n`, `data: [DONE]\n\n`]);
    try {
      const text = await streamChat(new AIConfig({ provider: DEEPSEEK }), [{ role: "user", content: "hi" }]);
      expect(text).toBe("Hola");
    } finally {
      restore();
    }
  });

  it("reads Anthropic content_block_delta frames", async () => {
    const restore = stubFetch([
      `event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Ho"}}\n\n`,
      `event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"la"}}\n\n`,
      `event: message_stop\ndata: {"type":"message_stop"}\n\n`,
    ]);
    try {
      const text = await streamChat(new AIConfig({ provider: "anthropic", api_key: "sk-ant-x" }), [
        { role: "user", content: "hi" },
      ]);
      expect(text).toBe("Hola");
    } finally {
      restore();
    }
  });

  it("keeps the partial answer when the caller aborts", async () => {
    const controller = new AbortController();
    // A real fetch rejects the pending read when its signal aborts; the stub
    // has to do the same or the reader would hang forever.
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(`data: {"choices":[{"delta":{"content":"parcial"}}]}\n\n`));
        controller.signal.addEventListener("abort", () => c.error(new Error("aborted")));
      },
    });
    const original = globalThis.fetch;
    globalThis.fetch = (async () => new Response(body, { status: 200 })) as typeof fetch;
    try {
      const text = await streamChat(
        new AIConfig({ provider: DEEPSEEK }),
        [{ role: "user", content: "hi" }],
        {
          signal: controller.signal,
          onDelta: () => controller.abort(),
        },
      );
      expect(text).toBe("parcial");
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("sendChat: cancelar y vencer el tiempo de verdad", () => {
  const hangingFetch = () => {
    const original = globalThis.fetch;
    let seen: AbortSignal | undefined;
    globalThis.fetch = ((_url: unknown, init?: RequestInit) =>
      new Promise((_ok, no) => {
        seen = init?.signal ?? undefined;
        init?.signal?.addEventListener("abort", () => no(Object.assign(new Error("aborted"), { name: "AbortError" })));
      })) as typeof fetch;
    return { restore: () => { globalThis.fetch = original; }, signal: () => seen };
  };

  it("con una AbortSignal aborta la petición y rechaza con «Cancelado»", async () => {
    const f = hangingFetch();
    try {
      const ctl = new AbortController();
      const p = sendChat(new AIConfig({ provider: "deepseek", api_key: "k", model: "m" }), [{ role: "user", content: "hola" }], { signal: ctl.signal });
      setTimeout(() => ctl.abort(), 10);
      await expect(p).rejects.toThrow(/Cancelado/);
      expect(f.signal()!.aborted).toBe(true);
      await expect(sendChat(new AIConfig({ provider: "deepseek", api_key: "k", model: "m" }), [], { signal: ctl.signal })).rejects.toThrow(/Cancelado/);
    } finally {
      f.restore();
    }
  });

  it("con timeoutMs vence antes del tiempo del proveedor y lo dice", async () => {
    const f = hangingFetch();
    try {
      await expect(sendChat(new AIConfig({ provider: "deepseek", api_key: "k", model: "m" }), [{ role: "user", content: "hola" }], { timeoutMs: 30 })).rejects.toThrow(/tardó demasiado/);
      expect(f.signal()!.aborted).toBe(true);
    } finally {
      f.restore();
    }
  });

  it("postJson/listModels/streamChat handle invalid JSON, HTTP errors, trailing SSE lines, and stream idle timeouts", async () => {
    const { AIError, listModels, streamChat } = await import("./aiClient.js");
    const original = globalThis.fetch;
    try {
      // 1) postJson invalid JSON -> AIError
      globalThis.fetch = (async () => new Response("<html>bad</html>", { status: 200 })) as typeof fetch;
      await expect(sendChat(new AIConfig({ provider: "deepseek", api_key: "k", model: "m" }), [{ role: "user", content: "x" }])).rejects.toBeInstanceOf(AIError);

      // 2) listModels HTTP 401 -> AIError
      globalThis.fetch = (async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 })) as typeof fetch;
      await expect(listModels(new AIConfig({ provider: "deepseek", api_key: "k", model: "m" }))).rejects.toBeInstanceOf(AIError);

      // 3) streamChat flushes trailing SSE line without trailing newline
      const enc = new TextEncoder();
      globalThis.fetch = (async () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"Hola"}}]}\n'));
              c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"!"}}]}'));
              c.close();
            },
          }),
          { status: 200 },
        )) as typeof fetch;
      const reply = await streamChat(new AIConfig({ provider: "deepseek", api_key: "k", model: "m" }), [{ role: "user", content: "hi" }]);
      expect(reply).toBe("Hola!");

      // 4) streamChat idle timeout -> AIError
      const f = hangingFetch();
      try {
        await expect(
          streamChat(new AIConfig({ provider: "deepseek", api_key: "k", model: "m" }), [{ role: "user", content: "hi" }], { timeoutMs: 25 }),
        ).rejects.toThrow(/tardó demasiado/);
      } finally {
        f.restore();
      }
    } finally {
      globalThis.fetch = original;
    }
  });
});
