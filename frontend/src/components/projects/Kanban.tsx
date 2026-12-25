// Tablero: the project's workflow columns; drag cards between and within them.

import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { addDays, weekStart } from "../../lib/habits";
import { limitOf } from "../../lib/projectMeasure";
import { columnIndex, inCycle, type CycleView } from "../../lib/projectPlan";
import { capital, epicsOf, groupWords, isSoftware, pointsText, typeName } from "../../lib/projectSoftware";
import { todayIso } from "../../lib/tasks";
import type { Issue } from "../../lib/types";
import { descendants, useProjects } from "../../store/projects";
import { Chip, inputBase, PRIORITY_NAMES } from "../common/forms";
import { cn, IconButton } from "../ui";
import { DueChip, PriorityMark, SoftwareChips, WaitsChip } from "./IssueBits";
import { PersonMark } from "./People";
import { ink } from "../../lib/ink";

export function Kanban() {
  const detail = useProjects((s) => s.detail)!;
  const openIssue = useProjects((s) => s.openIssue);
  const moveIssue = useProjects((s) => s.moveIssue);
  const setCreating = useProjects((s) => s.setCreating);
  const goal = useProjects((s) => s.goalFilter);
  const setGoal = useProjects((s) => s.setGoalFilter);
  const chosenView = useProjects((s) => s.cycleView);
  const setCycleView = useProjects((s) => s.setCycleView);
  const [q, setQ] = useState("");
  const [person, setPerson] = useState("");
  const [prio, setPrio] = useState(0);
  const [label, setLabel] = useState("");
  const [overdue, setOverdue] = useState(false);
  const [week, setWeek] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ col: string; index: number } | null>(null);
  const p = detail.project;
  // Until the first cycle starts there is no current one to show.
  const started = detail.cycles.some((c) => c.state === "actual");
  const cycleView = chosenView === "actual" && !started ? "todas" : chosenView;
  const inView = useMemo(() => inCycle(p.cycle_weeks ? cycleView : "todas", detail.cycles), [detail, cycleView, p.cycle_weeks]);
  const viewed = p.cycle_weeks ? detail.cycles.find((c) => c.state === cycleView)?.id : undefined;

  const labels = useMemo(() => [...new Set(detail.issues.flatMap((i) => i.labels))].sort(), [detail]);
  const software = isSoftware(p);
  const epics = useMemo(() => (software ? epicsOf(detail.issues) : null), [detail, software]);
  const goals = detail.issues.filter((i) => i.type === "Submeta");
  const inGoal = useMemo(() => (goal ? descendants(detail, goal) : null), [detail, goal]);
  const weekEnd = addDays(weekStart(todayIso()), 6);

  // A sub-goal with children groups work, and an epic always does: it is not a card itself.
  const isCard = (i: Issue) => !(i.type === "Submeta" && (software || i.children.length));
  const shown = (i: Issue) => {
    if (!isCard(i)) return false;
    if (q && !`${i.key} ${i.title} ${i.labels.join(" ")} ${i.description}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (prio && i.priority !== prio) return false;
    if (label && !i.labels.includes(label)) return false;
    if (inGoal && !inGoal.has(i.id)) return false;
    if (!inView(i)) return false;
    if (person && i.assignee !== (person === "nadie" ? "" : person)) return false;
    if (overdue && !i.overdue) return false;
    if (week && !(i.due && !i.done && i.due <= weekEnd)) return false;
    return true;
  };

  const sel = cn(inputBase, "py-1 text-[12px]");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none flex-wrap items-center gap-2 px-5 py-2.5">
        <input className={cn(sel, "w-48")} placeholder="Buscar tareas…" value={q} onChange={(e) => setQ(e.target.value)} />
        {p.cycle_weeks && (
          <select aria-label="Ciclo" className={sel} value={cycleView} onChange={(e) => setCycleView(e.target.value as CycleView)}>
            {started && <option value="actual">Ciclo actual</option>}
            <option value="próximo">Próximo ciclo</option>
            <option value="backlog">Backlog</option>
            <option value="todas">Todas las tareas</option>
          </select>
        )}
        {detail.people.length > 0 && (
          <select aria-label="Responsable" className={sel} value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Responsable: todos</option>
            {detail.people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            <option value="nadie">Sin responsable</option>
          </select>
        )}
        <select className={sel} value={prio} onChange={(e) => setPrio(Number(e.target.value))}>
          <option value={0}>Prioridad: todas</option>
          {[4, 3, 2, 1].map((n) => <option key={n} value={n}>{PRIORITY_NAMES[n]}</option>)}
        </select>
        <select className={sel} value={label} onChange={(e) => setLabel(e.target.value)}>
          <option value="">Etiqueta: todas</option>
          {labels.map((l) => <option key={l}>{l}</option>)}
        </select>
        <select aria-label={capital(groupWords(p).one)} className={sel} value={goal} onChange={(e) => setGoal(e.target.value)}>
          <option value="">{capital(groupWords(p).one)}: todas</option>
          {goals.map((g) => <option key={g.id} value={g.id}>{g.key} {g.title}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-[12px] text-dim"><input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} /> Vencidas</label>
        <label className="flex items-center gap-1.5 text-[12px] text-dim"><input type="checkbox" checked={week} onChange={(e) => setWeek(e.target.checked)} /> Vencen esta semana</label>
      </div>
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-5 pb-4">
        {p.columns.map((col) => {
          const column = detail.issues.filter((i) => i.status === col).sort((a, b) => a.order - b.order || a.number - b.number);
          const cards = column.filter(shown);
          const points = cards.reduce((n, i) => n + (i.points ?? 0), 0);
          // The filters hide tasks, but they are still there.
          const held = column.filter((i) => isCard(i) && inView(i)).length;
          const limit = software ? limitOf(p.limits, col, held) : null;
          return (
            <section
              key={col}
              data-column={col}
              className={cn("flex w-[280px] flex-none flex-col rounded-xl border bg-panel", over?.col === col ? "border-accent" : limit?.over ? "border-warn" : "border-line")}
              onDragOver={(e) => {
                if (!drag) return;
                e.preventDefault();
                const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-card]"));
                const index = items.filter((el) => el.dataset.card !== drag && el.getBoundingClientRect().top + el.offsetHeight / 2 < e.clientY).length;
                setOver({ col, index });
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const rest = (list: Issue[]) => list.filter((i) => i.id !== drag).map((i) => i.id);
                if (drag && over) void moveIssue(drag, col, columnIndex(rest(column), rest(cards), over.index));
                setDrag(null);
                setOver(null);
              }}
            >
              <header className="flex items-center gap-2 px-3 py-2.5">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-dim">{col}</span>
                {col === p.done_column && <span className="text-mint">✓</span>}
                <span className="font-mono text-[11px] text-faint">{cards.length}</span>
                {points > 0 && <span className="text-[11px] text-faint">{pointsText(points)}</span>}
                {limit && (
                  <span title={limit.over ? `Hay ${held} y el máximo es ${limit.limit}: termina algo antes de empezar otra cosa.` : `Hay ${held} de un máximo de ${limit.limit}`}>
                    <Chip colour={limit.over ? "var(--nv-warn)" : undefined}>{limit.over ? "⚠ " : ""}máx. {limit.limit}</Chip>
                  </span>
                )}
                <IconButton title={`Crear en ${col}`} className="ml-auto" onClick={() => setCreating({ status: col, ...(viewed && { cycle: viewed }) })}><Plus size={14} /></IconButton>
              </header>
              <div className="min-h-[40px] flex-1 space-y-2 overflow-y-auto px-2 pb-2">
                {cards.map((i, n) => (
                  <div key={i.id}>
                    {over?.col === col && over.index === n && drag !== i.id && <div className="mb-2 h-0.5 rounded bg-accent" />}
                    <button
                      type="button"
                      data-card={i.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", i.id);
                        e.dataTransfer.effectAllowed = "move";
                        setDrag(i.id);
                      }}
                      onDragEnd={() => {
                        setDrag(null);
                        setOver(null);
                      }}
                      onClick={() => openIssue(i.id)}
                      className={cn("block w-full rounded-lg border border-line bg-card p-2.5 text-left hover:border-line-strong", drag === i.id && "opacity-40")}
                    >
                      <div className={cn("text-[13px] leading-snug", i.done ? "text-faint line-through" : "text-text")}>{i.title}</div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="text-[12px]" style={{ color: ink(i.type_colour) }} title={typeName(i.type, p)}>{i.icon}</span>
                        <span className="font-mono text-[11px] text-faint">{i.key}</span>
                        <PriorityMark p={i.priority} />
                        {software && <SoftwareChips task={i} epic={epics?.get(i.id)} />}
                        <WaitsChip task={i} />
                        <DueChip issue={i} />
                        {i.card && i.carried > 1 && !i.done && <span title={`Pasó ${i.carried} veces al ciclo siguiente sin terminar`}><Chip colour="var(--nv-warn)">↻ {i.carried}</Chip></span>}
                        {i.labels.slice(0, 3).map((l) => <Chip key={l}>{l}</Chip>)}
                        <span className="ml-auto flex items-center gap-1.5">
                          {i.children.length > 0 && <span className="font-mono text-[10.5px] text-faint">↳ {i.children.length}</span>}
                          <PersonMark id={i.assignee} />
                        </span>
                      </div>
                    </button>
                  </div>
                ))}
                {over?.col === col && over.index >= cards.filter((c) => c.id !== drag).length && <div className="h-0.5 rounded bg-accent" />}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
