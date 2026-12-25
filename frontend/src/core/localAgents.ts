// The AI tools the person already has installed and signed in to: Codex, Antigravity and OpenCode (Claude Code has its
// own file). The app runs the program as its maker ships it and never sees its credentials.
//
// They are coding agents, so each one is closed down to a plain chat: no terminal, no files, no web, no plugins, and an
// empty private folder to work in. Checked against a fake model that asks for a tool:
//   Codex 0.180     --disable takes the terminal away; --sandbox read-only stays as a second barrier. An unknown name
//                   makes it exit, so the list is cut to what `codex features list` answers. What cannot be taken away:
//                   opening an image to look at it, and the person's global AGENTS.md. The provider's hint says so.
//   OpenCode 2.6    `permissions` denies everything. Version 1 used another format, but it does not know --standalone
//                   and stops before asking anything.
//   Antigravity 1.6 `--settings` denies every action; what would need an approval is refused in this mode anyway.
import * as fs from "node:fs";
import * as path from "node:path";
import { AIError, type ChatMessage, type StreamHandlers } from "./aiClient.js";
import { DEFAULT_TIMEOUT_S, serializeMessages } from "./claudeCode.js";
import { ANTIGRAVITY_CLI, CODEX_CLI, OPENCODE_CLI } from "./localAgentKeys.js";
import { isFile, pathDirs, runCli, withWorkDir, type CliDeps, type CliOutcome } from "./cliRunner.js";

export interface AgentDeps extends CliDeps {
  /** Looks for a program inside an npm package (Windows). */
  findExe?: (dir: string, name: string) => string | null;
}

/** What a tool has answered so far. */
interface Answer {
  /** Already shown while it was being written. */
  streamed: string;
  /** The whole answer, for the tools that give it complete. */
  final: string;
  error: string;
}

interface Agent {
  label: string;
  bin: string;
  /** npm package, whose launcher on Windows is a .cmd. */
  pkg?: string;
  /** Its own folder inside the home, besides the usual ones. */
  home?: string;
  login: string;
  args: (model: string, cwd: string, features: string[]) => string[];
  env?: (env: NodeJS.ProcessEnv, cwd: string) => void;
  stdin?: (text: string) => string;
  read: (o: any, a: Answer, h: StreamHandlers) => void;
  models?: { args: string[]; pick: RegExp };
}

const DEFAULT_MODEL = "default";
const withModel = (model: string): string[] => (model ? ["--model", model] : []);

const CODEX_TERMINAL = "shell_tool";
const CODEX_OFF = [CODEX_TERMINAL, "apps", "plugins", "hooks", "browser_use", "computer_use", "image_generation", "in_app_browser", "goals"];

const DENY_ALL = [{ action: "*", resource: "*", effect: "deny" }];
const OPENCODE_CONFIG = JSON.stringify({
  share: "disabled",
  update: "disable",
  default_agent: "chat",
  permissions: DENY_ALL,
  agents: { chat: { mode: "primary", description: "Chat", permissions: DENY_ALL } },
});
/** Without the person's own configuration: its rules, plugins and servers are for their code, not for their notes. */
const openCodeEnv = (env: NodeJS.ProcessEnv, cwd: string): void => {
  env.OPENCODE_CONFIG_CONTENT = OPENCODE_CONFIG;
  env.XDG_CONFIG_HOME = path.join(cwd, "config");
  delete env.OPENCODE_CONFIG;
  delete env.OPENCODE_CONFIG_DIR;
};

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const errorText = (v: any): string => text(v) || text(v?.message) || text(v?.data?.message) || text(v?.name);

const AGENTS: Record<string, Agent> = {
  [CODEX_CLI]: {
    label: "Codex",
    bin: "codex",
    pkg: "@openai/codex",
    login: "abre una terminal y ejecuta `codex login`",
    args: (model, cwd, features) => [
      "exec", "--json", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check",
      "--sandbox", "read-only", "--web-search", "disabled", "--no-subagents",
      ...CODEX_OFF.filter((f) => features.includes(f)).flatMap((f) => ["--disable", f]),
      "-C", cwd, ...withModel(model), "-",
    ],
    env: (env) => {
      delete env.OPENAI_API_KEY;
      delete env.CODEX_API_KEY;
    },
    read: (o, a, h) => {
      if (o.type === "item.completed" && o.item?.type === "agent_message") a.final = text(o.item.text);
      else if (o.type === "item.completed" && o.item?.type === "reasoning" && text(o.item.text)) h.onThinking?.(o.item.text);
      else if (o.type === "turn.failed") a.error = errorText(o.error);
      else if (o.type === "error") a.error ||= errorText(o);
    },
  },
  [ANTIGRAVITY_CLI]: {
    label: "Antigravity",
    bin: "agy",
    login: "abre una terminal, ejecuta `agy` una vez e inicia sesión",
    args: (model) => [
      "--input-format", "stream-json", "--output-format", "stream-json", "--sandbox", "--disable-slash-commands",
      "--settings", JSON.stringify({ permissions: { deny: ["read_file", "write_file", "read_url", "execute_url", "command", "mcp"].map((x) => `${x}(*)`) } }),
      ...withModel(model),
    ],
    stdin: (content) => JSON.stringify({ event: "user", message: { content } }) + "\n",
    read: (o, a, h) => {
      const step = o.event === "step_update" ? o.step_update : null;
      if (step?.step_type === "agent_response" && text(step.text_delta)) {
        a.streamed += step.text_delta;
        h.onDelta?.(step.text_delta);
      } else if (o.event === "result") {
        if (o.result?.status === "SUCCESS") a.final = text(o.result.response).trim();
        else a.error = errorText(o.result?.error) || text(o.result?.status);
      }
    },
    models: { args: ["models"], pick: /^([\w.-]+)\t/ },
  },
  [OPENCODE_CLI]: {
    label: "OpenCode",
    bin: "opencode",
    pkg: "opencode-ai",
    home: ".opencode/bin",
    login: "abre una terminal, ejecuta `opencode` e inicia sesión con tu proveedor",
    args: (model) => ["run", "--standalone", "--format", "json", "--archived", "--title", "NoteVault", "--agent", "chat", ...withModel(model)],
    env: openCodeEnv,
    read: (() => {
      const last = new WeakMap<Answer, string>();
      return (o, a) => {
        if (o.type === "text") {
          // One message can come in several parts; a new message replaces what the model said on the way.
          const id = text(o.part?.messageID);
          a.final = last.get(a) === id ? a.final + text(o.part?.text) : text(o.part?.text);
          last.set(a, id);
        } else if (o.type === "error") a.error = errorText(o.error);
      };
    })(),
    models: { args: ["models", "--standalone"], pick: /^([\w.-]+\/\S+)$/ },
  },
};

// ── Finding the program ────────────────────────────────────────────────────

/** npm keeps the real program somewhere inside the package, and where depends on the version. */
function findExeInside(dir: string, name: string): string | null {
  let level = [dir];
  for (let depth = 0; depth < 8 && level.length; depth++) {
    const next: string[] = [];
    for (const d of level) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(d, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (e.isFile() && e.name.toLowerCase() === name) return path.join(d, e.name);
        if (e.isDirectory()) next.push(path.join(d, e.name));
      }
    }
    level = next.slice(0, 200);
  }
  return null;
}

/** The program of a tool, or null. It only looks: nothing is run. */
export function findAgent(key: string, deps: AgentDeps = {}): string | null {
  const agent = AGENTS[key];
  if (!agent) return null;
  const exists = deps.exists ?? isFile;
  const env = deps.env ?? process.env;
  const dirs = pathDirs(deps);
  if ((deps.platform ?? process.platform) === "win32") {
    const p = path.win32;
    if (env.APPDATA) dirs.push(p.join(env.APPDATA, "npm"));
    if (env.USERPROFILE) dirs.push(p.join(env.USERPROFILE, ".local", "bin"));
    for (const d of dirs) {
      const exe = p.join(d, `${agent.bin}.exe`);
      if (exists(exe)) return exe;
      if (agent.pkg && exists(p.join(d, `${agent.bin}.cmd`))) {
        const real = (deps.findExe ?? findExeInside)(p.join(d, "node_modules", ...agent.pkg.split("/")), `${agent.bin}.exe`);
        if (real) return real;
      }
    }
    return null;
  }
  // An app opened from the desktop does not get the PATH of the terminal.
  if (env.HOME) {
    for (const d of [".local/bin", ".npm-global/bin", ".bun/bin", ...(agent.home ? [agent.home] : [])]) dirs.push(path.posix.join(env.HOME, d));
  }
  dirs.push("/usr/local/bin", "/opt/homebrew/bin");
  return dirs.map((d) => path.posix.join(d, agent.bin)).find(exists) ?? null;
}

// ── Running it ─────────────────────────────────────────────────────────────

const notFound = (label: string): string => `No se encontró ${label} en este equipo. Instálalo, inicia sesión y pulsa «Buscar de nuevo» en Ajustes > IA.`;

function explain(agent: Agent, raw: string): string {
  const t = raw.trim();
  if (/unexpected argument|unknown (?:argument|flag|option|setting|feature|configuration)|unrecognized|flag provided but not defined/i.test(t)) {
    return `Esta versión de ${agent.label} no es compatible. Actualiza ${agent.label} y vuelve a probar.\n${t.slice(0, 300)}`;
  }
  if (/usage limit|rate limit|limit reached|quota|overloaded|\b429\b/i.test(t)) return `Se alcanzó el límite de uso de tu cuenta en ${agent.label}. ${t.slice(0, 300)}`;
  if (/not logged in|log ?in|sign(?:ed)? ?in|authenticat|unauthorized|credentials|\b401\b/i.test(t)) return `${agent.label} no tiene la sesión iniciada: ${agent.login}.`;
  return t ? `${agent.label} falló: ${t.slice(0, 600)}` : `${agent.label} no devolvió ninguna respuesta.`;
}

interface Launch { args: string[]; stdin: string; timeoutS: number; signal?: AbortSignal; onLine: (l: string) => void }

function launch(key: string, cwd: string, deps: AgentDeps, run: Launch): Promise<CliOutcome> {
  const agent = AGENTS[key]!;
  const exe = findAgent(key, deps);
  if (!exe) throw new AIError(notFound(agent.label));
  const env: NodeJS.ProcessEnv = { ...(deps.env ?? process.env) };
  agent.env?.(env, cwd);
  return runCli({ ...run, label: agent.label, notFound: notFound(agent.label), exe, cwd, env, tree: true, spawn: deps.spawn });
}

/** The parts of Codex this version has and still uses, from Codex itself. */
async function codexFeatures(cwd: string, deps: AgentDeps, signal?: AbortSignal): Promise<string[] | null> {
  const names: string[] = [];
  const out = await launch(CODEX_CLI, cwd, deps, {
    args: ["features", "list"], stdin: "", timeoutS: 20, signal,
    onLine: (l) => {
      const m = /^(\w+)\s+(.+?)\s+(?:true|false)\s*$/.exec(l);
      if (m && m[2] !== "removed") names.push(m[1]!);
    },
  });
  if (out.aborted) return null;
  if (!names.includes(CODEX_TERMINAL)) throw new AIError(explain(AGENTS[CODEX_CLI]!, "unknown feature: shell_tool"));
  return names;
}

export async function runLocalAgent(
  cfg: { provider: string; model: string; claude_timeout_s: number },
  messages: ChatMessage[],
  handlers: StreamHandlers = {},
  deps: AgentDeps = {},
): Promise<string> {
  const agent = AGENTS[cfg.provider];
  if (!agent) throw new AIError("Proveedor desconocido.");
  const { system, prompt } = serializeMessages(messages);
  const content = `${system ? `${system}\n\n` : ""}Responde solo con texto: aquí no tienes herramientas, archivos ni internet.\n\n---\n\n${prompt}`;
  const model = cfg.model.trim() === DEFAULT_MODEL ? "" : cfg.model.trim();

  if (model.startsWith("-")) throw new AIError(`Ese no es un modelo de ${agent.label}. Pulsa «Buscar modelos» en Ajustes > IA y elige otro.`);

  return withWorkDir(agent.label, "notevault-ai-", async (cwd) => {
    const features = cfg.provider === CODEX_CLI ? await codexFeatures(cwd, deps, handlers.signal) : [];
    if (!features) return "";
    const answer: Answer = { streamed: "", final: "", error: "" };
    const out = await launch(cfg.provider, cwd, deps, {
      args: agent.args(model, cwd, features),
      stdin: agent.stdin ? agent.stdin(content) : content,
      timeoutS: Number(cfg.claude_timeout_s) > 0 ? Number(cfg.claude_timeout_s) : DEFAULT_TIMEOUT_S,
      signal: handlers.signal,
      onLine: (l) => {
        let o: unknown;
        try {
          o = JSON.parse(l);
        } catch {
          return; // notices of the tool, not part of the answer
        }
        if (o && typeof o === "object") agent.read(o, answer, handlers);
      },
    });
    const whole = answer.final || answer.streamed;
    if (out.aborted) return whole;
    // Half an answer of a tool that crashed is not an answer.
    if (!whole || out.code !== 0 || (answer.error && !answer.final)) throw new AIError(explain(agent, answer.error || (out.code === 0 ? "" : out.stderr || `código de salida ${out.code}`)));
    if (!answer.streamed) handlers.onDelta?.(whole);
    return whole;
  });
}

/** The models a tool offers. "default" is the one the person has chosen in it. */
export async function agentModels(key: string, deps: AgentDeps = {}): Promise<string[]> {
  const agent = AGENTS[key]!;
  const found: string[] = [];
  const list = agent.models;
  if (list) {
    await withWorkDir(agent.label, "notevault-ai-", async (cwd) => {
      const out = await launch(key, cwd, deps, {
        args: list.args, stdin: "", timeoutS: 30,
        onLine: (l) => { const m = list.pick.exec(l.trimEnd()); if (m) found.push(m[1]!); },
      });
      if (!found.length) throw new AIError(explain(agent, out.stderr));
    });
  }
  return [DEFAULT_MODEL, ...found];
}
