// Planificar: the backlog and the cycles. Tasks go from one to the other by dragging them or with their selector.

import { Repeat } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { api } from "../../lib/bridge";
import { addDays, weekStart } from "../../lib/habits";
import { capacityNotice } from "../../lib/projectMeasure";
import { planOf } from "../../lib/projectPlan";
import { epicsOf, isSoftware, pointsText } from "../../lib/projectSoftware";
import { shortDate, todayIso } from "../../lib/tasks";
import { minutesText } from "../../lib/timeLog";
import type { Issue, ProjectCycle } from "../../lib/types";
import { useProjects } from "../../store/projects";
import { BlockProgress } from "../common/charts";
import { Chip, GhostButton, inputBase, PrimaryButton } from "../common/forms";
import { cn, confirmAction } from "../ui";
import { ink } from "../../lib/ink";
import { DueChip, PriorityMark, SoftwareChips, WaitsChip } from "./IssueBits";
import { PersonMark } from "./People";
import { hasRetro, RetroDialog, RetroNotes } from "./Retro";
import { useRun } from "./useRun";

const small = cn(inputBase, "py-1 text-[12px]");
const WEEKS: Array<[number, string]> = [[1, "1 semana"], [2, "2 semanas"], [4, "4 semanas"]];

function StartCycles({ pid }: { pid: string }) {
  const run = useRun();
  const [weeks, setWeeks] = useState(2);
  const [monday, setMonday] = useState(false);
  return (
    <section aria-label="Trabajar por ciclos" className="rounded-xl border border-line bg-card p-4">
      <h2 className="flex items-center gap-2 text-[14px] font-semibold text-text"><Repeat size={15} className="text-accent-text" /> Trabaja por ciclos</h2>
      <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-dim">
        Elige qué harás en las próximas semanas y deja el resto en el backlog. Lo que no termines pasa solo al ciclo siguiente.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select aria-label="Duración del ciclo" className={small} value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
          {WEEKS.map(([n, label]) => <option key={n} value={n}>Ciclos de {label}</option>)}
        </select>
        <select aria-label="Cuándo empieza" className={small} value={monday ? "lunes" : "hoy"} onChange={(e) => setMonday(e.target.value === "lunes")}>
          <option value="hoy">Empezar hoy</option>
          <option value="lunes">Empezar el próximo lunes</option>
        </select>
        <PrimaryButton onClick={() => void run(() => api.cyclesStart(pid, weeks, monday ? addDays(weekStart(todayIso()), 7) : null))}>Empezar</PrimaryButton>
      </div>
    </section>
  );
}

function TaskRow({ task, cycles, epics }: { task: Issue; cycles: ProjectCycle[]; epics: Map<string, Issue> | null }) {
  const openIssue = useProjects((s) => s.openIssue);
  const updateIssue = useProjects((s) => s.updateIssue);
  const open = cycles.filter((c) => c.state !== "cerrado");
  return (
    <li draggable={open.length > 0} data-task={task.id} onDragStart={(e) => { e.dataTransfer.setData("text/nv-task", task.id); e.dataTransfer.effectAllowed = "move"; }}
      className="flex items-center gap-2.5 px-3 py-1.5 hover:bg-hover">
      <span className="text-[12px]" style={{ color: ink(task.type_colour) }} title={task.type}>{task.icon}</span>
      <span className="w-14 flex-none truncate font-mono text-[11px] text-faint">{task.key}</span>
      <button type="button" onClick={() => openIssue(task.id)}
        className={cn("min-w-0 flex-1 truncate text-left text-[13px]", task.done ? "text-faint line-through" : "text-text")}>{task.title}</button>
      {task.carried > 0 && !task.done && (
        <span className="flex-none" title={`Pasó ${task.carried} ${task.carried === 1 ? "vez" : "veces"} al ciclo siguiente sin terminar`}>
          <Chip colour={task.carried > 1 ? "var(--nv-warn)" : undefined}>↻ {task.carried}</Chip>
        </span>
      )}
      {epics && <SoftwareChips task={task} epic={epics.get(task.id)} />}
      <WaitsChip task={task} />
      <PriorityMark p={task.priority} />
      <DueChip issue={task} />
      {task.estimate_min ? <span className="flex-none font-mono text-[11px] text-faint">{minutesText(task.estimate_min)}</span> : null}
      <span className="max-w-28 flex-none truncate text-[11.5px] text-dim">{task.status}</span>
      <PersonMark id={task.assignee} />
      {open.length > 0 && (
        <select aria-label={`Ciclo de ${task.key}`} className={cn(small, "w-36 flex-none")} value={open.some((c) => c.id === task.cycle) ? task.cycle : ""}
          onChange={(e) => void updateIssue(task.id, { cycle: e.target.value })}>
          <option value="">Backlog</option>
          {open.map((c) => <option key={c.id} value={c.id}>Ciclo {c.number} · {c.state}</option>)}
        </select>
      )}
    </li>
  );
}

/** A list of tasks that others can be dropped on, with a line to write new ones. */
function TaskList({ label, cycle, tasks, cycles, epics, empty, children }: {
  label: string; cycle: string; tasks: Issue[]; cycles: ProjectCycle[]; epics: Map<string, Issue> | null; empty: string; children: ReactNode;
}) {
  const pid = useProjects((s) => s.openId)!;
  const updateIssue = useProjects((s) => s.updateIssue);
  const run = useRun();
  const [over, setOver] = useState(false);
  const [title, setTitle] = useState("");
  const add = async () => {
    const text = title.trim();
    if (text && await run(() => api.issueCreate(pid, { title: text, cycle }))) setTitle("");
  };
  return (
    <section aria-label={label} className={cn("rounded-xl border bg-card", over ? "border-accent" : "border-line")}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("text/nv-task")) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => {
        const id = e.dataTransfer.getData("text/nv-task");
        setOver(false);
        if (id && !tasks.some((t) => t.id === id)) void updateIssue(id, { cycle });
      }}>
      <header className="space-y-2 border-b border-line px-4 py-3">{children}</header>
      {tasks.length ? <ul className="divide-y divide-line">{tasks.map((t) => <TaskRow key={t.id} task={t} cycles={cycles} epics={epics} />)}</ul>
        : <p className="px-4 py-3 text-[12.5px] text-faint">{empty}</p>}
      <div className="border-t border-line px-3 py-2">
        <input aria-label={`Añadir tarea a ${label}`} placeholder="+ Añadir tarea y pulsar Intro" value={title} onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void add(); }}
          className="w-full bg-transparent px-1 text-[13px] text-text outline-none placeholder:text-faint" />
      </div>
    </section>
  );
}

function CycleHeader({ cycle, pid, pace, pacePoints, colour, children }: {
  cycle: ProjectCycle; pid: string; pace: number | null; pacePoints: number | null; colour: string; children?: ReactNode;
}) {
  const run = useRun();
  const [goal, setGoal] = useState(cycle.goal);
  const when = cycle.state === "próximo" ? ""
    : cycle.days_left > 0 ? ` · ${cycle.days_left === 1 ? "queda 1 día" : `quedan ${cycle.days_left} días`}` : cycle.days_left === 0 ? " · termina hoy" : " · en pausa";
  const tooMuch = capacityNotice(cycle, pace, pacePoints);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-[14px] font-semibold text-text">Ciclo {cycle.number} <span className="font-normal text-accent-text">· {cycle.state}</span></h2>
        <span className="text-[12px] text-dim">{shortDate(cycle.start)} – {shortDate(cycle.end)}{when}</span>
        <span className="flex-1" />
        {cycle.estimate_min > 0 && <span className="text-[12px] text-dim">{minutesText(cycle.estimate_min)} estimados</span>}
        {cycle.points > 0 && <span className="text-[12px] text-dim">{cycle.points_done}/{pointsText(cycle.points)}</span>}
        <span className="text-[12px] text-dim">{cycle.finished}/{cycle.total} terminadas</span>
        <BlockProgress value={cycle.total ? cycle.finished / cycle.total : 0} colour={colour} />
      </div>
      <input aria-label={`Objetivo del ciclo ${cycle.number}`} placeholder="Objetivo del ciclo: ¿qué quieres tener listo?" value={goal} onChange={(e) => setGoal(e.target.value)}
        onBlur={() => { if (goal.trim() !== cycle.goal) void run(() => api.cycleUpdate(pid, cycle.id, { goal })); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        className="w-full rounded-md bg-transparent px-1 text-[12.5px] text-text outline-none placeholder:text-faint focus:bg-surface" />
      {tooMuch && <p className="text-[12px] text-warn">{tooMuch}</p>}
      {children}
    </>
  );
}

export function Planning() {
  const detail = useProjects((s) => s.detail)!;
  const run = useRun();
  const { project: p, cycles, pace, pace_points } = detail;
  const plan = planOf(detail);
  const epics = useMemo(() => (isSoftware(p) ? epicsOf(detail.issues) : null), [detail, p]);
  const [looking, setLooking] = useState<string | null>(null);
  const last = isSoftware(p) ? plan.closed[0] : undefined;
  const paused = p.status === "Pausado" || p.status === "Terminado";

  const stop = async () => {
    if (await confirmAction("Dejar de usar ciclos", "Las tareas sin terminar vuelven al backlog. Los ciclos anteriores se conservan.", "Dejar de usarlos")) await run(() => api.cyclesStop(p.id));
  };

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-6 pt-3">
      {p.cycle_weeks ? (
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Duración de los próximos ciclos" className={small} value={p.cycle_weeks} onChange={(e) => void run(() => api.cyclesStart(p.id, Number(e.target.value), null))}>
            {WEEKS.map(([n, label]) => <option key={n} value={n}>Ciclos de {label}</option>)}
          </select>
          <GhostButton onClick={() => void stop()}>Dejar de usar ciclos</GhostButton>
          {paused && <span className="text-[12px] text-warn">Los ciclos no avanzan mientras el proyecto esté «{p.status}».</span>}
        </div>
      ) : <StartCycles pid={p.id} />}

      {plan.open.map(({ cycle, tasks }) => (
        <TaskList key={cycle.id} label={`Ciclo ${cycle.number}`} cycle={cycle.id} tasks={tasks} cycles={cycles} epics={epics}
          empty={cycle.state === "actual" ? "Arrastra aquí lo que harás en este ciclo, o elígelo en el selector de cada tarea." : "Lo que ya sabes que toca después."}>
          <CycleHeader cycle={cycle} pid={p.id} pace={pace} pacePoints={isSoftware(p) ? pace_points : null} colour={p.colour}>
            {last && cycle.state === "actual" && (last.retro.change
              ? <p className="text-[12px] text-dim"><span className="font-semibold">Del ciclo {last.number}, qué cambiar:</span> {last.retro.change}</p>
              : !hasRetro(last) && last.total > 0 && (
                <p className="text-[12px] text-dim">El ciclo {last.number} terminó con {last.finished} de {last.total} tareas.{" "}
                  <button type="button" className="text-accent-text hover:underline" onClick={() => setLooking(last.id)}>Anotar qué salió bien y qué cambiar</button></p>
              ))}
          </CycleHeader>
        </TaskList>
      ))}

      <TaskList label="Backlog" cycle="" tasks={plan.backlog} cycles={cycles} epics={epics} empty="No queda nada sin planificar.">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 className="text-[14px] font-semibold text-text">Backlog <span className="font-normal text-faint">{plan.backlog.length}</span></h2>
          <span className="text-[12px] text-dim">Lo que queda por hacer y todavía no tiene fecha de trabajo. Primero, lo más urgente.</span>
        </div>
      </TaskList>

      {plan.closed.length > 0 && (
        <details className="rounded-xl border border-line bg-card px-4 py-3">
          <summary className="cursor-pointer text-[13px] font-semibold text-dim">Ciclos anteriores ({plan.closed.length})</summary>
          <ul className="mt-2 space-y-1.5">
            {plan.closed.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 text-[12.5px]">
                <span className="font-semibold text-text">Ciclo {c.number}</span>
                <span className="text-dim">{shortDate(c.start)} – {shortDate(c.end)}</span>
                <span className="min-w-0 flex-1 truncate text-faint">{c.goal}</span>
                {c.points > 0 && <span className="text-dim">{c.points_done}/{pointsText(c.points)}</span>}
                <span className="text-dim">{c.finished}/{c.total} terminadas</span>
                {isSoftware(p) && <button type="button" className="text-accent-text hover:underline" aria-label={`Retrospectiva del ciclo ${c.number}`} onClick={() => setLooking(c.id)}>{hasRetro(c) ? "Editar retrospectiva" : "Retrospectiva"}</button>}
                {isSoftware(p) && <RetroNotes cycle={c} />}
              </li>
            ))}
          </ul>
        </details>
      )}
      {looking && <RetroDialog key={looking} pid={p.id} cycle={cycles.find((c) => c.id === looking)!} onClose={() => setLooking(null)} />}
    </div>
  );
}
