// State of a module's assistant: messages, streaming, history and copy and paste. One implementation;
// each module creates its own store from it, so conversations never mix.

import { create, type StoreApi, type UseBoundStore } from "zustand";
import { api, type AiStreamEvent } from "../lib/bridge";
import { copyText } from "../lib/clipboard";
import { GO_ON } from "../lib/chatActions";
import { answersOf, lookupByHand, pageByHand } from "../lib/lookupsByHand";
import type { Conversation, ConversationMeta } from "../lib/types";

export interface ModuleChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  thinking?: string;
  at: number;
  ms?: number;
  stopped?: boolean;
  /** The app wrote it for the person. */
  auto?: boolean;
  error?: boolean;
  vote?: 1 | -1;
}

/** What the store needs from the module's API. `C` is what the panel shows about its data. */
export interface ModuleChatWire<C> {
  /** Its module: the assistant always knows its own data. */
  module: string;
  context: () => Promise<C>;
  stream: (id: string, history: Array<{ role: string; content: string }>, question: string) =>
    Promise<{ reply?: string; stopped?: boolean; bridge?: boolean; prompt?: string; url?: string; label?: string }>;
  cancel: (id: string) => Promise<unknown>;
  list: () => Promise<ConversationMeta[]>;
  get: (id: string) => Promise<Conversation | null>;
  save: (id: string | null, messages: unknown, model?: string, title?: string) => Promise<{ id: string; title: string }>;
  rename: (id: string, title: string) => Promise<{ title: string }>;
  remove: (id: string) => Promise<unknown>;
  title: (id: string, question: string, answer: string) => Promise<{ title: string }>;
}

export interface ModuleChatState<C> {
  messages: ModuleChatMessage[];
  busy: boolean;
  streamingId: string | null;
  conversationId: string | null;
  title: string;
  historyOpen: boolean;
  history: ConversationMeta[];
  historyQuery: string;
  contextInfo: C | null;
  model: string;
  providerLabel: string;
  /** The question went to a web chat by hand and its answer has not come back yet. */
  awaitingPaste: boolean;

  ask: (question: string, auto?: boolean) => Promise<void>;
  /** Taken before a page opens. What it returns is called when the page is ready: the assistant looks at it and goes
   * on, unless the person went to another conversation or said something else meanwhile. */
  goOn: () => () => Promise<void>;
  stop: () => Promise<void>;
  pasteReply: (text: string) => void;
  vote: (id: string, value: 1 | -1) => void;
  loadContext: () => Promise<void>;
  loadModel: () => Promise<void>;
  setHistory: (open: boolean) => void;
  setHistoryQuery: (q: string) => void;
  refreshHistory: () => Promise<void>;
  newConversation: () => void;
  openConversation: (id: string) => Promise<void>;
  renameConversation: (id: string, title: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
}

export type ModuleChatStore<C = unknown> = UseBoundStore<StoreApi<ModuleChatState<C>>>;

let seq = 0;
const uid = (): string => `m${Date.now().toString(36)}${(seq++).toString(36)}`;

export function createModuleChat<C>(wire: ModuleChatWire<C>): ModuleChatStore<C> {
  return create<ModuleChatState<C>>((set, get) => {
    let listening = false;
    /** Goes up when the open conversation is left: whatever was running no longer writes here. */
    let visit = 0;

    const patch = (id: string, change: (m: ModuleChatMessage) => Partial<ModuleChatMessage>): void =>
      set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...change(m) } : m)) }));

    const listen = (): void => {
      if (listening) return;
      listening = true;
      api.onAiStream((ev: AiStreamEvent) => {
        if (!ev.text || ev.id !== get().streamingId) return;
        if (ev.type === "delta") patch(ev.id, (m) => ({ content: m.content + ev.text }));
        else if (ev.type === "thinking") patch(ev.id, (m) => ({ thinking: (m.thinking ?? "") + ev.text }));
      });
    };

    const persist = async (): Promise<void> => {
      const mine = visit;
      const { conversationId, model, title } = get();
      const messages = get().messages.filter((m) => m.content.trim());
      if (!messages.length) return;
      try {
        const saved = await wire.save(conversationId, messages, model, title);
        if (mine === visit && !conversationId && saved?.id) set({ conversationId: saved.id, title: saved.title || title });
      } catch {
        /* the chat goes on; the next turn tries again */
      }
    };

    const nameConversation = async (question: string): Promise<void> => {
      const mine = visit;
      const { conversationId, messages } = get();
      if (!conversationId) return;
      try {
        const { title } = await wire.title(conversationId, question, messages.filter((m) => m.role === "assistant").at(-1)?.content ?? "");
        if (mine === visit && title) set({ title });
      } catch {
        /* it keeps the question as its name */
      }
    };

    /** Stop what is being written here. What had already arrived stays in its conversation. */
    const leave = (keep: boolean): void => {
      const { busy, streamingId, conversationId } = get();
      if (busy) {
        if (streamingId) {
          patch(streamingId, () => ({ stopped: true }));
          void wire.cancel(streamingId).catch(() => undefined);
        }
        if (keep && conversationId) void persist();
        set({ busy: false, streamingId: null });
      }
      visit++;
    };

    const fresh = {
      messages: [], busy: false, streamingId: null, conversationId: null, title: "", awaitingPaste: false, historyOpen: false,
    } satisfies Partial<ModuleChatState<C>>;

    return {
      ...fresh,
      history: [],
      historyQuery: "",
      contextInfo: null,
      model: "",
      providerLabel: "",

      loadContext: async () => {
        try {
          set({ contextInfo: await wire.context() });
        } catch {
          /* the panel works without its badges */
        }
      },

      loadModel: async () => {
        try {
          const s = await api.aiSettings();
          set({ model: s.config.model, providerLabel: s.providers.find((p) => p.key === s.config.provider)?.label ?? "" });
        } catch {
          /* the name of the model is only informative */
        }
      },

      goOn: () => {
        const mine = visit;
        const last = get().messages.at(-1)?.id;
        const here = (): boolean => mine === visit && !get().busy && get().messages.at(-1)?.id === last;
        return async () => {
          if (!here()) return;
          const notice = await pageByHand(answersOf(get().messages), wire.module).catch(() => null);
          if (!here()) return;
          if (!notice) return get().ask(GO_ON, true);
          set((s) => ({ awaitingPaste: true, messages: [...s.messages, { id: uid(), role: "system", content: notice, at: Date.now() }] }));
          await persist();
        };
      },

      ask: async (question, auto = false) => {
        const q = question.trim();
        if (!q || get().busy) return;
        listen();
        const mine = visit;
        const before = get().messages;
        const firstTurn = !before.some((m) => m.role === "user");
        const history = before
          .filter((m) => m.role !== "system" && !m.error && m.content.trim())
          .map(({ role, content }) => ({ role, content }));
        const answerId = uid();
        set({
          busy: true,
          streamingId: answerId,
          awaitingPaste: false,
          messages: [
            ...before,
            { id: uid(), role: "user", content: q, at: Date.now(), ...(auto ? { auto } : {}) },
            { id: answerId, role: "assistant", content: "", at: Date.now() },
          ],
        });
        // Saved as soon as it is asked: closing the app mid-answer does not lose the question.
        await persist();
        if (mine !== visit) return;
        if (get().messages.find((m) => m.id === answerId)?.stopped) return set({ busy: false, streamingId: null });

        const started = Date.now();
        let notice = "";
        try {
          const r = await wire.stream(answerId, history, q);
          if (mine !== visit) return;
          if (r.bridge) {
            const copied = await copyText(r.prompt ?? "");
            if (mine !== visit) return;
            const web = r.label || "el chat web";
            if (copied && r.url) await api.openExternal(r.url).catch(() => undefined);
            if (mine !== visit) return;
            notice = copied
              ? `Consulta copiada. Pégala en ${web} y, cuando responda, copia su respuesta y usa «Pegar respuesta».`
              : "No se pudo copiar la consulta al portapapeles. Vuelve a enviarla.";
            set({ awaitingPaste: copied });
          } else {
            // The last pieces may not have arrived yet: the whole answer is the one that counts.
            patch(answerId, (m) => ({ content: r.reply || m.content, stopped: r.stopped === true, ms: Date.now() - started }));
          }
        } catch (e) {
          if (mine !== visit) return;
          patch(answerId, () => ({ error: true, content: `Error: ${(e as Error).message}`, ms: Date.now() - started }));
        }
        // By hand there is no answer to stream: the notice takes its place.
        if (notice) {
          set((s) => ({
            messages: [...s.messages.filter((m) => m.id !== answerId), { id: uid(), role: "system", content: notice, at: Date.now() }],
          }));
        }
        set({ busy: false, streamingId: null });
        await persist();
        if (mine === visit && firstTurn && !notice) await nameConversation(q);
      },

      stop: async () => {
        const id = get().streamingId;
        if (id) patch(id, () => ({ stopped: true }));
        if (id) await wire.cancel(id).catch(() => undefined);
      },

      pasteReply: (text) => {
        const content = text.trim();
        if (!content) return;
        set((s) => ({ awaitingPaste: false, messages: [...s.messages, { id: uid(), role: "assistant", content, at: Date.now() }] }));
        void persist();
        const mine = visit;
        void lookupByHand(content, answersOf(get().messages), wire.module).then((notice) => {
          if (!notice || mine !== visit) return;
          set((s) => ({ awaitingPaste: true, messages: [...s.messages, { id: uid(), role: "system", content: notice, at: Date.now() }] }));
          void persist();
        });
      },

      vote: (id, value) => {
        patch(id, (m) => ({ vote: m.vote === value ? undefined : value }));
        void persist();
      },

      setHistory: (historyOpen) => {
        set({ historyOpen });
        if (historyOpen) void get().refreshHistory();
      },
      setHistoryQuery: (historyQuery) => set({ historyQuery }),
      refreshHistory: async () => {
        try {
          set({ history: (await wire.list()) || [] });
        } catch {
          /* it keeps the list it had */
        }
      },

      newConversation: () => {
        leave(true);
        set(fresh);
      },

      openConversation: async (id) => {
        // Already on screen, maybe with an answer on its way: reading the file would take it back.
        if (id === get().conversationId) return set({ historyOpen: false });
        const conv = await wire.get(id).catch(() => null);
        if (!conv) return;
        leave(true);
        set({
          ...fresh,
          conversationId: conv.id,
          title: conv.title,
          messages: (conv.messages || []).map((m) => ({
            id: uid(), role: m.role, content: m.content, thinking: m.thinking, at: m.at, ms: m.ms, stopped: m.stopped, error: m.error, auto: m.auto,
            vote: m.vote === 1 || m.vote === -1 ? m.vote : undefined,
          })),
        });
      },

      renameConversation: async (id, title) => {
        try {
          const saved = await wire.rename(id, title);
          set((s) => ({
            title: s.conversationId === id ? saved.title : s.title,
            history: s.history.map((h) => (h.id === id ? { ...h, title: saved.title } : h)),
          }));
        } catch {
          /* it keeps its name */
        }
      },

      deleteConversation: async (id) => {
        if (get().conversationId === id) leave(false);
        try {
          await wire.remove(id);
        } catch {
          return;
        }
        set((s) => ({
          history: s.history.filter((h) => h.id !== id),
          ...(s.conversationId === id ? { ...fresh, historyOpen: s.historyOpen } : {}),
        }));
      },
    };
  });
}
