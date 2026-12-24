// The chat of every module's assistant. The module brings an `AssistantProfile`; writing, streaming,
// history, copy and paste and the action cards work the same for all of them.

import {
  ArrowUp, ChevronDown, ClipboardPaste, Copy, History, MoreHorizontal, Pencil, Plus, Settings2, ShieldAlert, Square,
  ThumbsDown, ThumbsUp, X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { splitChatActions, textWhileWriting } from "../../lib/chatActions";
import { copyText, readClipboard } from "../../lib/clipboard";
import { renderMarkdown } from "../../lib/markdown";
import { toggleFace } from "../../lib/panelFaces";
import { useResizableWidth } from "../../lib/useResizableWidth";
import { useApp } from "../../store/app";
import type { ModuleChatMessage, ModuleChatStore } from "../../store/moduleChat";
import { useSettingsDialog } from "../../store/panelToggles";
import { GhostButton } from "../common/forms";
import { VoiceButton } from "../common/VoiceButton";
import { ConversationHistory } from "../notes/ConversationHistory";
import { askText, cn, IconButton, openMenu } from "../ui";
import { ActionCards, type CardsChat } from "./ActionCards";
import { Lookups } from "./Lookups";
import { AssistantHeader } from "./AssistantHeader";
import type { AssistantId } from "../../store/assistantChoice";
import { ASSISTANTS } from "./assistants";
import { useCodeCopy } from "./useCodeCopy";

const WIDTH_KEY = "nv.assistant.width";

export interface AssistantBadge {
  text: string;
  title?: string;
  /** Something it must never forget (an injury, an allergy): also shown in full before the first question. */
  alert?: boolean;
}

export interface AssistantProfile<C> {
  id: AssistantId;
  useChat: ModuleChatStore<C>;
  /** What it knows, in one or two sentences. */
  intro: string;
  suggestions: string[];
  placeholder: string;
  /** Shown while the answer has not started. */
  thinking: string;
  useBadges: () => AssistantBadge[];
}

export function ModuleAssistant<C>({ profile }: { profile: AssistantProfile<C> }) {
  const { useChat } = profile;
  const messages = useChat((s) => s.messages);
  const busy = useChat((s) => s.busy);
  const streamingId = useChat((s) => s.streamingId);
  const awaitingPaste = useChat((s) => s.awaitingPaste);
  const conversationId = useChat((s) => s.conversationId);
  const title = useChat((s) => s.title);
  const historyOpen = useChat((s) => s.historyOpen);
  const history = useChat((s) => s.history);
  const historyQuery = useChat((s) => s.historyQuery);
  const model = useChat((s) => s.model);
  const providerLabel = useChat((s) => s.providerLabel);
  const ask = useChat((s) => s.ask);
  const goOn = useChat((s) => s.goOn);
  const stop = useChat((s) => s.stop);
  const vote = useChat((s) => s.vote);
  const pasteReply = useChat((s) => s.pasteReply);
  const loadModel = useChat((s) => s.loadModel);
  const loadContext = useChat((s) => s.loadContext);
  const setHistory = useChat((s) => s.setHistory);
  const setHistoryQuery = useChat((s) => s.setHistoryQuery);
  const newConversation = useChat((s) => s.newConversation);
  const openConversation = useChat((s) => s.openConversation);
  const renameConversation = useChat((s) => s.renameConversation);
  const deleteConversation = useChat((s) => s.deleteConversation);
  const badges = profile.useBadges();
  const area = useRef<HTMLTextAreaElement>(null);
  const toast = useApp((s) => s.toast);
  const settingsOpen = useSettingsDialog((s) => s.open);

  const { name, icon: Icon } = ASSISTANTS[profile.id];
  const [input, setInput] = useState("");
  const { width, onResizeStart } = useResizableWidth(WIDTH_KEY, { defaultWidth: 340, min: 320, max: 720 });
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // The provider may change while the panel is open.
  useEffect(() => {
    if (!settingsOpen) void loadModel();
  }, [settingsOpen, loadModel]);
  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  // Follow the end of the conversation, but not while the person reads something above.
  const last = messages.at(-1);
  const turns = messages.filter((m) => m.role === "user").length;
  useEffect(() => {
    stick.current = true;
  }, [turns, conversationId]);
  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages.length, last?.content.length, last?.thinking?.length, busy]);

  const send = (question: string) => {
    if (!question.trim() || busy) return;
    setInput("");
    void ask(question.trim());
  };

  const paste = async () => {
    const text = await readClipboard();
    if (text.trim()) pasteReply(text);
    else toast("error", "El portapapeles está vacío. Copia primero la respuesta.");
  };

  const heading = title || "Nueva conversación";
  const rename = async () => {
    const next = await askText("Renombrar conversación", heading, "Guardar");
    if (next?.trim() && conversationId) await renameConversation(conversationId, next.trim());
  };

  return (
    <aside
      className="relative flex flex-none flex-col border-l border-line bg-panel"
      style={{ width }}
      aria-label={name}
      data-testid="module-assistant"
      data-assistant={profile.id}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Redimensionar el asistente"
        className="absolute -left-[3px] top-0 z-10 h-full w-[5px] cursor-col-resize hover:bg-accent/40"
        onMouseDown={onResizeStart}
      />
      <AssistantHeader
        current={profile.id}
        title={heading}
        badges={badges.map((b) => (
          <span
            key={b.text}
            title={b.title ?? b.text}
            className={cn("max-w-[45%] flex-none truncate rounded px-1.5 py-0.5 text-[10px] font-medium", b.alert ? "bg-danger/10 text-danger" : "bg-hover text-dim")}
          >
            {b.text}
          </span>
        ))}
      >
        <IconButton title="Nueva conversación" onClick={() => newConversation()}><Plus size={15} /></IconButton>
        <IconButton title="Historial" onClick={() => setHistory(true)}><History size={15} /></IconButton>
        <IconButton
          title="Más"
          onClick={(e) =>
            openMenu(e, [
              { label: "Ajustes de IA…", icon: <Settings2 size={13} />, onSelect: () => useSettingsDialog.getState().show("ai") },
              { label: "Renombrar conversación…", icon: <Pencil size={13} />, disabled: !conversationId, onSelect: () => void rename() },
            ])
          }
        >
          <MoreHorizontal size={15} />
        </IconButton>
        <IconButton title="Cerrar" onClick={() => toggleFace("assistant")}><X size={15} /></IconButton>
      </AssistantHeader>

      {historyOpen ? (
        <ConversationHistory
          title={`Historial: ${name}`}
          ariaLabel={`Historial: ${name}`}
          items={history}
          currentId={conversationId}
          query={historyQuery}
          onQuery={setHistoryQuery}
          onOpen={openConversation}
          onRename={renameConversation}
          onDelete={deleteConversation}
          onNew={newConversation}
          onClose={() => setHistory(false)}
        />
      ) : (
        <>
          <div
            ref={list}
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            }}
            className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-3 py-3"
          >
            {!messages.length && (
              <div className="space-y-3 pt-2">
                <div className="space-y-2 text-center">
                  <div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-accent-soft text-accent-text"><Icon size={20} /></div>
                  <p className="text-[12px] leading-relaxed text-dim">{profile.intro}</p>
                </div>
                {badges.filter((b) => b.alert).map((b) => (
                  <div key={b.text} className="flex gap-2 rounded-lg border border-danger/20 bg-danger/5 p-2 text-[11.5px] text-text">
                    <ShieldAlert size={14} className="mt-0.5 flex-none text-danger" />
                    {b.title ?? b.text}
                  </div>
                ))}
                <div className="space-y-1.5">
                  {profile.suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      className="w-full rounded-lg border border-line bg-surface/60 p-2 text-left text-[12px] text-text transition-colors hover:border-line-strong hover:bg-hover"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m) => (
              <Message key={m.id} m={m} chat={{ id: profile.id, ...(m === last ? { goOn } : {}) }} live={m.id === streamingId} thinking={profile.thinking} onVote={(value) => vote(m.id, value)} />
            ))}
          </div>

          {awaitingPaste && (
            <div className="flex-none border-t border-line px-3 py-2">
              <GhostButton onClick={() => void paste()} className="w-full justify-center">
                <ClipboardPaste size={13} /> Pegar respuesta
              </GhostButton>
            </div>
          )}

          <div className="flex-none p-2.5">
            <div className="rounded-xl border border-line bg-elevated px-2.5 py-2 focus-within:border-accent">
              <textarea
                ref={area}
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                aria-label={`Pregunta al ${name}`}
                placeholder={profile.placeholder}
                className="max-h-40 w-full resize-none bg-transparent text-[12.5px] leading-relaxed text-text outline-none placeholder:text-faint"
              />
              <div className="mt-1 flex items-center gap-1">
                <button
                  type="button"
                  title={providerLabel ? `Proveedor: ${providerLabel}. Cambiar en los ajustes de IA.` : "Ajustes de IA"}
                  onClick={() => useSettingsDialog.getState().show("ai")}
                  className="min-w-0 truncate rounded-md px-1.5 py-1 text-[11.5px] text-dim hover:bg-hover hover:text-text"
                >
                  {[providerLabel, model].filter(Boolean).join(" · ") || "Conectar una IA"}
                </button>
                <span className="flex-1" />
                <VoiceButton box={area} setText={setInput} />
                {busy ? (
                  <button type="button" title="Detener" onClick={() => void stop()} className="grid h-7 w-7 flex-none place-items-center rounded-full bg-hover text-text">
                    <Square size={12} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="button"
                    title="Enviar (Enter)"
                    disabled={!input.trim()}
                    onClick={() => send(input)}
                    className="grid h-7 w-7 flex-none place-items-center rounded-full bg-accent text-white hover:bg-accent-strong disabled:bg-elevated disabled:text-faint"
                  >
                    <ArrowUp size={15} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}

function Message({ m, chat, live, thinking, onVote }: {
  m: ModuleChatMessage;
  chat: CardsChat;
  live: boolean;
  thinking: string;
  onVote: (value: 1 | -1) => void;
}) {
  const toast = useApp((s) => s.toast);
  const [openThinking, setOpenThinking] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  // A proposal is not shown as raw text while it is being written: it becomes a card at the end.
  const { text, cards, lookups } = useMemo(
    () => (live ? { text: textWhileWriting(m.content), cards: [], lookups: splitChatActions(m.content, m.at, true).lookups } : splitChatActions(m.content, m.at)),
    [live, m.content, m.at],
  );
  const html = useMemo(() => renderMarkdown(text, { noCache: live }), [text, live]);
  useCodeCopy(body);

  if (m.role === "system" || m.auto) {
    return <div className="mx-auto w-fit rounded-lg bg-elevated px-3 py-2 text-center text-[11.5px] text-dim">{m.content}</div>;
  }
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[95%] whitespace-pre-wrap rounded-xl bg-elevated px-3 py-2 text-[12.5px] text-text">{m.content}</div>
      </div>
    );
  }
  const copy = async () => {
    const ok = await copyText(text);
    toast(ok ? "info" : "error", ok ? "Respuesta copiada" : "No se pudo copiar la respuesta.");
  };
  return (
    <div className="group">
      {m.thinking && (
        <div className="mb-1">
          <button type="button" onClick={() => setOpenThinking(!openThinking)} className="flex items-center gap-1 text-[11px] text-faint hover:text-dim">
            <ChevronDown size={11} className={cn("transition-transform", openThinking ? "" : "-rotate-90")} />
            Razonamiento
          </button>
          {openThinking && (
            <pre className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-line bg-surface px-2.5 py-2 font-mono text-[11px] leading-relaxed text-faint">
              {m.thinking}
            </pre>
          )}
        </div>
      )}
      <Lookups lookups={lookups} live={live && !/[^`\s]\s*$/.test(m.content)} />
      <div ref={body} className={cn("nv-chat-prose", m.error && "text-danger")} dangerouslySetInnerHTML={{ __html: html }} />
      {!m.error && <ActionCards cards={cards} chat={chat} />}
      {live && (
        <span className="mt-1 inline-flex items-center gap-2 text-[11.5px] text-faint">
          <span className="nv-caret" />
          {!text && thinking}
        </span>
      )}
      {!live && !m.content && <p className="text-[12px] text-faint">Sin respuesta.</p>}
      {!live && m.stopped && <div className="mt-1 text-[11px] text-faint">Detenido por ti.</div>}
      {!live && m.content && (
        <div className="mt-1 flex items-center gap-0.5">
          <IconButton title="Copiar respuesta" onClick={() => void copy()}><Copy size={12} /></IconButton>
          <span className="flex-1 pl-1 text-[10.5px] text-faint">{m.ms ? `${Math.max(1, Math.round(m.ms / 1000))} s` : ""}</span>
          <IconButton title="Buena respuesta" active={m.vote === 1} onClick={() => onVote(1)}><ThumbsUp size={12} /></IconButton>
          <IconButton title="Mala respuesta" active={m.vote === -1} onClick={() => onVote(-1)}><ThumbsDown size={12} /></IconButton>
        </div>
      )}
    </div>
  );
}
