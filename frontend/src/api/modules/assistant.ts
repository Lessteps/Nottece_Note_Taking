// Ported from notevault_app/webapp/modules/assistant.py
// Asistente: chat about the open note with a local server, an API, or a web
// chat through the clipboard. The API key is stored in AppConfig and never
// returned to the renderer: settings only report whether one is set.

import * as fs from "node:fs";
import * as path from "node:path";
import {
  AIConfig,
  AIError,
  BRIDGE_URLS,
  PROVIDER_BY_KEY,
  PROVIDERS,
  buildBridgePrompt,
  buildMessages,
  listModels,
  sendChat,
  streamChat,
  type ChatMessage,
} from "../../core/aiClient.js";
import { applyAssistantAction, planAssistantAction } from "../../core/assistantActions.js";
import { buildModeContext, FILES_MODE, isVaultMode, MODE_SKILLS } from "../../core/assistantModes.js";
import { detectFileKind } from "../../core/fileKind.js";
import { parseFrontmatter } from "../../core/frontmatter.js";
import { clearExerciseIndexCache } from "../../core/practice/exerciseIndex.js";
import { readSkillTemplates } from "../../core/practice/skillTemplates.js";
import { findAncestorTopicManifest } from "../../core/practice/topic.js";
import { catalogFor } from "../../core/practice/skillSelection.js";
import { WorkspaceManager } from "../../core/workspaceManager.js";
import { detectAi, type DetectedAi } from "../../core/aiDetect.js";
import { ApiError } from "../../core/errors.js";
import { CUT_MSG } from "../../core/aiRequest.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";
import { chatWithLookups } from "../chatLookups.js";
import { endTask } from "../webTask.js";
import { chatSkillsPrompt, mustMayPropose } from "../chatSkillsPrompt.js";
import { oneLine } from "../common.js";
import { ChangeStore } from "../../core/mentor/planChange.js";
import { PLAN_ID_RE } from "../../core/mentor/plan.js";
import { generationBusy } from "./generationLock.js";
import { clearStudySnapshotCache } from "./study.js";
import { formatDate } from "../../core/dates.js";

const MAX_HISTORY = 40;
const MAX_TEXT = 60_000;

function publicCfg(cfg: AIConfig): Record<string, unknown> {
  return {
    provider: cfg.provider,
    base_url: cfg.base_url,
    model: cfg.model,
    has_key: Boolean(cfg.api_key),
    temperature: cfg.temperature,
    max_tokens: cfg.max_tokens,
    include_note: cfg.include_note,
    is_bridge: cfg.is_bridge,
    is_cli: cfg.is_cli,
    claude_path: cfg.claude_path,
    claude_timeout_s: cfg.claude_timeout_s,
  };
}

function hasHost(url: string): boolean {
  try {
    return !!new URL(url).host;
  } catch {
    return false;
  }
}
function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}
function schemeOf(url: string): string {
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(url);
  return m ? m[1]!.toLowerCase() : "";
}

/** Whose permission the files of the vault have. */
const NOTES = { id: "notas", name: "Notas" };

export function assistantApi(app: AppState) {
  /** Choosing a file lets the chat read it; writing in it needs the permission, which is the one of the Notes module. */
  const mayWrite = (): boolean => app.notesProvider !== null && AppConfig.get_chat_access()[NOTES.id] === true;
  const mustMayWrite = (): void => {
    if (!app.notesProvider) throw new ApiError("Para que el chat cambie los archivos de tu bóveda, instala Notas desde la Tienda.");
    mustMayPropose(NOTES);
  };

  const aiCfg = (): AIConfig => AIConfig.fromDict(AppConfig.get_ai_config());

  const toolModels = new Map<string, string[]>();

  /** Cancels in-flight streamed answers, keyed by the id the renderer sent. */
  const streams = new Map<string, AbortController>();

  /** Push one stream event to the window (no-op when there is no window). */
  const emit = (data: Record<string, unknown>): void => {
    const win = app.window as
      | { webContents?: { send: (channel: string, payload: unknown) => void } }
      | null;
    win?.webContents?.send("nv-ai-stream", data);
  };

  /** Everything ai_chat and ai_chat_stream need before touching a provider. */
  const chatMessages = (
    history: unknown,
    question: string,
    noteRel: string,
    selection: string,
    mode = "",
    folders: string[] = [],
    files: string[] = [],
    acts = false,
  ): ChatMessage[] => {
    if (!Array.isArray(history)) throw new ApiError("Historial inválido.");
    const q = String(question || "").trim().slice(0, MAX_TEXT);
    if (!q) throw new ApiError("Escribe una pregunta.");
    const clean: ChatMessage[] = [];
    for (const m of history.slice(-MAX_HISTORY)) {
      if (m && typeof m === "object") {
        const role = (m as Record<string, unknown>).role;
        if (role === "user" || role === "assistant") {
          clean.push({
            role,
            content: String((m as Record<string, unknown>).content || "").slice(0, MAX_TEXT),
          });
        }
      }
    }
    let title = "";
    let body = "";
    let wsPrompt = "";
    if (noteRel) {
      const p = app.resolve(noteRel);
      const raw = fs.readFileSync(p, "utf-8");
      const parsed = parseFrontmatter(raw);
      const fm = parsed[0];
      body = parsed[1];
      title = path.parse(p).name;
      const ws = new WorkspaceManager(app.root).detectForPath(
        noteRel,
        fm && typeof fm === "object" ? fm : {},
      );
      wsPrompt = ws.id !== "general" ? ws.system_prompt || "" : "";
    }
    const vaultMode = isVaultMode(mode) ? mode : "";
    if (vaultMode) mustMayWrite();
    const picked = readSelectedFiles(files);
    // The selected file is what the assistant works on: its folder and topic drive the skills and the matrix.
    const focus = picked[0]?.path ?? noteRel;
    const workspace = vaultMode
      ? modeContext(vaultMode, focus, folders, picked)
      : picked.length || folders.length
        ? selectionContext(folders, picked)
        : "";
    return buildMessages(aiCfg(), clean, q, {
      note_title: title,
      note_body: body,
      selection: String(selection || "").slice(0, MAX_TEXT),
      // The modes that write files have their own protocol.
      workspace_prompt: [wsPrompt, workspace, acts && !vaultMode ? chatSkillsPrompt(app) : ""].filter(Boolean).join("\n\n"),
      ...(vaultMode ? { mode: vaultMode } : picked.length && mayWrite() ? { mode: FILES_MODE } : {}),
    });
  };

  /** The open topic's competency matrix and the catalogue with what each skill suits. */
  const matrixContext = (noteRel: string): string => {
    if (!noteRel) return "No note is open, so there is no topic.";
    const found = findAncestorTopicManifest(app.resolve(noteRel), app.root);
    if (!found) return "The open note is not inside a topic.";
    const m = found.manifest;
    const current = m.plan
      ? Object.entries(m.plan).map(([skill, c]) => `${skill}=${c[0]}/${c[1]}/${c[2]}`).join(", ")
      : `${m.skills.join(", ")} (no AI plan yet: default requirement)`;
    const catalog = catalogFor(m.subject)
      .map((s) => `- ${s.id}: ${s.label} - suits ${s.topicTypes.join("/")}; difficulties ${s.allowedDifficulties.join(",")}`)
      .join("\n");
    return [
      `Topic folder: ${app.rel(found.topicFolder)}`,
      `Topic: ${m.title} (subject ${m.subject}${m.topic_type ? `, type ${m.topic_type}` : ""}${m.branch ? `, English branch ${m.branch}` : ""})`,
      `Current matrix (skill=easy/medium/hard): ${current}`,
      `Catalogue:\n${catalog}`,
    ].join("\n");
  };

  /** Folders the user pointed the chat at that really exist (vault-relative, POSIX). */
  const existingFolders = (folders: string[]): string[] =>
    folders
      .slice(0, 8)
      .map((f) => f.replace(/\\/g, "/").replace(/^\/+|\/+$/g, ""))
      .filter((f) => {
        try {
          return !!f && fs.statSync(app.resolve(f, { allowRoot: true })).isDirectory();
        } catch {
          return false;
        }
      });

  /** The files the user selected, read and classified: the model never has to ask for them, and their kind decides the skills. */
  const readSelectedFiles = (files: string[]) =>
    files.slice(0, 6).flatMap((f) => {
      try {
        const abs = app.resolve(f.replace(/\\/g, "/").replace(/^\/+/, ""));
        if (!fs.statSync(abs).isFile() || !/\.(md|canvas)$/i.test(abs)) return [];
        const rel = app.rel(abs).replace(/\\/g, "/");
        const raw = fs.readFileSync(abs, "utf-8");
        const info = detectFileKind(rel, raw);
        const cap = /\.canvas$/i.test(rel) ? 14_000 : 12_000;
        return [{ path: rel, label: info.label, content: raw.slice(0, cap), truncated: raw.length > cap, skills: info.skills }];
      } catch {
        return [];
      }
    });

  /** No mode: which folders and files are selected, plus ONLY the skills that fit those files (their kind decides). */
  const selectionContext = (folders: string[], picked: ReturnType<typeof readSelectedFiles>): string => {
    const wanted = new Set(picked.flatMap((p) => p.skills));
    const skills = picked.length ? readSkillTemplates(app.root, picked[0]!.path).filter((s) => wanted.has(s.title)) : [];
    return buildModeContext({ skills, whole: [...wanted], folders: existingFolders(folders), files: picked, readOnly: !mayWrite() });
  };

  /** The vault's skills and, for a new topic, the area being worked on. */
  const modeContext = (mode: string, noteRel: string, folders: string[] = [], picked: ReturnType<typeof readSelectedFiles> = []): string => {
    let areaFolder = "";
    let areaTopics: string[] = [];
    if (noteRel) {
      let dir = noteRel.includes("/") ? noteRel.slice(0, noteRel.lastIndexOf("/")) : "";
      const isTopicDir = (d: string): boolean => {
        try {
          return fs.readdirSync(app.resolve(d, { allowRoot: true })).some((f) => f.toLowerCase().endsWith(".practica.md"));
        } catch {
          return false;
        }
      };
      if (dir && isTopicDir(dir)) dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
      if (dir) {
        areaFolder = dir;
        try {
          areaTopics = fs
            .readdirSync(app.resolve(dir, { allowRoot: true }), { withFileTypes: true })
            .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !e.name.startsWith("_"))
            .map((e) => e.name);
        } catch {
          areaTopics = [];
        }
      }
    }
    const noteFolder = noteRel.includes("/") ? noteRel.slice(0, noteRel.lastIndexOf("/")) : "";
    return buildModeContext({ skills: readSkillTemplates(app.root, noteRel), whole: isVaultMode(mode) ? MODE_SKILLS[mode] : [], areaFolder, areaTopics, noteFolder, matrix: mode === "matriz" ? matrixContext(noteRel) : undefined, folders: existingFolders(folders), files: picked });
  };

  /** A structured reply (a whole syllabus as JSON) does not fit the chat's small token budget. */
  const configFor = (mode: string): AIConfig => {
    const cfg = aiCfg();
    return isVaultMode(mode) && cfg.max_tokens < 12_000
      ? new AIConfig({ ...cfg.toDict(), max_tokens: 12_000 })
      : cfg;
  };

  return {
    ai_settings(): Record<string, unknown> {
      const cfg = aiCfg();
      return {
        config: publicCfg(cfg),
        models: cfg.info.default_models,
        saved: Object.fromEntries(
          Object.entries(AppConfig.get_ai_profiles()).map(([k, p]) => [k, { base_url: p.base_url, model: p.model, has_key: Boolean(AppConfig.get_ai_key(k, originOf(p.base_url))) }]),
        ),
        providers: PROVIDERS.map((p) => ({
          key: p.key,
          label: p.label,
          hint: p.hint,
          needs_key: p.needs_key,
          needs_url: p.needs_url,
          default_url: p.default_url,
          default_model: p.default_model,
          default_models: p.default_models,
          bridge: p.bridge,
          cli: p.cli,
        })),
      };
    },

    ai_settings_save(fields: unknown): Record<string, unknown> {
      if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
        throw new ApiError("Datos inválidos.");
      }
      const f = fields as Record<string, unknown>;
      const cfg = aiCfg();
      const prev = { provider: cfg.provider, base_url: cfg.base_url, model: cfg.model, api_key: cfg.api_key };
      const prevOrigin = originOf(prev.base_url);
      const provider = (f.provider as string) ?? cfg.provider;
      if (!(provider in PROVIDER_BY_KEY)) throw new ApiError("Proveedor desconocido.");
      cfg.provider = provider;
      const known = AppConfig.get_ai_profiles()[provider];
      if (provider !== prev.provider) {
        const info = PROVIDER_BY_KEY[provider]!;
        cfg.base_url = known?.base_url || info.default_url || cfg.base_url;
        cfg.model = known?.model || info.default_model || cfg.model;
      }
      if ("base_url" in f) {
        const url = oneLine(f.base_url, 300);
        if (url && (!["http", "https"].includes(schemeOf(url)) || !hasHost(url))) {
          throw new ApiError("La URL debe empezar por http:// o https://");
        }
        cfg.base_url = url || PROVIDER_BY_KEY[provider]!.default_url;
      }
      if ("model" in f) {
        cfg.model = oneLine(f.model, 200) || PROVIDER_BY_KEY[provider]!.default_model;
      }
      const nextOrigin = originOf(cfg.base_url);
      const endpointChanged = cfg.provider !== prev.provider || (prevOrigin !== "" && nextOrigin !== prevOrigin);
      const takesKey = nextOrigin !== "" && !cfg.is_cli && !cfg.is_bridge;
      if (f.clear_key) {
        cfg.api_key = "";
      } else if (f.api_key) {
        cfg.api_key = oneLine(f.api_key, 400);
      } else if (endpointChanged || !cfg.api_key) {
        // A key only goes back to the address it was saved for.
        cfg.api_key = takesKey ? AppConfig.get_ai_key(provider, nextOrigin) : "";
      }
      if (cfg.api_key && cfg.base_url) {
        try {
          const parsed = new URL(cfg.base_url);
          const host = parsed.hostname.toLowerCase();
          const loopback = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
          if (parsed.protocol === "http:" && !loopback) {
            throw new ApiError("No se permite enviar una API key por http:// fuera de localhost. Usa https://.");
          }
        } catch (err) {
          if (err instanceof ApiError) throw err;
        }
      }
      if ("temperature" in f) {
        const t = Number(f.temperature);
        if (!Number.isFinite(t)) throw new ApiError("Temperatura inválida.");
        cfg.temperature = Math.max(0, Math.min(2, t));
      }
      if ("max_tokens" in f) {
        const n = Number(f.max_tokens);
        if (!Number.isFinite(n)) throw new ApiError("Máximo de tokens inválido.");
        cfg.max_tokens = Math.max(64, Math.min(32_000, Math.trunc(n)));
      }
      if ("claude_path" in f) {
        const cp = oneLine(f.claude_path, 500);
        if (cp && !/^claude(\.(exe|cmd|bat))?$/i.test(path.basename(cp.replace(/\\/g, "/")))) {
          throw new ApiError("Ruta de Claude Code inválida: debe apuntar al ejecutable claude.");
        }
        // The app runs this file: it may be "claude" (found on PATH) or an absolute path, but never
        // one inside the vault, whose content can arrive from someone else through a sync.
        if (cp && /[\\/]/.test(cp)) {
          if (!path.isAbsolute(cp)) throw new ApiError("Ruta de Claude Code inválida: usa una ruta absoluta o solo «claude».");
          const real = (p: string) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
          const rel = path.relative(real(app.root), real(cp));
          if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) {
            throw new ApiError("Claude Code no puede ejecutarse desde dentro del vault.");
          }
        }
        cfg.claude_path = cp;
      }
      if ("claude_timeout_s" in f) {
        const n = Number(f.claude_timeout_s);
        if (Number.isFinite(n)) cfg.claude_timeout_s = Math.max(10, Math.min(1800, Math.trunc(n)));
      }
      if ("include_note" in f) cfg.include_note = Boolean(f.include_note);
      // The previous one is remembered too: it may have been saved before each provider kept its own. An empty key is
      // never written over a saved one: it can be a keyring that is locked now.
      if (prev.provider !== cfg.provider) AppConfig.set_ai_profile(prev.provider, { base_url: prev.base_url, model: prev.model });
      if (prev.api_key && prevOrigin) AppConfig.set_ai_key(prev.provider, prevOrigin, prev.api_key);
      if (f.clear_key) AppConfig.delete_ai_key(cfg.provider, nextOrigin);
      else if (cfg.api_key && takesKey) AppConfig.set_ai_key(cfg.provider, nextOrigin, cfg.api_key);
      AppConfig.set_ai_profile(cfg.provider, { base_url: cfg.base_url, model: cfg.model });
      AppConfig.set_ai_config(cfg.toDict());
      return publicCfg(cfg);
    },

    /** The installed tools and running servers this computer has. */
    async ai_detect(): Promise<DetectedAi[]> {
      return detectAi({}, aiCfg().claude_path);
    },

    async ai_models(refresh = false): Promise<string[]> {
      try {
        const cfg = aiCfg();
        if (!cfg.is_cli) return await listModels(cfg);
        // Asking an installed tool starts a program: once is enough, unless the person asks again.
        const key = `${cfg.provider}\n${cfg.claude_path}`;
        const known = refresh ? undefined : toolModels.get(key);
        if (known) return known;
        const found = await listModels(cfg);
        toolModels.set(key, found);
        return found;
      } catch (e) {
        throw new ApiError(e instanceof AIError ? e.message : String(e));
      }
    },

    async ai_test(): Promise<Record<string, unknown>> {
      const cfg = aiCfg();
      if (cfg.is_bridge) return { ok: true, reply: "Modo web: no hay conexión que probar." };
      try {
        const reply = await sendChat(cfg, [{ role: "user", content: "Responde solo con: OK" }]);
        if (!reply.trim()) throw new AIError(CUT_MSG);
        return { ok: true, reply: reply.slice(0, 200) };
      } catch (e) {
        throw new ApiError(e instanceof AIError ? e.message : String(e));
      }
    },

    ai_workspace(noteRel: string): Record<string, unknown> {
      const p = app.resolve(noteRel);
      const [fm] = parseFrontmatter(fs.readFileSync(p, "utf-8"));
      const ws = new WorkspaceManager(app.root).detectForPath(
        noteRel,
        fm && typeof fm === "object" ? fm : {},
      );
      return { id: ws.id ?? "general", name: ws.name ?? "General", icon: ws.icon ?? "" };
    },

    async ai_chat(
      history: unknown,
      question: string,
      noteRel = "",
      selection = "",
    ): Promise<Record<string, unknown>> {
      const messages = chatMessages(history, question, noteRel, selection);
      const cfg = aiCfg();
      if (cfg.is_bridge) {
        return {
          bridge: true,
          prompt: buildBridgePrompt(messages),
          url: BRIDGE_URLS[cfg.provider] ?? "",
          label: cfg.info.label,
        };
      }
      try {
        return { reply: await sendChat(cfg, messages) };
      } catch (e) {
        throw new ApiError(e instanceof AIError ? e.message : String(e));
      }
    },

    /**
     * Same conversation as ai_chat, delivered token by token over
     * `nv-ai-stream` events ({id, type: "delta"|"thinking"|"done"|"error"}).
     * Resolves with the whole answer once the stream ends; `stopped` says
     * whether the user cancelled it (the partial text is still returned).
     */
    async ai_chat_stream(
      streamId: string,
      history: unknown,
      question: string,
      noteRel = "",
      selection = "",
      mode = "",
      folders: unknown = [],
      files: unknown = [],
    ): Promise<Record<string, unknown>> {
      const id = String(streamId || "").slice(0, 64);
      if (!id) throw new ApiError("Falta el identificador del flujo.");
      const messages = chatMessages(history, question, noteRel, selection, mode, Array.isArray(folders) ? folders.map(String) : [], Array.isArray(files) ? files.map(String) : [], true);
      const cfg = configFor(mode);
      if (cfg.is_bridge) {
        endTask(app);
        return {
          bridge: true,
          prompt: buildBridgePrompt(messages),
          url: BRIDGE_URLS[cfg.provider] ?? "",
          label: cfg.info.label,
        };
      }
      streams.get(id)?.abort();
      const controller = new AbortController();
      streams.set(id, controller);
      emit({ id, type: "start" });
      try {
        const onThinking = (text: string): void => emit({ id, type: "thinking", text });
        const reply = await chatWithLookups(app, undefined, messages, (turns, h) => streamChat(cfg, turns, { ...h, onThinking }), {
          signal: controller.signal, onDelta: (text) => emit({ id, type: "delta", text }),
        });
        const stopped = controller.signal.aborted;
        emit({ id, type: "done", stopped });
        return { reply, stopped };
      } catch (e) {
        const message = e instanceof AIError ? e.message : String(e);
        emit({ id, type: "error", message });
        throw new ApiError(message);
      } finally {
        if (streams.get(id) === controller) streams.delete(id);
      }
    },

    /** What an action from the chat would create, without writing anything. */
    assistant_action_preview(action: unknown): Record<string, unknown> {
      mustMayWrite();
      const plan = planAssistantAction(app.root, action as never);
      return {
        title: plan.title,
        warnings: plan.warnings,
        open: plan.open ?? "",
        ops: plan.ops.map((o) => ({ kind: o.kind, rel: o.rel, exists: o.exists, overwrite: Boolean(o.overwrite) })),
      };
    },

    /**
     * Runs an action the user accepted. It never races a Mentor generation (the shared generation lock) and, when the action
     * REPLACES a file (a competency matrix, a skill), the old one is first copied to `.trash/regenerar/<fecha>_<tema>/` —
     * the same backup place as `study_topic_regenerate` — so nothing is lost.
     */
    assistant_action_apply(action: unknown): Record<string, unknown> {
      mustMayWrite();
      if (generationBusy()) throw new ApiError("Hay una generación en curso (Ejecutar plan o Regenerar). Espera a que termine para aplicar esto.");
      const plan = planAssistantAction(app.root, action as never);
      const backedUp: string[] = [];
      const stamp = formatDate(new Date(), "%Y-%m-%d_%H-%M-%S");
      for (const op of plan.ops) {
        if (op.kind !== "write" || !op.overwrite || !op.exists) continue;
        const abs = path.resolve(app.root, op.rel);
        if (path.relative(app.root, abs).startsWith("..") || !fs.existsSync(abs)) continue;
        const dest = path.join(app.root, ".trash", "regenerar", `${stamp}_${path.basename(path.dirname(abs))}`);
        fs.mkdirSync(dest, { recursive: true });
        fs.copyFileSync(abs, path.join(dest, path.basename(abs)));
        backedUp.push(op.rel);
      }
      const res = applyAssistantAction(app.root, action as never);
      clearStudySnapshotCache();
      clearExerciseIndexCache();
      return { ok: true, written: res.written, skipped: res.skipped, open: res.open ?? "", backedUp };
    },

    /** ¿Hay una generación del Mentor / un «Regenerar» en curso? El chat desactiva sus acciones de generar mientras tanto. */
    assistant_generation_busy(): boolean {
      return generationBusy();
    },

    /**
     * Anota en el historial de cambios de un plan que una acción del chat tocó su ruta. NO modifica el plan: queda como entrada
     * «respondida» (no se puede deshacer ni deshace nada), igual que una pregunta al Mentor.
     */
    assistant_plan_note(planId: string, comment: string, summary = ""): Record<string, unknown> {
      const id = String(planId ?? "");
      if (!PLAN_ID_RE.test(id)) throw new ApiError("Plan inválido.");
      const text = oneLine(String(comment ?? ""), 400);
      if (!text) throw new ApiError("Falta el texto del cambio.");
      const entry = new ChangeStore(app.root).append(id, {
        at: new Date().toISOString(),
        comment: text,
        status: "answered",
        kind: "question",
        answer: oneLine(String(summary ?? ""), 600),
        source: "none",
        summary: "Cambio hecho desde el chat de notas: el plan no se modificó, el cronograma se recalcula solo.",
        delta: { added: 0, removed: 0, moved: 0, deliverables: 0 },
        changed: [],
        warnings: [],
        fixOptions: [],
      });
      return { ok: true, n: entry.n };
    },

    ai_chat_cancel(streamId: string): Record<string, unknown> {
      const id = String(streamId || "");
      const controller = streams.get(id);
      if (!controller) return { ok: false };
      controller.abort();
      streams.delete(id);
      return { ok: true };
    },
  };
}
