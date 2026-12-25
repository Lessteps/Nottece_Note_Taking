// Bandeja: what was written down quickly, to decide if it goes to the backlog, to a cycle or nowhere.

import { Check, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/bridge";
import { PRIORITY_NAMES } from "../../lib/priority";
import { isSoftware, typeName, typesOf } from "../../lib/projectSoftware";
import { shortDate } from "../../lib/tasks";
import type { InboxItem } from "../../lib/types";
import { useProjects } from "../../store/projects";
import { GhostButton, input, inputBase, PrimaryButton } from "../common/forms";
import { cn, IconButton } from "../ui";
import { useRun } from "./useRun";

const small = cn(inputBase, "py-1 text-[12px]");

function Item({ item }: { item: InboxItem }) {
  const { project: p, cycles, people } = useProjects((s) => s.detail)!;
  const meta = useProjects((s) => s.meta);
  const run = useRun();
  const [title, setTitle] = useState(item.title);
  const [type, setType] = useState("Tarea");
  const [priority, setPriority] = useState(2);
  const [assignee, setAssignee] = useState("");
  const [busy, setBusy] = useState(false);
  const decide = async (work: () => Promise<unknown>) => {
    setBusy(true);
    if (!(await run(work))) setBusy(false);
  };
  const accept = (cycle: string) => decide(() => api.inboxAccept(p.id, item.id, { title: title.trim() || item.title, type, priority, ...(assignee && { assignee }), ...(cycle && { cycle }) }));
  const open = cycles.filter((c) => c.state !== "cerrado");
  return (
    <li aria-label={item.key} className="space-y-2 px-4 py-3">
      <div className="flex items-center gap-2">
        <span className="flex-none font-mono text-[11px] text-faint">{item.key}</span>
        <input aria-label={`Título de ${item.key}`} value={title} onChange={(e) => setTitle(e.target.value)}
          className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-0.5 text-[13.5px] text-text outline-none focus:bg-surface" />
        {item.created && <span className="flex-none text-[11.5px] text-faint">{shortDate(item.created)}</span>}
      </div>
      {item.description && <p className="whitespace-pre-wrap px-1 text-[12.5px] text-dim">{item.description}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <select aria-label={`Tipo de ${item.key}`} className={small} value={type} onChange={(e) => setType(e.target.value)}>
          {typesOf(meta?.types ?? ["Tarea"], p).filter((t) => t !== "Subtarea" && t !== "Submeta").map((t) => <option key={t} value={t}>{typeName(t, p)}</option>)}
        </select>
        <select aria-label={`Prioridad de ${item.key}`} className={small} value={priority} onChange={(e) => setPriority(Number(e.target.value))}>
          {[4, 3, 2, 1].map((n) => <option key={n} value={n}>{PRIORITY_NAMES[n]}</option>)}
        </select>
        {people.length > 0 && (
          <select aria-label={`Responsable de ${item.key}`} className={small} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Sin responsable</option>
            {people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        )}
        <span className="flex-1" />
        <PrimaryButton disabled={busy} onClick={() => void accept("")}><Check size={13} /> {open.length ? "Al backlog" : "Aceptar"}</PrimaryButton>
        {open.map((c) => <GhostButton key={c.id} disabled={busy} onClick={() => void accept(c.id)}>Al ciclo {c.state}</GhostButton>)}
        <IconButton title={`Descartar ${item.key}`} disabled={busy} onClick={() => void decide(() => api.issueDelete(p.id, item.id))}><Trash2 size={14} /></IconButton>
      </div>
    </li>
  );
}

export function Inbox() {
  const { project: p, inbox } = useProjects((s) => s.detail)!;
  const run = useRun();
  const [title, setTitle] = useState("");
  const add = async () => {
    const text = title.trim();
    if (text && await run(() => api.inboxAdd(p.id, text))) setTitle("");
  };
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
      <div className="mx-auto max-w-4xl space-y-4">
        <p className="text-[12.5px] text-dim">Anota aquí lo que surja y decide después. {isSoftware(p) ? "Ideas, pedidos o errores" : "Ideas o pedidos"} que no cuentan como tareas hasta que los aceptes.</p>
        <input autoFocus aria-label="Anotar en la bandeja" className={input} placeholder="Anotar algo y pulsar Intro" value={title} onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void add(); }} />
        {inbox.length ? <ul aria-label="Por decidir" className="divide-y divide-line rounded-xl border border-line bg-card">{inbox.map((i) => <Item key={i.id} item={i} />)}</ul>
          : <p className="py-10 text-center text-[13px] text-faint">No hay nada por decidir.</p>}
        {inbox.length > 0 && <p className="text-[11.5px] text-faint">Lo que descartes va a la papelera de la vault.</p>}
      </div>
    </div>
  );
}
