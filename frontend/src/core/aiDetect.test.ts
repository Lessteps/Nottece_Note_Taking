import * as http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { detectAi, type DetectDeps } from "./aiDetect.js";

const none: DetectDeps = { exists: () => false, env: { PATH: "/bin", HOME: "/home/u" }, platform: "linux", fetch: (async () => { throw new Error("ECONNREFUSED"); }) as never };
const only = (...paths: string[]) => (p: string) => paths.includes(p.replace(/\\/g, "/"));
/** Answers like a model server on the given ports, and refuses on the others. */
const servers = (ports: Record<number, unknown>) =>
  vi.fn(async (url: string) => {
    const body = ports[Number(new URL(url).port)];
    if (body === undefined) throw new Error("ECONNREFUSED");
    return new Response(typeof body === "string" ? body : JSON.stringify(body));
  });
const models = (...ids: string[]) => ({ object: "list", data: ids.map((id) => ({ id })) });

describe("the AI tools of this computer", () => {
  it("finds nothing on a computer without them", async () => {
    expect(await detectAi(none)).toEqual([]);
  });

  it("offers each installed tool without running it", async () => {
    const spawn = vi.fn();
    const found = await detectAi({ ...none, spawn: spawn as never, exists: only("/bin/claude", "/bin/codex", "/bin/agy", "/bin/opencode") });
    expect(found.map((f) => [f.provider, f.state])).toEqual([
      ["claude_code", "ready"], ["codex_cli", "ready"], ["antigravity_cli", "ready"], ["opencode_cli", "ready"],
    ]);
    expect(found[1]).toMatchObject({ name: "Codex", detail: "/bin/codex" });
    expect(spawn).not.toHaveBeenCalled();
  });

  it("uses the path of Claude Code the person wrote", async () => {
    const found = await detectAi({ ...none, exists: only("/opt/x/claude") }, "/opt/x/claude");
    expect(found).toMatchObject([{ provider: "claude_code", detail: "/opt/x/claude" }]);
  });

  it("the Antigravity desktop app alone cannot be connected, and says what is missing", async () => {
    const found = await detectAi({ ...none, exists: only("/bin/antigravity") });
    expect(found).toMatchObject([{ provider: "antigravity_cli", name: "Antigravity (escritorio)", state: "missing" }]);
    expect(found[0]!.detail).toMatch(/agy/);
    const both = await detectAi({ ...none, exists: only("/bin/antigravity", "/bin/agy") });
    expect(both.map((f) => f.state)).toEqual(["ready"]);
  });

  it("offers the running servers with their models, and only asks this computer", async () => {
    const fetch = servers({ 11434: models("nomic-embed-text", "llama3.1"), 1234: models("qwen"), 1337: models("jan-1") });
    const found = await detectAi({ ...none, fetch: fetch as never });
    expect(found).toMatchObject([
      { provider: "ollama", name: "Ollama", state: "ready", base_url: "http://localhost:11434/v1", models: ["llama3.1", "nomic-embed-text"] },
      { provider: "lmstudio", state: "ready", models: ["qwen"] },
      { provider: "openai_compatible", name: "Jan", base_url: "http://localhost:1337/v1" },
    ]);
    for (const [url] of fetch.mock.calls) expect(new URL(url).hostname).toBe("localhost");
  });

  it("another program on one of those ports is not an AI", async () => {
    const fetch = servers({ 8080: "<html>", 8000: { data: "x" }, 5001: { ok: true } });
    expect(await detectAi({ ...none, fetch: fetch as never })).toEqual([]);
  });

  it("tells an installed server that is off, or has no models, from one that is ready", async () => {
    expect(await detectAi({ ...none, exists: only("/bin/ollama") })).toMatchObject([{ provider: "ollama", state: "off", detail: expect.stringMatching(/ollama serve/) }]);
    expect(await detectAi({ ...none, exists: only("/home/u/.lmstudio/bin/lms") })).toMatchObject([{ provider: "lmstudio", state: "off" }]);
    expect(await detectAi({ ...none, fetch: servers({ 11434: { object: "list", data: null } }) as never })).toMatchObject([
      { provider: "ollama", state: "off", detail: expect.stringMatching(/ollama pull/) },
    ]);
  });
});

describe("a server that does not answer", () => {
  let srv: http.Server | undefined;
  afterEach(() => { srv?.closeAllConnections?.(); srv?.close(); });

  it("does not hold the search", async () => {
    srv = http.createServer(() => undefined);
    await new Promise<void>((r) => srv!.listen(0, "127.0.0.1", r));
    const port = (srv.address() as AddressInfo).port;
    const at = Date.now();
    expect(await detectAi({ ...none, fetch: ((_u: string, init: RequestInit) => fetch(`http://127.0.0.1:${port}/`, init)) as never, timeoutMs: 150 })).toEqual([]);
    expect(Date.now() - at).toBeLessThan(3000);
  });
});
