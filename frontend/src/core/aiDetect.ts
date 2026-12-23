// What this computer has to offer as an AI: tools installed and model servers running. It only looks: no program is
// started, and the only addresses asked are this computer's own.
import * as path from "node:path";
import { CLAUDE_CODE, LM_STUDIO, OLLAMA, OPENAI_COMPATIBLE } from "./aiClient.js";
import { resolveClaudeExecutable } from "./claudeCode.js";
import { isFile, pathDirs } from "./cliRunner.js";
import { ANTIGRAVITY_CLI, CODEX_CLI, OPENCODE_CLI } from "./localAgentKeys.js";
import { findAgent, type AgentDeps } from "./localAgents.js";

export interface DetectedAi {
  provider: string;
  name: string;
  /** ready: it can be connected now. off: installed, but it has to be started. missing: something has to be installed. */
  state: "ready" | "off" | "missing";
  detail: string;
  base_url?: string;
  models?: string[];
}

export interface DetectDeps extends AgentDeps {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const TOOLS = [
  { provider: CODEX_CLI, name: "Codex" },
  { provider: ANTIGRAVITY_CLI, name: "Antigravity" },
  { provider: OPENCODE_CLI, name: "OpenCode" },
];

const SERVERS = [
  { provider: OLLAMA, name: "Ollama", port: 11434, bin: "ollama", start: "Está instalado pero apagado. Ábrelo o ejecuta `ollama serve`.", empty: "Está encendido, pero sin modelos. Descarga uno, por ejemplo `ollama pull llama3.1`." },
  { provider: LM_STUDIO, name: "LM Studio", port: 1234, bin: "lms", home: ".lmstudio/bin", start: "Está instalado pero apagado. En LM Studio: Developer → Start Server.", empty: "Está encendido, pero sin modelos. Descarga uno en LM Studio." },
  { provider: OPENAI_COMPATIBLE, name: "Jan", port: 1337 },
  { provider: OPENAI_COMPATIBLE, name: "GPT4All", port: 4891 },
  { provider: OPENAI_COMPATIBLE, name: "KoboldCpp", port: 5001 },
  { provider: OPENAI_COMPATIBLE, name: "Servidor local (puerto 8080)", port: 8080 },
  { provider: OPENAI_COMPATIBLE, name: "Servidor local (puerto 8000)", port: 8000 },
];

/** Whether a program is installed, looking also where an app opened from the desktop would not. */
function installed(bin: string, deps: DetectDeps, home?: string): boolean {
  const exists = deps.exists ?? isFile;
  const env = deps.env ?? process.env;
  const win = (deps.platform ?? process.platform) === "win32";
  const p = win ? path.win32 : path.posix;
  const base = win ? env.USERPROFILE : env.HOME;
  const dirs = [...pathDirs(deps), ...(base && home ? [p.join(base, home)] : []), ...(win ? [] : ["/usr/local/bin", "/opt/homebrew/bin"])];
  return dirs.some((d) => exists(p.join(d, win ? `${bin}.exe` : bin)));
}

/** The model ids a server lists, or null when what answers is not a model server. */
async function askModels(url: string, deps: DetectDeps): Promise<string[] | null> {
  try {
    const r = await (deps.fetch ?? fetch)(url, { signal: AbortSignal.timeout(deps.timeoutMs ?? 1200), redirect: "error" });
    if (!r.ok) return null;
    const body = (await r.json()) as { object?: unknown; data?: unknown };
    // Ollama without models answers `data: null`.
    if (body?.object === "list" && body.data === null) return [];
    if (!Array.isArray(body?.data)) return null;
    const ids = body.data.map((m) => (m as { id?: unknown })?.id).filter((id): id is string => typeof id === "string" && id !== "");
    // Those that only compare texts cannot answer: last, so that the first one works.
    return ids.sort((a, b) => Number(/embed/i.test(a)) - Number(/embed/i.test(b)) || a.localeCompare(b));
  } catch {
    return null;
  }
}

export async function detectAi(deps: DetectDeps = {}, claudePath = ""): Promise<DetectedAi[]> {
  const out: DetectedAi[] = [];
  try {
    out.push({ provider: CLAUDE_CODE, name: "Claude Code", state: "ready", detail: resolveClaudeExecutable(claudePath, deps) });
  } catch {
    /* not here */
  }
  for (const t of TOOLS) {
    const exe = findAgent(t.provider, deps);
    if (exe) out.push({ ...t, state: "ready", detail: exe });
    else if (t.provider === ANTIGRAVITY_CLI && installed("antigravity", deps)) {
      out.push({ provider: t.provider, name: "Antigravity (escritorio)", state: "missing", detail: "La app de escritorio no se puede usar desde otra. Instala también su CLI, `agy`, e inicia sesión en él." });
    }
  }
  const servers = await Promise.all(
    SERVERS.map(async (s): Promise<DetectedAi | null> => {
      const base_url = `http://localhost:${s.port}/v1`;
      const models = await askModels(`${base_url}/models`, deps);
      if (models?.length) return { provider: s.provider, name: s.name, state: "ready", detail: `${models.length === 1 ? "1 modelo" : `${models.length} modelos`} · localhost:${s.port}`, base_url, models };
      if (models && s.empty) return { provider: s.provider, name: s.name, state: "off", detail: s.empty };
      if (!models && s.bin && installed(s.bin, deps, s.home)) return { provider: s.provider, name: s.name, state: "off", detail: s.start };
      return null;
    }),
  );
  return [...out, ...servers.filter((s): s is DetectedAi => s !== null)];
}
