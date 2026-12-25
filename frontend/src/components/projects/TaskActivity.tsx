// What people said about a task and what changed in it.

import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { changeText } from "./changeText";
import type { TaskActivity as Activity, TaskComment } from "../../lib/types";
import { useApp } from "../../store/app";
import { useProjects } from "../../store/projects";
import { GhostButton, input } from "../common/forms";
import { cn, confirmAction } from "../ui";
import { Avatar } from "./People";

/** What is being written stays if the task is closed before sending it. */
const drafts = new Map<string, string>();

const when = (iso: string): string => new Date(iso).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function TaskActivity({ pid, xid }: { pid: string; xid: string }) {
  const detail = useProjects((s) => s.detail);
  const toast = useApp((s) => s.toast);
  const [seen, setSeen] = useState<Activity | null>(null);
  const [text, setText] = useState(drafts.get(xid) ?? "");
  const [editing, setEditing] = useState<TaskComment | null>(null);
  const [asked, setAsked] = useState(0);

  // Every change of the task is a new line here.
  useEffect(() => {
    let gone = false;
    api.issueActivity(pid, xid).then((a) => { if (!gone) setSeen(a); }, () => undefined);
    return () => { gone = true; };
  }, [pid, xid, detail, asked]);

  const act = async (work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work();
      setAsked((n) => n + 1);
      return true;
    } catch (e) {
      toast("error", (e as Error).message);
      return false;
    }
  };
  const write = (v: string) => { setText(v); drafts.set(xid, v); };
  const send = async () => {
    if (text.trim() && await act(() => api.commentSave(pid, xid, { text }))) write("");
  };
  const { comments = [], history = [] } = seen ?? {};

  return (
    <div className="space-y-3">
      {comments.length > 0 && (
        <ul className="space-y-3" aria-label="Comentarios">
          {comments.map((c) => {
            const person = detail?.people.find((p) => p.id === c.by);
            const mine = !c.by || c.by === detail?.me?.id;
            return (
              <li key={c.id} className="group flex gap-2.5">
                <Avatar person={person ?? { id: c.by, name: c.name || "Tú", colour: "#8b8b96" }} size={24} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[12px] text-dim">
                    <span className="font-semibold text-text">{person?.name ?? (c.name || "Tú")}</span>
                    <span>{when(c.at)}{c.edited ? " · editado" : ""}</span>
                    {mine && editing?.id !== c.id && (
                      <span className="flex gap-2 opacity-0 focus-within:opacity-100 group-hover:opacity-100">
                        <button type="button" className="hover:text-text" onClick={() => setEditing(c)}>Editar</button>
                        <button type="button" className="hover:text-danger" onClick={async () => {
                          if (await confirmAction("Eliminar comentario", "Se mueve a la papelera de la vault.", "Eliminar", true)) await act(() => api.commentDelete(pid, xid, c.id));
                        }}>Eliminar</button>
                      </span>
                    )}
                  </div>
                  {editing?.id === c.id ? (
                    <div className="mt-1 space-y-1.5">
                      <textarea autoFocus aria-label="Editar comentario" rows={3} className={cn(input, "w-full")} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
                      <div className="flex gap-2">
                        <GhostButton onClick={async () => { if (await act(() => api.commentSave(pid, xid, editing))) setEditing(null); }}>Guardar comentario</GhostButton>
                        <GhostButton className="border-transparent" onClick={() => setEditing(null)}>Cancelar</GhostButton>
                      </div>
                    </div>
                  ) : <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-text">{c.text}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex items-end gap-2">
        <textarea aria-label="Escribir un comentario" rows={2} placeholder="Escribe un comentario…" className={cn(input, "min-w-0 flex-1 resize-y")} value={text} onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send(); }} />
        <GhostButton onClick={() => void send()} disabled={!text.trim()}>Comentar</GhostButton>
      </div>
      {history.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[12.5px] text-dim hover:text-text">Historial ({history.length})</summary>
          <ul className="mt-2 space-y-1.5" aria-label="Historial">
            {[...history].reverse().map((h, n) => (
              <li key={`${h.at}-${n}`} className="flex gap-3 text-[12.5px]">
                <span className="w-28 flex-none text-faint">{when(h.at)}</span>
                <span className="min-w-0 break-words text-dim">{capital(`${h.name ? `${h.name} ` : ""}${changeText(h, detail?.project.kind)}`)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
