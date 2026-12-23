/**
 * Skill Gym API endpoints (v3.1):
 * - `skill_gym_generate` / `skill_gym_grade`: Optional qualitative AI feedback & template expansion.
 * - `skill_gym_errors`: Returns ONLY unresolved programming errors (excludes math/english/general!).
 * - `skill_gym_record_error` / `skill_gym_resolve_error`: Deterministic error tracking (no-op in Testing Mode).
 * - `skill_gym_events_read` / `skill_gym_event_append`: Append-only JSONL persistence in `.notevault/estudio/skill_gym_events.jsonl` (no-op in Testing Mode).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { AIConfig, sendChat } from "../../core/aiClient.js";
import { ApiError } from "../../core/errors.js";
import { SkillGymCustomBankStore, SkillGymEventStore, type RawGymEvent } from "../../core/skillGymStore.js";
import { StudyErrorManager, type StudyError } from "../../core/studyErrorManager.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";
import { moduleAssets } from "../moduleAssets.js";

const PROGRAMMING_SUBJECTS = new Set(["programacion", "programación", "programming", "code", "databases", "sql", "frontend", "backend"]);
const NON_PROGRAMMING_RE = /^(math|matem|english|ingl|general|physics|history)/i;
const VALID_LOGIC_FN_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const MAX_LOGIC_CODE_BYTES = 65_536;
const LOGIC_TIMEOUT_MS = 2_000;
const LOGIC_WORKER_HARD_TIMEOUT_MS = 2_500;

const LOGIC_WORKER_SOURCE = `
"use strict";
const vm = require("node:vm");
const { parentPort, workerData } = require("node:worker_threads");

const { userCode, fnName, args, timeoutMs } = workerData;
// No host object may enter the context: from any of them, \`x.constructor.constructor\` is the
// host Function, which reaches \`process\` and child_process. A new context brings its own Math,
// JSON, Array, Map... and the arguments travel as a JSON string parsed inside it.
const sandbox = Object.create(null);
sandbox.__nv_args_json = JSON.stringify(args);

try {
  const ctx = vm.createContext(sandbox, {
    codeGeneration: { strings: false, wasm: false },
    microtaskMode: "afterEvaluate",
  });
  const script = new vm.Script(
    '"use strict";\\nconst __nv_args = JSON.parse(__nv_args_json);\\n' + userCode + '\\n;if (typeof ' + fnName + ' !== "function") { throw new Error("MISSING_FN"); } ' + fnName + '(...__nv_args);',
    { filename: "logic-gym.js" },
  );
  const raw = script.runInContext(ctx, { timeout: timeoutMs });
  let value = raw;
  try {
    value = raw === undefined ? undefined : JSON.parse(JSON.stringify(raw));
  } catch {
    value = String(raw);
  }
  parentPort.postMessage({ ok: true, value });
} catch (err) {
  const msg = err && err.message === "MISSING_FN"
    ? "Required function \`" + fnName + "(...)\` was not found."
    : (err && err.message ? String(err.message) : String(err));
  parentPort.postMessage({ ok: false, error: msg });
}
`;

function resolvePgliteAssetDir(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "../dist/assets"),
    path.resolve(here, "../node_modules/@electric-sql/pglite/dist"),
    path.resolve(process.cwd(), "node_modules/@electric-sql/pglite/dist"),
  ];
  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        const files = fs.readdirSync(dir);
        if (
          files.some((f) => /^pglite(?:-[^/\\]+)?\.wasm$/.test(f)) &&
          files.some((f) => /^initdb(?:-[^/\\]+)?\.wasm$/.test(f)) &&
          files.some((f) => /^pglite(?:-[^/\\]+)?\.data$/.test(f))
        ) {
          return dir;
        }
      }
    } catch {
      continue;
    }
  }
  return null;
}

/** Reads one of the database files: they come with the Mentor module, or with the app when it is built in. */
function readPgliteAsset(pattern: RegExp): Uint8Array {
  const own = [...moduleAssets].find(([key]) => pattern.test(path.posix.basename(key)))?.[1];
  const dir = own ? null : resolvePgliteAssetDir();
  const match = dir && fs.readdirSync(dir).find((f) => pattern.test(f));
  const buf = own ?? (match ? fs.readFileSync(path.join(dir, match)) : null);
  if (!buf) throw new ApiError(`Missing PGlite asset matching ${pattern.source}.`);
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

async function runAiPrompt(_app: AppState, system: string, prompt: string): Promise<{ raw: string }> {
  const cfg = AIConfig.fromDict(AppConfig.get_ai_config());
  if (cfg.is_bridge || (cfg.info.needs_key && !cfg.api_key.trim())) {
    throw new ApiError("Configura tu API Key en Ajustes de IA o usa los canales Prompt Agente / Chat Web.");
  }
  const raw = await sendChat(cfg, [
    { role: "system", content: system },
    { role: "user", content: prompt },
  ]);
  return { raw };
}

export interface GymErrorPayload {
  id: string;
  category: string;
  topic: string;
  discipline: string;
  skill: string;
  explanation: string;
  fix_en: string;
  repeat_count: number;
  last_seen: string;
  blocksPromotion: boolean;
}

function isProgrammingError(e: StudyError): boolean {
  const subj = (e.subject || "").toLowerCase().trim();
  const disc = (e.discipline || "").toLowerCase().trim();
  const topic = (e.topic || "").toLowerCase().trim();
  if (NON_PROGRAMMING_RE.test(subj) || NON_PROGRAMMING_RE.test(disc) || NON_PROGRAMMING_RE.test(topic)) {
    return false;
  }
  return PROGRAMMING_SUBJECTS.has(subj) || e.mode === "skill_gym" || disc.startsWith("db.") || disc === "databases" || disc === "logic" || disc === "frontend" || disc === "backend" || disc === "tooling";
}

function toGymError(e: StudyError): GymErrorPayload {
  return {
    id: e.id,
    category: e.category || "logical",
    topic: e.topic || "",
    discipline: e.discipline || e.subject || "",
    skill: e.skill || e.topic || "",
    explanation: e.explanation || e.description_en || "",
    fix_en: e.fix_en || "",
    repeat_count: Math.max(1, Number(e.repeat_count) || 1),
    last_seen: e.last_seen || e.occurred_at || "",
    blocksPromotion: e.mode === "skill_gym" || e.mode === "deterministic",
  };
}

export function skillGymApi(app: AppState) {
  return {
    async skill_gym_generate(prompt: string): Promise<{ raw: string }> {
      return await runAiPrompt(
        app,
        "You are NoteVault's Adaptive Skill Gym author. Return ONLY one valid JSON object matching the requested schema.",
        String(prompt || ""),
      );
    },

    async skill_gym_grade(prompt: string): Promise<{ raw: string }> {
      return await runAiPrompt(
        app,
        "You are NoteVault's qualitative Skill Gym coach. Provide concise Spanish feedback (your note never overrides deterministic tests).",
        String(prompt || ""),
      );
    },

    skill_gym_errors(): { errors: GymErrorPayload[] } {
      try {
        if (!app.root) return { errors: [] };
        const mgr = new StudyErrorManager(app.root);
        const list = mgr.errors(null, null, true).filter(isProgrammingError);
        list.sort((a, b) => (b.repeat_count || 1) - (a.repeat_count || 1));
        return { errors: list.slice(0, 40).map(toGymError) };
      } catch {
        return { errors: [] };
      }
    },

    skill_gym_record_error(payload: {
      category?: string;
      discipline: string;
      skill: string;
      topic: string;
      wrongAnswer: string;
      explanation: string;
      fix?: string;
    }): { ok: boolean; skipped?: boolean; error?: GymErrorPayload } {
      if (AppConfig.get_mentor_testing_mode()) return { ok: true, skipped: true };
      if (!app.root) return { ok: false };
      const mgr = new StudyErrorManager(app.root);
      const saved = mgr.recordError(
        payload.category || "implementation",
        "programacion",
        payload.topic || payload.skill,
        String(payload.wrongAnswer || "").slice(0, 600),
        {
          explanation: payload.explanation || "",
          discipline: payload.discipline || "databases",
          skill: payload.skill || "",
          mode: "skill_gym",
          description_en: payload.explanation || "",
          fix_en: payload.fix || "",
        },
      );
      return { ok: true, error: toGymError(saved) };
    },

    skill_gym_resolve_error(errorId: string): { ok: boolean; skipped?: boolean } {
      if (AppConfig.get_mentor_testing_mode()) return { ok: true, skipped: true };
      if (!app.root || !errorId) return { ok: false };
      const mgr = new StudyErrorManager(app.root);
      mgr.markResolved(errorId, true);
      return { ok: true };
    },

    skill_gym_events_read(): { events: RawGymEvent[] } {
      try {
        if (!app.root) return { events: [] };
        const store = new SkillGymEventStore(app.root);
        return { events: store.readAll() };
      } catch {
        return { events: [] };
      }
    },

    skill_gym_event_append(event: RawGymEvent): { ok: boolean; skipped?: boolean; event?: RawGymEvent } {
      if (AppConfig.get_mentor_testing_mode()) return { ok: true, skipped: true, event };
      if (!app.root) return { ok: false };
      const store = new SkillGymEventStore(app.root);
      const saved = store.append(event);
      return { ok: true, event: saved };
    },

    skill_gym_custom_bank_read(): { exercises: Record<string, unknown>[] } {
      try {
        if (!app.root) return { exercises: [] };
        const store = new SkillGymCustomBankStore(app.root);
        return { exercises: store.readAll() };
      } catch {
        return { exercises: [] };
      }
    },

    skill_gym_custom_bank_add(exercise: Record<string, unknown>): { ok: boolean; skipped?: boolean } {
      if (AppConfig.get_mentor_testing_mode()) return { ok: true, skipped: true };
      if (!app.root) return { ok: false };
      const store = new SkillGymCustomBankStore(app.root);
      store.add(exercise);
      return { ok: true };
    },

    skill_gym_pglite_assets(): { pgliteWasm: Uint8Array; initdbWasm: Uint8Array; fsBundle: Uint8Array } {
      return {
        pgliteWasm: readPgliteAsset(/^pglite(?:-[^/\\]+)?\.wasm$/),
        initdbWasm: readPgliteAsset(/^initdb(?:-[^/\\]+)?\.wasm$/),
        fsBundle: readPgliteAsset(/^pglite(?:-[^/\\]+)?\.data$/),
      };
    },

    async skill_gym_logic_run(input: {
      userCode: string;
      fnName: string;
      args: unknown[];
    }): Promise<{ ok: boolean; value?: unknown; error?: string }> {
      if (!input || typeof input !== "object") {
        return { ok: false, error: "Invalid execution payload." };
      }
      const userCode = typeof input.userCode === "string" ? input.userCode : "";
      if (Buffer.byteLength(userCode, "utf-8") > MAX_LOGIC_CODE_BYTES) {
        return { ok: false, error: "Code exceeds maximum allowed size (64 KB)." };
      }
      const fnName = typeof input.fnName === "string" ? input.fnName : "";
      if (!VALID_LOGIC_FN_NAME.test(fnName)) {
        return { ok: false, error: "Invalid function name." };
      }
      if (!Array.isArray(input.args)) {
        return { ok: false, error: "Arguments must be an array." };
      }

      let safeArgs: unknown[];
      try {
        safeArgs = JSON.parse(JSON.stringify(input.args)) as unknown[];
      } catch {
        return { ok: false, error: "Arguments must be JSON-serializable." };
      }

      return new Promise((resolve) => {
        let settled = false;
        const finish = (res: { ok: boolean; value?: unknown; error?: string }) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(res);
        };

        let worker: Worker;
        try {
          worker = new Worker(LOGIC_WORKER_SOURCE, {
            eval: true,
            workerData: { userCode, fnName, args: safeArgs, timeoutMs: LOGIC_TIMEOUT_MS },
            // An allocation loop must die in the worker, not grow the app's memory until the timeout.
            resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32 },
          });
        } catch (err) {
          finish({ ok: false, error: err instanceof Error ? err.message : String(err) });
          return;
        }

        const timer = setTimeout(() => {
          void worker.terminate().catch(() => {});
          finish({ ok: false, error: "Execution timed out (possible infinite loop)." });
        }, LOGIC_WORKER_HARD_TIMEOUT_MS);

        worker.once("message", (msg: { ok: boolean; value?: unknown; error?: string }) => {
          void worker.terminate().catch(() => {});
          finish(msg && typeof msg === "object" && "ok" in msg ? msg : { ok: false, error: "Malformed worker response." });
        });
        worker.once("error", (err) => {
          void worker.terminate().catch(() => {});
          finish({ ok: false, error: err instanceof Error ? err.message : String(err) });
        });
        worker.once("exit", (code) => {
          if (!settled) {
            finish({ ok: false, error: code === 0 ? "Worker exited without a result." : `Worker exited with code ${code}.` });
          }
        });
      });
    },
  };
}
