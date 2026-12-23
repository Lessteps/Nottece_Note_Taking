import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AIConfig, ANTIGRAVITY_CLI, CLAUDE_CODE, CODEX_CLI, OPENCODE_CLI, PROVIDER_BY_KEY, sendChat, supportsImageInput } from "./aiClient.js";
import { stopAllCli, type SpawnFn } from "./cliRunner.js";
import { agentModels, findAgent, runLocalAgent } from "./localAgents.js";

const msgs = [{ role: "system", content: "SYS" }, { role: "user", content: "hola" }];
const line = (o: unknown) => JSON.stringify(o);

interface Call { cmd: string; args: string[]; opts: { cwd: string; env: NodeJS.ProcessEnv; shell?: boolean }; stdin: string }
/** Plays back an output for each command; `match` tells the calls apart. */
function fake(plays: { match?: string; lines?: string[]; stderr?: string; code?: number }[]) {
  const calls: Call[] = [];
  const spawn: SpawnFn = (cmd, args, o) => {
    const child = new EventEmitter() as EventEmitter & Record<string, unknown>;
    const [stdout, stderr, stdin] = [new PassThrough(), new PassThrough(), new PassThrough()];
    const call: Call = { cmd, args, opts: o as Call["opts"], stdin: "" };
    calls.push(call);
    const play = plays.find((p) => !p.match || args.includes(p.match)) ?? {};
    stdin.on("data", (d) => (call.stdin += d.toString()));
    stdin.on("end", () => setImmediate(() => {
      for (const l of play.lines ?? []) stdout.write(l + "\n");
      if (play.stderr) stderr.write(play.stderr);
      setImmediate(() => child.emit("close", play.code ?? 0));
    }));
    Object.assign(child, { stdout, stderr, stdin, kill: () => { setImmediate(() => child.emit("close", null)); return true; } });
    return child as never;
  };
  return { calls, deps: { spawn, exists: (p: string) => p.startsWith("/bin/"), env: { PATH: "/bin", HOME: "/home/u", OPENAI_API_KEY: "sk-env", CODEX_API_KEY: "sk-env2" }, platform: "linux" as const } };
}
const cfg = (provider: string, model = "default") => new AIConfig({ provider, model });
const FEATURES = ["shell_tool stable true", "apps stable true", "plugins stable false", "in_app_browser removed true", "something_new stable true"];

describe("the installed tools as providers", () => {
  it.each([CLAUDE_CODE, CODEX_CLI, ANTIGRAVITY_CLI, OPENCODE_CLI])("%s needs no key, no address, and is not a bridge", (key) => {
    expect(PROVIDER_BY_KEY[key]).toMatchObject({ cli: true, bridge: false, needs_key: false, needs_url: false });
    expect(cfg(key)).toMatchObject({ is_cli: true, is_bridge: false });
    expect(supportsImageInput(cfg(key))).toBe(false);
  });

  it("the others are not tools", () => {
    expect(cfg("deepseek").is_cli).toBe(false);
    expect(cfg("bridge_antigravity").is_cli).toBe(false);
  });
});

describe("Codex", () => {
  const events = [
    line({ type: "thread.started", thread_id: "t" }),
    line({ type: "item.completed", item: { id: "0", type: "error", message: "aviso", severity: "warning" } }),
    line({ type: "item.completed", item: { id: "1", type: "reasoning", text: "pienso" } }),
    line({ type: "item.completed", item: { id: "2", type: "agent_message", text: "Voy a mirarlo." } }),
    line({ type: "item.completed", item: { id: "3", type: "agent_message", text: "La respuesta" } }),
    line({ type: "turn.completed", usage: {} }),
  ];

  it("runs as a chat with nothing it could touch the computer with", async () => {
    const f = fake([{ match: "features", lines: FEATURES }, { lines: events }]);
    const deltas: string[] = [];
    const thoughts: string[] = [];
    expect(await runLocalAgent(cfg(CODEX_CLI), msgs, { onDelta: (t) => deltas.push(t), onThinking: (t) => thoughts.push(t) }, f.deps)).toBe("La respuesta");
    expect(deltas.join("")).toBe("La respuesta");
    expect(thoughts).toEqual(["pienso"]);
    const run = f.calls[1]!;
    expect(run.cmd).toBe("/bin/codex");
    expect(run.args.slice(0, 2)).toEqual(["exec", "--json"]);
    for (const a of ["--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", "--no-subagents"]) expect(run.args).toContain(a);
    expect(run.args[run.args.indexOf("--sandbox") + 1]).toBe("read-only");
    expect(run.args[run.args.indexOf("--web-search") + 1]).toBe("disabled");
    const off = run.args.filter((_, i) => run.args[i - 1] === "--disable");
    // Only what this version has and still uses: Codex refuses to start on a name it does not know.
    expect(off).toEqual(["shell_tool", "apps", "plugins"]);
    expect(run.args).not.toContain("--model");
    expect(run.args.at(-1)).toBe("-");
    expect(run.args[run.args.indexOf("-C") + 1]).toBe(run.opts.cwd);
    expect(run.stdin).toContain("SYS");
    expect(run.stdin).toContain("hola");
    expect(run.args.join(" ")).not.toContain("hola");
    // The person's subscription, not a key that happens to be in the environment.
    expect(run.opts.env).not.toHaveProperty("OPENAI_API_KEY");
    expect(run.opts.env).not.toHaveProperty("CODEX_API_KEY");
    expect(run.opts.shell).toBeUndefined();
    expect(fs.existsSync(run.opts.cwd) && fs.readdirSync(run.opts.cwd).length > 0).toBe(false);
  });

  it("passes the chosen model", async () => {
    const f = fake([{ match: "features", lines: FEATURES }, { lines: events }]);
    await runLocalAgent(cfg(CODEX_CLI, "gpt-6.2-sol"), msgs, {}, f.deps);
    expect(f.calls[1]!.args[f.calls[1]!.args.indexOf("--model") + 1]).toBe("gpt-6.2-sol");
  });

  it("does not start when its terminal cannot be turned off", async () => {
    const f = fake([{ match: "features", lines: ["apps stable true"] }, { lines: events }]);
    await expect(runLocalAgent(cfg(CODEX_CLI), msgs, {}, f.deps)).rejects.toThrow(/Actualiza Codex/);
    expect(f.calls).toHaveLength(1);
  });

  it.each([
    [{ lines: [line({ type: "turn.failed", error: { message: "You've hit your usage limit" } })], code: 1 }, /límite de uso/],
    [{ stderr: "Error: Not logged in", code: 1 }, /codex login/],
    [{ stderr: "error: unexpected argument '--no-subagents' found", code: 2 }, /Actualiza Codex/],
    [{ stderr: "boom", code: 1 }, /Codex falló: boom/],
    [{ lines: [line({ type: "turn.completed" })] }, /no devolvió ninguna respuesta/],
  ])("explains a failure %#", async (play, why) => {
    const f = fake([{ match: "features", lines: FEATURES }, play]);
    await expect(runLocalAgent(cfg(CODEX_CLI), msgs, {}, f.deps)).rejects.toThrow(why);
  });
});

describe("Antigravity", () => {
  const step = (text: string) => line({ event: "step_update", step_update: { step_type: "agent_response", state: "ACTIVE", text_delta: text } });
  const done = (o: Record<string, unknown>) => line({ event: "result", result: { status: "SUCCESS", ...o } });

  it("sends one message and denies every tool", async () => {
    const f = fake([{ lines: [line({ event: "init", init: {} }), step("Ho"), step("la"), done({ response: "Hola\n" })] }]);
    const deltas: string[] = [];
    expect(await runLocalAgent(cfg(ANTIGRAVITY_CLI, "gemini-4-neon-low"), msgs, { onDelta: (t) => deltas.push(t) }, f.deps)).toBe("Hola");
    expect(deltas).toEqual(["Ho", "la"]);
    const { cmd, args, stdin } = f.calls[0]!;
    expect(cmd).toBe("/bin/agy");
    expect(args[args.indexOf("--model") + 1]).toBe("gemini-4-neon-low");
    for (const a of ["--sandbox", "--disable-slash-commands"]) expect(args).toContain(a);
    expect(args).not.toContain("--dangerously-skip-permissions");
    expect(JSON.parse(args[args.indexOf("--settings") + 1]!)).toEqual({
      permissions: { deny: ["read_file(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "command(*)", "mcp(*)"] },
    });
    const sent = stdin.trim().split("\n").map((l) => JSON.parse(l));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ event: "user" });
    expect(sent[0].message.content).toContain("SYS");
    expect(sent[0].message.content).toContain("hola");
  });

  it("half an answer of a tool that crashed is not an answer", async () => {
    const f = fake([{ lines: [step("half an ans")], stderr: "panic", code: 2 }]);
    await expect(runLocalAgent(cfg(ANTIGRAVITY_CLI), msgs, {}, f.deps)).rejects.toThrow(/Antigravity falló: panic/);
  });

  it("does not take an option for a model", async () => {
    const f = fake([]);
    await expect(runLocalAgent(cfg(ANTIGRAVITY_CLI, "--dangerously-skip-permissions"), msgs, {}, f.deps)).rejects.toThrow(/modelo/);
    expect(f.calls).toHaveLength(0);
  });

  it("explains its errors", async () => {
    const f = fake([{ lines: [line({ event: "result", result: { status: "ERROR", error: "authentication required" } })], code: 1 }]);
    await expect(runLocalAgent(cfg(ANTIGRAVITY_CLI), msgs, {}, f.deps)).rejects.toThrow(/abre una terminal, ejecuta `agy`/);
  });
});

describe("OpenCode", () => {
  const text = (messageID: string, t: string) => line({ type: "text", part: { messageID, type: "text", text: t } });

  it("denies every tool, leaves out the person's own setup and returns the last message", async () => {
    const f = fake([{ lines: [text("m1", "Voy a mirar"), text("m2", "La "), text("m2", "respuesta")] }]);
    expect(await runLocalAgent(cfg(OPENCODE_CLI, "opencode/x"), msgs, {}, f.deps)).toBe("La respuesta");
    const { cmd, args, stdin, opts } = f.calls[0]!;
    expect(cmd).toBe("/bin/opencode");
    for (const a of ["run", "--standalone", "--archived"]) expect(args).toContain(a);
    expect(args[args.indexOf("--model") + 1]).toBe("opencode/x");
    expect(args).not.toContain("--auto");
    const conf = JSON.parse(opts.env.OPENCODE_CONFIG_CONTENT!);
    const deny = [{ action: "*", resource: "*", effect: "deny" }];
    expect(conf.permissions).toEqual(deny);
    expect(conf.agents[args[args.indexOf("--agent") + 1]!].permissions).toEqual(deny);
    expect(conf.share).toBe("disabled");
    expect(opts.env.XDG_CONFIG_HOME).toBe(path.join(opts.cwd, "config"));
    expect(stdin).toContain("SYS");
  });

  it("explains an old version and its own errors", async () => {
    await expect(runLocalAgent(cfg(OPENCODE_CLI), msgs, {}, fake([{ stderr: "Unknown argument: standalone", code: 1 }]).deps)).rejects.toThrow(/Actualiza OpenCode/);
    const f = fake([{ lines: [line({ type: "error", error: { name: "X", data: { message: "Model not found" } } })], code: 1 }]);
    await expect(runLocalAgent(cfg(OPENCODE_CLI), msgs, {}, f.deps)).rejects.toThrow(/Model not found/);
  });
});

describe("finding them", () => {
  it("looks in PATH and in the usual folders, which an app opened from the desktop does not have in PATH", () => {
    const at = (p: string) => ({ exists: (x: string) => x === p, env: { PATH: "/usr/bin", HOME: "/home/u" }, platform: "linux" as const });
    expect(findAgent(CODEX_CLI, at("/usr/bin/codex"))).toBe("/usr/bin/codex");
    expect(findAgent(OPENCODE_CLI, at("/home/u/.opencode/bin/opencode"))).toBe("/home/u/.opencode/bin/opencode");
    expect(findAgent(ANTIGRAVITY_CLI, at("/home/u/.local/bin/agy"))).toBe("/home/u/.local/bin/agy");
    expect(findAgent(CODEX_CLI, at("/nowhere"))).toBeNull();
  });

  it("does not run what a relative PATH entry points to", () => {
    expect(findAgent(CODEX_CLI, { exists: (p) => !p.startsWith("/"), env: { PATH: ".:bin" }, platform: "linux" })).toBeNull();
  });

  it("on Windows uses the real program behind the npm launcher, never a .cmd", () => {
    const npm = "C:\\npm";
    const exe = "C:\\npm\\node_modules\\@openai\\codex\\vendor\\codex.exe";
    const base = { env: { PATH: npm }, platform: "win32" as const, exists: (p: string) => p === `${npm}\\codex.cmd` };
    expect(findAgent(CODEX_CLI, { ...base, findExe: () => exe })).toBe(exe);
    expect(findAgent(CODEX_CLI, { ...base, findExe: () => null })).toBeNull();
  });

  it("says so when the tool is not there", async () => {
    await expect(runLocalAgent(cfg(CODEX_CLI), msgs, {}, { exists: () => false, env: { PATH: "/bin" }, platform: "linux" })).rejects.toThrow(/No se encontró Codex/);
  });

  it("asks each tool for its models", async () => {
    const agy = fake([{ lines: ["Fetching available models...", "gemini-4-neon-high\tGemini Neon (High)", "", "gemini-4-neon-low\tGemini Neon (Low)"] }]);
    expect(await agentModels(ANTIGRAVITY_CLI, agy.deps)).toEqual(["default", "gemini-4-neon-high", "gemini-4-neon-low"]);
    const oc = fake([{ lines: ["opencode/a", "anthropic/b", "Listo"] }]);
    expect(await agentModels(OPENCODE_CLI, oc.deps)).toEqual(["default", "opencode/a", "anthropic/b"]);
    const cx = fake([]);
    expect(await agentModels(CODEX_CLI, cx.deps)).toEqual(["default"]);
    expect(cx.calls).toHaveLength(0);
  });
});

describe.skipIf(process.platform === "win32")("with a real process", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_agent_")); });
  afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(dir, { recursive: true, force: true }); });
  const script = (body: string) => fs.writeFileSync(path.join(dir, "agy"), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

  it("reaches the tool through sendChat", async () => {
    script(`read -r l; echo '{"event":"result","result":{"status":"SUCCESS","response":"real"}}'`);
    vi.stubEnv("PATH", `${dir}:/usr/bin:/bin`);
    expect(await sendChat(cfg(ANTIGRAVITY_CLI), msgs)).toBe("real");
  });

  it("a cancel also stops what the tool started", async () => {
    script(`sleep 60 & echo $! > ${dir}/pid; wait`);
    const ctl = new AbortController();
    const run = runLocalAgent(cfg(ANTIGRAVITY_CLI), msgs, { signal: ctl.signal }, { env: { PATH: `${dir}:/usr/bin:/bin` } });
    await vi.waitFor(() => expect(fs.readFileSync(path.join(dir, "pid"), "utf-8").trim()).not.toBe(""), 5000);
    const pid = Number(fs.readFileSync(path.join(dir, "pid"), "utf-8"));
    ctl.abort();
    expect(await run).toBe("");
    await vi.waitFor(() => expect(alive(pid)).toBe(false), 5000);
  });

  it("a cancel does not leave behind what ignores a polite stop", async () => {
    script(`(trap '' TERM; echo $$ > /dev/null; sh -c 'trap "" TERM; echo $$ > ${dir}/pid; while :; do sleep 0.2; done') >/dev/null 2>&1 </dev/null & wait`);
    const ctl = new AbortController();
    const run = runLocalAgent(cfg(ANTIGRAVITY_CLI), msgs, { signal: ctl.signal }, { env: { PATH: `${dir}:/usr/bin:/bin` } });
    await vi.waitFor(() => expect(fs.readFileSync(path.join(dir, "pid"), "utf-8").trim()).not.toBe(""), 5000);
    const pid = Number(fs.readFileSync(path.join(dir, "pid"), "utf-8"));
    ctl.abort();
    await run;
    await vi.waitFor(() => expect(alive(pid)).toBe(false), 3000);
  });

  it("an answer is not held, nor called late, by a helper that stays open", async () => {
    script(`read -r l; echo '{"event":"result","result":{"status":"SUCCESS","response":"ya"}}'; sleep 20 &`);
    const c = new AIConfig({ provider: ANTIGRAVITY_CLI, model: "default", claude_timeout_s: 2 });
    expect(await runLocalAgent(c, msgs, {}, { env: { PATH: `${dir}:/usr/bin:/bin` } })).toBe("ya");
  });

  it.skipIf(!fs.existsSync("/usr/bin/setsid"))("the limit holds even when something escaped with the output open", async () => {
    script("setsid sleep 6 & sleep 60");
    const c = new AIConfig({ provider: ANTIGRAVITY_CLI, model: "default", claude_timeout_s: 1 });
    const at = Date.now();
    await expect(runLocalAgent(c, msgs, {}, { env: { PATH: `${dir}:/usr/bin:/bin` } })).rejects.toThrow(/tardó más de 1 s/);
    expect(Date.now() - at).toBeLessThan(5000);
  });

  it("closing the app stops what is running", async () => {
    script(`echo $$ > ${dir}/pid; sleep 60`);
    const run = runLocalAgent(cfg(ANTIGRAVITY_CLI), msgs, {}, { env: { PATH: `${dir}:/usr/bin:/bin` } }).catch((e) => e);
    await vi.waitFor(() => expect(fs.readFileSync(path.join(dir, "pid"), "utf-8").trim()).not.toBe(""), 5000);
    const pid = Number(fs.readFileSync(path.join(dir, "pid"), "utf-8"));
    stopAllCli();
    await run;
    expect(alive(pid)).toBe(false);
  });

  it("a tool that never answers is stopped in time", async () => {
    script("sleep 60");
    const c = new AIConfig({ provider: ANTIGRAVITY_CLI, model: "default", claude_timeout_s: 1 });
    await expect(runLocalAgent(c, msgs, {}, { env: { PATH: `${dir}:/usr/bin:/bin` } })).rejects.toThrow(/Antigravity tardó más de 1 s/);
  });
});
