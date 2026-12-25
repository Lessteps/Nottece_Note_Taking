// The chat every module's assistant runs on: conversations, titles, streaming, cancelling and the
// copy-and-paste providers. A module only says who its assistant is and what it knows (`systemPrompt`).

import { AIConfig, AIError, BRIDGE_URLS, buildBridgePrompt, sendChat, streamChat, type ChatMessage } from "../core/aiClient.js";
import { ConversationStore, sanitizeTitle, type Conversation, type ConversationMeta } from "../core/conversations.js";
import { ApiError } from "../core/errors.js";
import { AppConfig } from "./appConfig.js";
import type { AppState } from "./appState.js";
import { chatWithLookups } from "./chatLookups.js";
import { endTask } from "./webTask.js";
import { chatSkillsPrompt } from "./chatSkillsPrompt.js";

const MAX_HISTORY = 40;
const MAX_TEXT = 60_000;
/** The second try leaves room for the models that think before they write. */
const TITLE_BUDGETS = [1500, 2500];

export interface ModuleChatSpec<P extends string> {
  /** Prefix of its methods on the wire: `nutri_coach` answers `nutri_coach_chat_stream`. */
  prefix: P;
  /** Who answers, as the model that names the conversations reads it. */
  name: string;
  /** Name of a conversation when neither the model nor the question gives one. */
  untitled: string;
  /** Its own folder: the conversations of one assistant never mix with another's. */
  dir: () => string;
  /** Its module, whose changes it can always propose. */
  module: string;
  /** Who it is and what it knows right now. Built again on every turn. */
  systemPrompt: () => string;
}

interface Methods {
  conversations(): ConversationMeta[];
  conversation_get(id: string): Conversation | null;
  conversation_save(id: string | null, messages: unknown, model?: string, title?: string): Conversation;
  conversation_rename(id: string, title: string): Conversation;
  conversation_delete(id: string): { ok: boolean };
  ai_title(id: string, question: string, answer?: string): Promise<{ title: string; fallback: boolean; error?: string }>;
  chat_stream(streamId: string, history: unknown, question: string): Promise<Record<string, unknown>>;
  chat_cancel(streamId: string): { ok: boolean };
}

type Prefixed<P extends string> = { [K in keyof Methods as `${P}_${K}`]: Methods[K] };

export function moduleChat<P extends string>(app: AppState, spec: ModuleChatSpec<P>): { methods: Prefixed<P>; shutdown(): void } {
  const aiCfg = (): AIConfig => AIConfig.fromDict(AppConfig.get_ai_config());
  const store = (): ConversationStore => new ConversationStore(spec.dir());
  const streams = new Map<string, AbortController>();

  const emit = (data: Record<string, unknown>): void => {
    const win = app.window as { webContents?: { send: (channel: string, payload: unknown) => void } } | null | undefined;
    try {
      win?.webContents?.send("nv-ai-stream", data);
    } catch {
      /* the window is gone */
    }
  };

  const requestTitle = async (cfg: AIConfig, question: string, answer: string, maxTokens: number): Promise<string> =>
    sanitizeTitle(await sendChat(
      new AIConfig({
        provider: cfg.provider, base_url: cfg.base_url, model: cfg.model, api_key: cfg.api_key,
        temperature: 0.2, max_tokens: maxTokens, include_note: false,
        claude_path: cfg.claude_path, claude_timeout_s: cfg.claude_timeout_s,
      }),
      [
        {
          role: "system",
          content:
            `Eres quien titula conversaciones con el ${spec.name} en NoteVault. ` +
            "Devuelve SOLO un título de 3 a 6 palabras, en español, sin comillas, sin puntuación final " +
            "y sin la palabra «conversación». Debe describir el tema de la consulta.",
        },
        { role: "user", content: `Consulta del usuario:\n${question.slice(0, 4000)}\n\nRespuesta:\n${answer.slice(0, 1200)}` },
      ],
    ));

  const methods: Methods = {
    conversations: () => store().list(),
    conversation_get: (id) => store().get(String(id || "")),
    conversation_save: (id, messages, model = "", title = "") => store().save(id ? String(id) : null, { messages, model, title }),
    conversation_rename(id, title) {
      const conv = store().rename(String(id || ""), String(title || ""));
      if (!conv) throw new ApiError("Esa conversación ya no existe.");
      return conv;
    },
    conversation_delete: (id) => ({ ok: store().remove(String(id || "")) }),

    async ai_title(id, question, answer = "") {
      const conv = store().get(String(id || ""));
      if (!conv) throw new ApiError("Esa conversación ya no existe.");
      const q = String(question || "");
      const cfg = aiCfg();
      let error: string | undefined;
      if (!cfg.is_bridge && !(cfg.info.needs_key && !cfg.api_key)) {
        for (const budget of TITLE_BUDGETS) {
          try {
            const title = await requestTitle(cfg, q, String(answer || ""), budget);
            if (title.length >= 3) {
              store().rename(conv.id, title);
              return { title, fallback: false };
            }
            error = "respuesta vacía";
          } catch (e) {
            error = (e as Error).message;
          }
        }
      }
      const title = sanitizeTitle(q.trim().split(/[\r\n]+/)[0] ?? "") || spec.untitled;
      store().rename(conv.id, title);
      return { title, fallback: true, ...(error ? { error } : {}) };
    },

    async chat_stream(streamId, history, question) {
      const id = String(streamId || "").trim();
      if (!id) throw new ApiError("ID de respuesta requerido.");
      const q = String(question || "").trim().slice(0, MAX_TEXT);
      if (!q) throw new ApiError("Escribe una pregunta.");

      const messages: ChatMessage[] = [{ role: "system", content: `${spec.systemPrompt()}\n\n${chatSkillsPrompt(app, spec.module)}` }];
      for (const m of Array.isArray(history) ? history.slice(-MAX_HISTORY) : []) {
        const role = m?.role;
        const content = String(m?.content || "").slice(0, MAX_TEXT);
        if ((role === "user" || role === "assistant") && content.trim()) messages.push({ role, content });
      }
      messages.push({ role: "user", content: q });

      const cfg = aiCfg();
      if (cfg.is_bridge) {
        endTask(app);
        return { bridge: true, prompt: buildBridgePrompt(messages), url: BRIDGE_URLS[cfg.provider] ?? "", label: cfg.info.label };
      }

      const controller = new AbortController();
      streams.set(id, controller);
      emit({ id, type: "start" });
      try {
        const onThinking = (text: string): void => emit({ id, type: "thinking", text });
        const reply = await chatWithLookups(app, spec.module, messages, (turns, h) => streamChat(cfg, turns, { ...h, onThinking }), {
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
        streams.delete(id);
      }
    },

    chat_cancel(streamId) {
      const id = String(streamId || "");
      const controller = streams.get(id);
      controller?.abort();
      return { ok: streams.delete(id) };
    },
  };

  return {
    methods: Object.fromEntries(Object.entries(methods).map(([name, fn]) => [`${spec.prefix}_${name}`, fn])) as Prefixed<P>,
    /** The module is going away: nothing it started keeps running. */
    shutdown() {
      for (const controller of streams.values()) controller.abort();
      streams.clear();
    },
  };
}
