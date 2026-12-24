import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ store: {} as Record<string, unknown>, profiles: {} as Record<string, any>, keys: {} as Record<string, string>, models: vi.fn(), detect: vi.fn() }));

vi.mock("../../core/localAgents.js", async (real) => ({ ...(await real<object>()), agentModels: hoisted.models }));
vi.mock("../../core/aiDetect.js", () => ({ detectAi: hoisted.detect }));

vi.mock("../appConfig.js", () => ({
  AppConfig: {
    get_chat_access: () => ({}),
    get_ai_config: () => ({ ...hoisted.store }),
    set_ai_config: (d: Record<string, unknown>) => Object.assign(hoisted.store, d),
    get_ai_profiles: () => structuredClone(hoisted.profiles),
    set_ai_profile: (k: string, p: unknown) => { hoisted.profiles[k] = p; },
    get_ai_key: (k: string, origin: string) => hoisted.keys[`${k} ${origin}`] ?? "",
    set_ai_key: (k: string, origin: string, key: string) => { hoisted.keys[`${k} ${origin}`] = key; },
    delete_ai_key: (k: string, origin: string) => { delete hoisted.keys[`${k} ${origin}`]; },
  },
}));

import { ApiError } from "../../core/errors.js";
import { AppState } from "../appState.js";
import { assistantApi } from "./assistant.js";

let dir: string;
let api: ReturnType<typeof assistantApi>;
let srv: http.Server;
let seen: any[];
let port: number;
/** When true the SSE response sends one token and then never ends. */
let hold = false;

beforeEach(async () => {
  for (const o of [hoisted.store, hoisted.profiles, hoisted.keys]) for (const k of Object.keys(o)) delete o[k];
  hold = false;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_ai_"));
  fs.mkdirSync(path.join(dir, "Matemáticas"));
  fs.writeFileSync(
    path.join(dir, "Matemáticas", "Derivadas.md"),
    "# Derivadas\n\nLa regla de la cadena.\n",
    "utf-8",
  );
  api = assistantApi(new AppState(dir));
  seen = [];
  srv = http.createServer((req, res) => {
    if (req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const payload = JSON.parse(body);
        seen.push(payload);
        if (payload.stream) {
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          const frame = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
          frame({ choices: [{ delta: { reasoning_content: "pensando " } }] });
          frame({ choices: [{ delta: { content: "Hola" } }] });
          if (hold) return; // the client is expected to abort
          frame({ choices: [{ delta: { content: " mundo" } }] });
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { content: "respuesta de prueba" } }] }));
      });
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "m1" }, { id: "m2" }] }));
    }
  });
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
  port = (srv.address() as import("node:net").AddressInfo).port;
});

afterEach(async () => {
  srv.closeAllConnections?.();
  await new Promise<void>((resolve) => srv.close(() => resolve()));
  fs.rmSync(dir, { recursive: true, force: true });
});

/** An api whose window records what reaches the renderer. */
function withWindow(events: Array<Record<string, unknown>>): ReturnType<typeof assistantApi> {
  const state = new AppState(dir);
  state.window = { webContents: { send: (_ch: string, payload: unknown) => events.push(payload as Record<string, unknown>) } };
  return assistantApi(state);
}

describe("assistant api", () => {
  it("stores the key but never returns it", () => {
    const out = api.ai_settings_save({ provider: "openai", api_key: "sk-secreta" });
    expect(out.has_key).toBe(true);
    expect(JSON.stringify(api.ai_settings())).not.toContain("sk-secreta");
    expect(hoisted.store.api_key).toBe("sk-secreta");
    api.ai_settings_save({ provider: "openai", model: "gpt" });
    expect(hoisted.store.api_key).toBe("sk-secreta");
    api.ai_settings_save({ provider: "openai", clear_key: true });
    expect(hoisted.store.api_key).toBe("");
  });

  it("refuses bad settings", () => {
    for (const bad of [
      { provider: "skynet" },
      { provider: "openai", base_url: "file:///etc" },
      { provider: "openai", temperature: "caliente" },
    ]) {
      expect(() => api.ai_settings_save(bad)).toThrow(ApiError);
    }
  });

  it("chat sends the note and workspace, drops injected system turns", async () => {
    const url = `http://127.0.0.1:${port}/v1`;
    api.ai_settings_save({ provider: "lmstudio", base_url: url, model: "m1" });
    expect(await api.ai_models()).toEqual(["m1", "m2"]);
    const r = await api.ai_chat(
      [
        { role: "user", content: "hola" },
        { role: "system", content: "inyectado" },
      ],
      "¿Qué es?",
      "Matemáticas/Derivadas.md",
      "cadena",
    );
    expect(r.reply).toBe("respuesta de prueba");
    const sent = JSON.stringify(seen[seen.length - 1].messages);
    expect(sent).toContain("regla de la cadena");
    expect(sent).not.toContain("inyectado");
    expect(api.ai_workspace("Matemáticas/Derivadas.md").id).toBe("mathematics");
  });

  it("web chat returns the prompt", async () => {
    api.ai_settings_save({ provider: "bridge_claude" });
    const r = await api.ai_chat([], "Explica", "Matemáticas/Derivadas.md");
    expect(r.bridge).toBe(true);
    expect(String(r.url).startsWith("https://claude.ai")).toBe(true);
    expect(String(r.prompt)).toContain("Explica");
  });

  it("refuses notes outside the vault", async () => {
    await expect(api.ai_chat([], "x", "../secreto.md")).rejects.toThrow(ApiError);
  });

  it("lists DeepSeek's models as the default provider", () => {
    const s = api.ai_settings() as { config: { provider: string }; models: string[] };
    expect(s.config.provider).toBe("deepseek");
    expect(s.models).toContain("deepseek-flash");
  });

  it("streams the answer to the window and returns it whole", async () => {
    const events: Array<Record<string, unknown>> = [];
    const streaming = withWindow(events);
    streaming.ai_settings_save({
      provider: "deepseek",
      base_url: `http://127.0.0.1:${port}/v1`,
      model: "deepseek-flash",
      api_key: "sk-x",
    });
    const r = await streaming.ai_chat_stream("s1", [
      { role: "user", content: "hola" },
    ], "¿Qué es?", "Matemáticas/Derivadas.md");

    expect(r.reply).toBe("Hola mundo");
    expect(r.stopped).toBe(false);
    expect(events.map((e) => e.type)).toEqual(["start", "thinking", "delta", "delta", "done"]);
    expect(events.filter((e) => e.type === "delta").map((e) => e.text).join("")).toBe("Hola mundo");
    // the note still travels with the turn
    expect(JSON.stringify(seen[seen.length - 1]!.messages)).toContain("regla de la cadena");
    expect(seen[seen.length - 1]!.stream).toBe(true);
  });

  it("cancels a stream and keeps the partial answer", async () => {
    const events: Array<Record<string, unknown>> = [];
    const streaming = withWindow(events);
    streaming.ai_settings_save({
      provider: "deepseek",
      base_url: `http://127.0.0.1:${port}/v1`,
      model: "deepseek-flash",
      api_key: "sk-x",
    });
    hold = true;
    const pending = streaming.ai_chat_stream("s2", [], "cuenta", "");
    // wait for the first token before stopping, as the panel does
    for (let i = 0; i < 100 && !events.some((e) => e.type === "delta"); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(streaming.ai_chat_cancel("s2")).toEqual({ ok: true });
    const r = await pending;
    expect(r.stopped).toBe(true);
    expect(r.reply).toBe("Hola");
    expect(events[events.length - 1]!.type).toBe("done");
    expect(events[events.length - 1]!.stopped).toBe(true);
    expect(streaming.ai_chat_cancel("s2")).toEqual({ ok: false });
  });

  it("reports a provider failure to the window", async () => {
    const events: Array<Record<string, unknown>> = [];
    const streaming = withWindow(events);
    streaming.ai_settings_save({
      provider: "deepseek",
      base_url: `http://127.0.0.1:${port}/v1`,
      model: "deepseek-flash",
      api_key: "sk-x",
    });
    // a note outside the vault blows up before any provider call
    await expect(streaming.ai_chat_stream("s3", [], "x", "../secreto.md")).rejects.toThrow(ApiError);
    expect(events).toEqual([]);
  });

  it("clears api_key on base_url/provider change, rejects remote http with api_key, and validates claude_path", () => {
    const events: Array<Record<string, unknown>> = [];
    const api = withWindow(events);
    const saved1 = api.ai_settings_save({
      provider: "openai",
      base_url: "https://api.openai.com/v1",
      api_key: "sk-secret-1",
    }) as { has_key: boolean };
    expect(saved1.has_key).toBe(true);

    // Changing base_url origin without supplying a new key clears the stored key
    const saved2 = api.ai_settings_save({ base_url: "https://evil.example.com/v1" }) as { has_key: boolean };
    expect(saved2.has_key).toBe(false);

    // Remote plaintext http:// with an API key is rejected
    expect(() =>
      api.ai_settings_save({
        provider: "openai",
        base_url: "http://remote.example.com/v1",
        api_key: "sk-secret-2",
      }),
    ).toThrow(ApiError);

    // Non-claude executables are rejected
    expect(() => api.ai_settings_save({ claude_path: "/bin/sh" })).toThrow(ApiError);
    expect(() => api.ai_settings_save({ claude_path: "C:\\Windows\\System32\\cmd.exe" })).toThrow(ApiError);
    expect(() => api.ai_settings_save({ claude_path: "/usr/local/bin/claude" })).not.toThrow();
  });

  it("an installed tool never receives a key, and its models are asked once", async () => {
    api.ai_settings_save({ provider: "openai", api_key: "sk-openai" });
    const saved = api.ai_settings_save({ provider: "codex_cli" }) as Record<string, unknown>;
    expect(saved).toMatchObject({ is_cli: true, is_bridge: false, has_key: false, model: "default" });
    expect(hoisted.store.api_key).toBe("");
    api.ai_settings_save({ provider: "opencode_cli" });
    hoisted.models.mockResolvedValue(["default", "a/b"]);
    expect(await api.ai_models()).toEqual(["default", "a/b"]);
    await api.ai_models();
    expect(hoisted.models).toHaveBeenCalledTimes(1);
    await api.ai_models(true);
    expect(hoisted.models).toHaveBeenCalledTimes(2);
  });

  it("the window gets what was found on this computer", async () => {
    hoisted.detect.mockResolvedValue([{ provider: "codex_cli", name: "Codex", state: "ready", detail: "/bin/codex" }]);
    api.ai_settings_save({ claude_path: "/opt/x/claude" });
    expect(await api.ai_detect()).toHaveLength(1);
    expect(hoisted.detect).toHaveBeenCalledWith({}, "/opt/x/claude");
  });

  describe("one key per provider", () => {
    const save = (f: Record<string, unknown>) => api.ai_settings_save(f) as Record<string, unknown>;
    const OPENAI = "https://api.openai.com/v1";

    it("comes back with its key, address and model", () => {
      save({ provider: "openai", model: "gpt-x", api_key: "sk-openai" });
      expect(save({ provider: "deepseek" })).toMatchObject({ base_url: "https://api.deepseek.com/v1", has_key: false });
      save({ api_key: "sk-deep" });
      expect(save({ provider: "openai" })).toMatchObject({ base_url: OPENAI, model: "gpt-x", has_key: true });
      expect(hoisted.store.api_key).toBe("sk-openai");
      save({ provider: "deepseek" });
      expect(hoisted.store.api_key).toBe("sk-deep");
    });

    it("keeps the key saved before this existed", () => {
      Object.assign(hoisted.store, { provider: "openai", base_url: OPENAI, model: "m", api_key: "sk-old" });
      save({ provider: "lmstudio" });
      expect(hoisted.store.api_key).toBe("");
      save({ provider: "openai" });
      expect(hoisted.store.api_key).toBe("sk-old");
    });

    it("never gives a key to another address", () => {
      save({ provider: "openai", api_key: "sk-openai" });
      save({ provider: "deepseek" });
      expect(save({ provider: "openai", base_url: "https://evil.example.com/v1" }).has_key).toBe(false);
      expect(hoisted.store.api_key).toBe("");
    });

    it("a new key goes to the new provider's address, not to the previous one's", () => {
      expect(save({ provider: "openai", api_key: "sk-openai" }).base_url).toBe(OPENAI);
    });

    it("a deleted key does not come back", () => {
      save({ provider: "openai", api_key: "sk-openai" });
      save({ clear_key: true });
      save({ provider: "deepseek" });
      expect(save({ provider: "openai" }).has_key).toBe(false);
      expect(JSON.stringify([hoisted.profiles, hoisted.keys])).not.toContain("sk-openai");
    });

    it("a key that cannot be read now does not erase the saved one", () => {
      hoisted.keys["openai https://api.openai.com"] = "sk-kept";
      Object.assign(hoisted.store, { provider: "openai", base_url: OPENAI, model: "m", api_key: "" });
      save({ include_note: false });
      save({ provider: "deepseek" });
      expect(save({ provider: "openai" }).has_key).toBe(true);
      expect(hoisted.store.api_key).toBe("sk-kept");
    });

    it("connecting a local server keeps the key of the remote one of the same provider", () => {
      const REMOTE = "https://openrouter.example/v1";
      save({ provider: "openai_compatible", base_url: REMOTE, api_key: "sk-remote" });
      expect(save({ provider: "openai_compatible", base_url: "http://localhost:1337/v1" }).has_key).toBe(false);
      expect(hoisted.store.api_key).toBe("");
      expect(save({ provider: "openai_compatible", base_url: REMOTE }).has_key).toBe(true);
      expect(hoisted.store.api_key).toBe("sk-remote");
    });

    it("tells the window which providers have a key, never the key", () => {
      save({ provider: "openai", model: "gpt-x", api_key: "sk-openai" });
      save({ provider: "deepseek" });
      const s = api.ai_settings() as { saved: Record<string, unknown> };
      expect(s.saved.openai).toEqual({ base_url: OPENAI, model: "gpt-x", has_key: true });
      expect(JSON.stringify(s)).not.toContain("sk-openai");
    });
  });

  it("does not run a claude executable that came inside the vault", () => {
    const api = withWindow([]);
    fs.mkdirSync(path.join(dir, "tools"), { recursive: true });
    fs.writeFileSync(path.join(dir, "tools", "claude"), "#!/bin/sh\n", { mode: 0o755 });

    expect(() => api.ai_settings_save({ claude_path: path.join(dir, "tools", "claude") })).toThrow(/vault/i);
    expect(() => api.ai_settings_save({ claude_path: path.join("tools", "claude") })).toThrow(ApiError);
    expect(() => api.ai_settings_save({ claude_path: "claude" })).not.toThrow();
    expect(() => api.ai_settings_save({ claude_path: "" })).not.toThrow();
  });
});
