// The changes an answer proposes, in any assistant. Nothing is saved until the person applies a card, and an
// applied card can be undone. What each one does is decided by its module, in the backend.

import { ArrowUpRight, Check, CheckCheck, Loader2, RotateCcw, TriangleAlert, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import { leadsToPage, type ChatCard, type ChatCardRef } from "../../lib/chatActions";
import { keepAssistant, openPlace, saveOpenNotes, showBrowser, showSavedSettings } from "../../lib/chatPlaces";
import { announceDataChange, onDataChange } from "../../lib/dataChanged";
import { useApp } from "../../store/app";
import type { AssistantId } from "../../store/assistantChoice";
import { cn } from "../ui";

const button = "inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-[12px] text-dim hover:text-text disabled:opacity-50";
const primary = "inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1 text-[12px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50";

/** A date at the start or the end of a value, the way people read it: «vie 25 dic». */
const readable = (value: string): string =>
  value.replace(/^\d{4}-\d{2}-\d{2}\b|\b\d{4}-\d{2}-\d{2}$/g, (iso) => {
    const day = new Date(`${iso}T12:00:00`);
    if (Number.isNaN(day.getTime())) return iso;
    const year = day.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
    return day.toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short", year });
  });

/** A long value can always be read whole before accepting it. */
function Value({ value, whole }: { value: string; whole: boolean }) {
  const [all, setAll] = useState(false);
  const long = !whole && (value.length > 110 || value.split("\n").length > 3);
  return (
    <dd className="min-w-0 text-text">
      <span className={cn("block [overflow-wrap:anywhere]", whole || all ? "whitespace-pre-wrap" : "line-clamp-4")}>{value}</span>
      {long && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="text-[11px] text-accent-text hover:underline">{all ? "Ver menos" : "Ver todo"}</button>
      )}
    </dd>
  );
}

export interface CardsChat {
  id: AssistantId;
  /** Only in the last answer: a page accepted there is what the assistant was waiting for. */
  goOn?: () => () => Promise<void>;
}

export function ActionCards({ cards: written, chat }: { cards: ChatCardRef[]; chat?: CardsChat }) {
  // A module's own assistant needs no permission for its module.
  const cards = chat && chat.id !== "general" ? written.map((c) => ({ ...c, own: chat.id })) : written;
  const [views, setViews] = useState<ChatCard[]>([]);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  // Installing or removing a module changes what its cards can do.
  const info = useApp((s) => s.info);
  const latest = useRef(cards);
  latest.current = cards;
  const alive = useRef(true);
  const keys = cards.map((c) => c.key).join();

  const look = useCallback(async () => {
    try {
      const next = await api.chatActionsPreview(latest.current);
      if (alive.current) setViews(next);
    } catch (e) {
      if (alive.current) setFailed({ "": (e as Error).message });
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    void look();
  }, [look, keys, info]);
  useEffect(() => onDataChange(() => void look()), [look]);

  /** One after another: a later card may need what an earlier one creates. */
  const run = async (list: ChatCardRef[], act: (ref: ChatCardRef) => Promise<ChatCard>, changesData = true) => {
    setFailed({});
    const errors: Record<string, string> = {};
    let done = 0;
    let page = false;
    // This conversation, whatever the person opens while the page loads.
    const goOn = chat?.goOn?.();
    if (changesData) await saveOpenNotes().catch(() => undefined);
    for (const ref of list) {
      if (alive.current) setBusy(ref.key);
      try {
        // What is pressed or written in a page is done in front of the person.
        if (changesData && views.find((v) => v.key === ref.key)?.page) {
          showBrowser();
          if (chat) keepAssistant(chat.id);
        }
        const next = await act(ref);
        done += 1;
        // Going somewhere can close this conversation: its card is already saved.
        if (next.open && next.state === "applied") {
          const going = openPlace(next.open);
          if (chat) keepAssistant(chat.id);
          await going;
        }
        else if (next.moduleId === "app") await showSavedSettings().catch(() => undefined);
        page ||= next.state === "applied" && leadsToPage(next);
        if (alive.current) setViews((all) => all.map((v) => (v.key === ref.key ? next : v)));
      } catch (e) {
        errors[ref.key] = (e as Error).message;
      }
    }
    if (alive.current) {
      setBusy("");
      setFailed(errors);
    }
    if (done && changesData) announceDataChange();
    else if (done) void look();
    if (page) await goOn?.();
  };

  if (!cards.length) return null;
  const refOf = (key: string) => cards.find((c) => c.key === key)!;
  const shown = views.filter((v) => cards.some((c) => c.key === v.key));
  const pending = shown.filter((v) => v.state === "ready" || v.state === "blocked");
  // A permission is given on its own.
  const together = pending.filter((v) => !v.accept);
  const canApplyAll = together.length > 1 && together.some((v) => v.state === "ready");

  return (
    <div className="mt-2 space-y-2" data-testid="action-cards">
      {failed[""] && <p className="text-[11.5px] text-danger">{failed[""]}</p>}
      {shown.map((v) => {
        const quiet = v.state === "discarded" || v.state === "undone";
        const error = failed[v.key] ?? v.error;
        return (
          <section
            key={v.key}
            aria-label={v.title}
            data-testid="action-card"
            data-state={v.state}
            className={cn("rounded-xl border p-3", v.state === "ready" ? (v.danger ? "border-danger/40 bg-danger/5" : "border-accent/40 bg-accent-soft/40") : "border-line bg-surface/60", quiet && "opacity-70")}
          >
            <div className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 text-[12.5px] font-semibold text-text">{v.title}</span>
              {v.module && <span className="flex-none text-[10.5px] text-faint">{v.module}</span>}
            </div>
            {!quiet && v.lines.length > 0 && (
              <dl className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[11.5px]">
                {v.lines.map(([label, value], i) => (
                  <div key={i} className="contents">
                    <dt className="text-faint">{label}</dt>
                    {/* Where a page takes and what is written in it are read whole before accepting. */}
                    <Value value={v.open || v.page ? value : readable(value)} whole={Boolean(v.open || v.page)} />
                  </div>
                ))}
              </dl>
            )}
            {error && (
              <p role="alert" className="mt-1.5 flex gap-1.5 text-[11.5px] text-danger">
                <TriangleAlert size={13} className="mt-px flex-none" /> {error}
              </p>
            )}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {v.state === "applied" && <span className="inline-flex flex-1 items-center gap-1.5 text-[11.5px] font-semibold text-mint"><Check size={13} /> {v.accept ? "Permitido" : v.open ? "Abierto" : v.page ? "Hecho" : "Aplicado"}</span>}
              {quiet && <span className="flex-1 text-[11.5px] text-faint">{v.state === "undone" ? "Deshecho" : "Descartado"}</span>}
              {(v.state === "ready" || v.state === "undone") && (
                <button type="button" disabled={Boolean(busy)} onClick={() => void run([refOf(v.key)], api.chatActionApply)} className={v.state === "ready" ? primary : button}>
                  {busy === v.key ? <Loader2 size={12} className="animate-spin" /> : v.open && !v.accept ? <ArrowUpRight size={12} /> : v.state === "ready" ? <Check size={12} /> : <RotateCcw size={12} />}
                  {v.accept ?? (v.open ? "Abrir" : v.state === "ready" ? "Aplicar" : "Volver a aplicar")}
                </button>
              )}
              {v.state === "ready" && (
                <button type="button" disabled={Boolean(busy)} onClick={() => void run([refOf(v.key)], (r) => api.chatActionDiscard(r), false)} className={button}>
                  <X size={12} /> Descartar
                </button>
              )}
              {v.state === "discarded" && (
                <button type="button" disabled={Boolean(busy)} onClick={() => void run([refOf(v.key)], (r) => api.chatActionDiscard(r, false), false)} className={button}>
                  <RotateCcw size={12} /> Recuperar
                </button>
              )}
              {/* What was allowed ended with its task: it is not given again from here. */}
              {v.state === "applied" && v.open && !v.accept && (
                <button type="button" disabled={Boolean(busy)} onClick={() => void openPlace(v.open!).catch((e: Error) => setFailed({ [v.key]: e.message }))} className={button}>
                  <ArrowUpRight size={12} /> Abrir otra vez
                </button>
              )}
              {v.state === "applied" && v.undoable && (
                <button type="button" disabled={Boolean(busy)} onClick={() => void run([refOf(v.key)], api.chatActionUndo)} className={button}>
                  {busy === v.key ? <Loader2 size={12} className="animate-spin" /> : <Undo2 size={12} />} Deshacer
                </button>
              )}
            </div>
          </section>
        );
      })}
      {canApplyAll && (
        <button type="button" disabled={Boolean(busy)} onClick={() => void run(together.map((v) => refOf(v.key)), api.chatActionApply)} className={cn(primary, "w-full justify-center py-1.5")}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCheck size={13} />} Aplicar todo ({together.length})
        </button>
      )}
    </div>
  );
}
