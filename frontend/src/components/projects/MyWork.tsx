// Mi trabajo: what needs attention today, from every project at once.

import { Inbox } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import type { MyWork as Work, WorkTask } from "../../lib/types";
import { useApp } from "../../store/app";
import { useProjects } from "../../store/projects";
import { inputBase } from "../common/forms";
import { cn } from "../ui";
import { DueChip, PriorityMark, WaitsChip } from "./IssueBits";
import { Avatar } from "./People";

/** To write something down without opening its project: it waits in the inbox of the one that is chosen. */
function QuickNote() {
  const cards = useProjects((s) => s.cards);
  const loadAll = useProjects((s) => s.loadAll);
  const open = useProjects((s) => s.open);
  const setTab = useProjects((s) => s.setTab);
  const toast = useApp((s) => s.toast);
  const [title, setTitle] = useState("");
  const [chosen, setChosen] = useState("");
  const live = cards.filter((p) => p.status !== "Terminado" && p.status !== "Pausado");
  const project = live.find((p) => p.id === chosen) ?? live[0];
  if (!project) return null;
  const add = async () => {
    const text = title.trim();
    if (!text) return;
    try {
      await api.inboxAdd(project.id, text);
      setTitle("");
      await loadAll();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  const waiting = cards.filter((p) => p.inbox > 0);
  return (
    <div className="mb-5 space-y-2">
      <div className="flex gap-2">
        <input aria-label="Anotar algo rápido" className={cn(inputBase, "min-w-0 flex-1")} placeholder="Anotar algo rápido y pulsar Intro: queda en la bandeja para decidir después" value={title}
          onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void add(); }} />
        <select aria-label="Bandeja de" className={cn(inputBase, "w-48")} value={project.id} onChange={(e) => setChosen(e.target.value)}>
          {live.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      {waiting.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-dim">
          <Inbox size={13} /> Por decidir:
          {waiting.map((p) => (
            <button key={p.id} type="button" className="rounded-md border border-line px-2 py-0.5 text-text hover:bg-hover" onClick={async () => { await open(p.id); setTab("bandeja"); }}>
              {p.name} <span className="font-mono text-[11px] text-accent-text">{p.inbox}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function MyWork() {
  const cards = useProjects((s) => s.cards);
  const loadAll = useProjects((s) => s.loadAll);
  const open = useProjects((s) => s.open);
  const openIssue = useProjects((s) => s.openIssue);
  const toast = useApp((s) => s.toast);
  const [work, setWork] = useState<Work | null>(null);
  const [all, setAll] = useState(false);

  // The cards are read again after any change in the projects.
  useEffect(() => {
    let gone = false;
    api.myWork(all).then((w) => { if (!gone) setWork(w); }, (e: Error) => toast("error", e.message));
    return () => { gone = true; };
  }, [cards, all, toast]);

  const finish = async (t: WorkTask) => {
    try {
      await api.issueMove(t.project.id, t.id, t.project.done_column, 10 ** 6);
      await loadAll();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-[21px] font-semibold text-text">Mi trabajo</h1>
        <span className="text-[12.5px] text-dim">Lo que toca ahora, de todos tus proyectos.</span>
        <span className="flex-1" />
        {work?.shared && (
          <select aria-label="De quién" className={cn(inputBase, "py-1 text-[12px]")} value={all ? "todas" : "mias"} onChange={(e) => setAll(e.target.value === "todas")}>
            <option value="mias">Mías y sin responsable</option>
            <option value="todas">De todas las personas</option>
          </select>
        )}
      </div>
      <QuickNote />
      {work && !work.groups.length && (
        <p className="mx-auto mt-16 max-w-md text-center text-[13px] leading-relaxed text-faint">
          Nada pendiente para hoy. Aquí aparecen las tareas vencidas, las de hoy, las bloqueadas, las que ya empezaste y las del ciclo actual.
        </p>
      )}
      <div className="space-y-5">
        {work?.groups.map((g) => (
          <section key={g.name} aria-label={g.name}>
            <h2 className={cn("mb-2 text-[14px] font-semibold", g.name === "Vencidas" ? "text-danger" : "text-text")}>{g.name} <span className="font-normal text-faint">{g.tasks.length}</span></h2>
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
              {g.tasks.map((t) => (
                <li key={t.id} className="flex items-center gap-2.5 px-3 py-2 hover:bg-hover">
                  <input type="checkbox" checked={false} aria-label={`Terminar ${t.key}`} className="accent-[var(--nv-mint)]" onChange={() => void finish(t)} />
                  <button type="button" className="min-w-0 flex-1 truncate text-left text-[13px] text-text" onClick={async () => { await open(t.project.id); openIssue(t.id); }}>
                    <span className="mr-2 font-mono text-[11px] text-faint">{t.key}</span>{t.title}
                  </button>
                  <WaitsChip keys={t.waits_for} />
                  <PriorityMark p={t.priority} />
                  <DueChip issue={t} />
                  <span className="max-w-28 flex-none truncate text-[11.5px] text-dim">{t.status}</span>
                  <span className="flex w-36 flex-none items-center gap-1.5 truncate text-[12px] text-dim">
                    <span className="h-2 w-2 flex-none rounded-full" style={{ background: t.project.colour }} />
                    <span className="truncate">{t.project.name}</span>
                  </span>
                  {t.person && <Avatar person={t.person} />}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
