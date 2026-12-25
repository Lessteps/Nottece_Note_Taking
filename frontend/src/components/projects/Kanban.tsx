// Tablero: the project's workflow columns; drag cards between and within them.

import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { matcher } from "../../lib/projectFilter";
import { limitOf } from "../../lib/projectMeasure";
import { columnIndex, inCycle, type CycleView } from "../../lib/projectPlan";
import { epicsOf, isSoftware, pointsText, typeName } from "../../lib/projectSoftware";
import { todayIso } from "../../lib/tasks";
import type { Issue } from "../../lib/types";
import { useProjects } from "../../store/projects";
import { Chip, inputBase } from "../common/forms";
import { cn, IconButton } from "../ui";
import { FilterBar } from "./FilterBar";
import { DueChip, OwnChips, PriorityMark, SoftwareChips, WaitsChip } from "./IssueBits";
import { PersonMark } from "./People";
import { ink } from "../../lib/ink";

export function Kanban() {
  const detail = useProjects((s) => s.detail)!;
  const openIssue = useProjects((s) => s.openIssue);
  const moveIssue = useProjects((s) => s.moveIssue);
  const setCreating = useProjects((s) => s.setCreating);
  const filter = useProjects((s) => s.filter);
  const chosenView = useProjects((s) => s.cycleView);
  const setCycleView = useProjects((s) => s.setCycleView);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ col: string; index: number } | null>(null);
  const p = detail.project;
  // Until the first cycle starts there is no current one to show.
  const started = detail.cycles.some((c) => c.state === "actual");
  const cycleView = chosenView === "actual" && !started ? "todas" : chosenView;
  const inView = useMemo(() => inCycle(p.cycle_weeks ? cycleView : "todas", detail.cycles), [detail, cycleView, p.cycle_weeks]);
  const viewed = p.cycle_weeks ? detail.cycles.find((c) => c.state === cycleView)?.id : undefined;

  const software = isSoftware(p);
  const epics = useMemo(() => (software ? epicsOf(detail.issues) : null), [detail, software]);
  const passes = useMemo(() => matcher(filter, detail, todayIso()), [filter, detail]);

  // A sub-goal with children groups work, and an epic always does: it is not a card itself.
  const isCard = (i: Issue) => !(i.type === "Submeta" && (software || i.children.length));
  const shown = (i: Issue) => isCard(i) && inView(i) && passes(i);

  const sel = cn(inputBase, "py-1 text-[12px]");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <FilterBar>
        {p.cycle_weeks && (
          <select aria-label="Ciclo" className={sel} value={cycleView} onChange={(e) => setCycleView(e.target.value as CycleView)}>
            {started && <option value="actual">Ciclo actual</option>}
            <option value="próximo">Próximo ciclo</option>
            <option value="backlog">Backlog</option>
            <option value="todas">Todas las tareas</option>
          </select>
        )}
      </FilterBar>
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
                        <OwnChips task={i} />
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
