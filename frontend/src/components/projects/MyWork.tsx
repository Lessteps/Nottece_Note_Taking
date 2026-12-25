// Mi trabajo: what needs attention today, from every project at once.

import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import type { MyWork as Work, WorkTask } from "../../lib/types";
import { useApp } from "../../store/app";
import { useProjects } from "../../store/projects";
import { inputBase } from "../common/forms";
import { cn } from "../ui";
import { DueChip, PriorityMark, WaitsChip } from "./IssueBits";
import { Avatar } from "./People";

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
