// Tablero: the project's workflow columns, whole or split in lanes; drag cards between and within them.

import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { type BoardView, keepBoardView, type Lane, laneChange, lanesOf, readBoardView } from "../../lib/projectBoard";
import { matcher } from "../../lib/projectFilter";
import { limitOf } from "../../lib/projectMeasure";
import { columnIndex, inCycle, type CycleView } from "../../lib/projectPlan";
import { epicsOf, groupWords, isSoftware, pointsText, typeName } from "../../lib/projectSoftware";
import { todayIso } from "../../lib/tasks";
import type { Issue, Project } from "../../lib/types";
import { useProjects } from "../../store/projects";
import { Chip, inputBase } from "../common/forms";
import { cn, IconButton } from "../ui";
import { FilterBar } from "./FilterBar";
import { DueChip, OwnChips, PriorityMark, SoftwareChips, WaitsChip } from "./IssueBits";
import { PersonMark } from "./People";
import { ink } from "../../lib/ink";

const byOrder = (a: Issue, b: Issue): number => a.order - b.order || a.number - b.number;
const sumPoints = (tasks: Issue[]): number => tasks.reduce((n, i) => n + (i.points ?? 0), 0);

function TaskCard({ task: i, project: p, epic, compact, faded, onDrag, onDrop }: {
  task: Issue; project: Project; epic?: Issue; compact: boolean; faded: boolean; onDrag: () => void; onDrop: () => void;
}) {
  const openIssue = useProjects((s) => s.openIssue);
  const kind = <span className="text-[12px]" style={{ color: ink(i.type_colour) }} title={typeName(i.type, p)}>{i.icon}</span>;
  const code = <span className="flex-none font-mono text-[11px] text-faint">{i.key}</span>;
  return (
    <button
      type="button"
      data-card={i.id}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", i.id);
        e.dataTransfer.effectAllowed = "move";
        onDrag();
      }}
      onDragEnd={onDrop}
      onClick={() => openIssue(i.id)}
      title={compact ? i.title : undefined}
      className={cn("block w-full rounded-lg border border-line bg-card text-left hover:border-line-strong", compact ? "px-2.5 py-1.5" : "p-2.5", faded && "opacity-40")}
    >
      {compact ? (
        <div className="flex items-center gap-1.5">
          {kind}
          {code}
          <span className={cn("min-w-0 flex-1 truncate text-[12.5px]", i.done ? "text-faint line-through" : "text-text")}>{i.title}</span>
          <WaitsChip task={i} />
          {i.overdue && <DueChip issue={i} />}
          <PriorityMark p={i.priority} />
          <PersonMark id={i.assignee} />
        </div>
      ) : (
        <>
          <div className={cn("text-[13px] leading-snug", i.done ? "text-faint line-through" : "text-text")}>{i.title}</div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {kind}
            {code}
            <PriorityMark p={i.priority} />
            {isSoftware(p) && <SoftwareChips task={i} epic={epic} />}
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
        </>
      )}
    </button>
  );
}

const sel = cn(inputBase, "py-1 text-[12px]");

function ViewPicker({ view, onView }: { view: BoardView; onView: (v: BoardView) => void }) {
  const p = useProjects((s) => s.detail)!.project;
  return (
    <>
      <select aria-label="Carriles" className={sel} value={view.lanes} onChange={(e) => onView({ ...view, lanes: e.target.value as BoardView["lanes"] })}>
        <option value="">Sin carriles</option>
        <option value="goal">Carriles por {groupWords(p).one}</option>
        <option value="person">Carriles por responsable</option>
        <option value="priority">Carriles por prioridad</option>
      </select>
      <select aria-label="Tarjetas" className={sel} value={view.size} onChange={(e) => onView({ ...view, size: e.target.value as BoardView["size"] })}>
        <option value="full">Tarjetas detalladas</option>
        <option value="compact">Tarjetas compactas</option>
      </select>
    </>
  );
}

export function Kanban() {
  const detail = useProjects((s) => s.detail)!;
  const moveIssue = useProjects((s) => s.moveIssue);
  const setCreating = useProjects((s) => s.setCreating);
  const filter = useProjects((s) => s.filter);
  const chosenView = useProjects((s) => s.cycleView);
  const setCycleView = useProjects((s) => s.setCycleView);
  const [view, setView] = useState(readBoardView);
  const [folded, setFolded] = useState<string[]>([]);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ lane: string; col: string; index: number } | null>(null);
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
  const shown = detail.issues.filter((i) => isCard(i) && inView(i) && passes(i)).sort(byOrder);
  const lanes = view.lanes ? lanesOf(view.lanes, shown, detail) : null;

  const stopDrag = () => {
    setDrag(null);
    setOver(null);
  };
  const drop = (lane: Lane | null, col: string, cards: Issue[]) => {
    const rest = (list: Issue[]) => list.filter((i) => i.id !== drag).map((i) => i.id);
    const task = detail.issues.find((i) => i.id === drag);
    if (task && over) {
      const column = detail.issues.filter((i) => i.status === col).sort(byOrder);
      const put = lane && laneChange(view.lanes, lane, task, detail.issues);
      void moveIssue(task.id, col, columnIndex(rest(column), rest(cards), over.index), put ?? undefined);
    }
    stopDrag();
  };

  const headOf = (col: string) => {
    const cards = shown.filter((i) => i.status === col);
    const points = sumPoints(cards);
    // The filters hide tasks, but they are still there.
    const held = detail.issues.filter((i) => i.status === col && isCard(i) && inView(i)).length;
    const limit = software ? limitOf(p.limits, col, held) : null;
    const head = (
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
    );
    return { head, full: Boolean(limit?.over) };
  };

  /** Where the tasks of a column are, whole or of one lane. */
  const cellOf = (lane: Lane | null, col: string, head: ReactNode, full: boolean) => {
    const cards = (lane?.tasks ?? shown).filter((i) => i.status === col);
    const here = over?.lane === (lane?.id ?? "") && over.col === col ? over.index : null;
    return (
      <section
        key={col}
        data-column={col}
        aria-label={lane ? `${lane.name}: ${col}` : undefined}
        className={cn("flex w-[280px] flex-none flex-col rounded-xl border bg-panel", here !== null ? "border-accent" : full ? "border-warn" : "border-line")}
        onDragOver={(e) => {
          if (!drag) return;
          e.preventDefault();
          const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-card]"));
          const index = items.filter((el) => el.dataset.card !== drag && el.getBoundingClientRect().top + el.offsetHeight / 2 < e.clientY).length;
          setOver({ lane: lane?.id ?? "", col, index });
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          drop(lane, col, cards);
        }}
      >
        {head}
        <div className={cn("min-h-[40px] flex-1 px-2 pb-2", view.size === "compact" ? "space-y-1" : "space-y-2", lane ? "pt-2" : "overflow-y-auto")}>
          {cards.map((i, n) => (
            <div key={i.id}>
              {here === n && drag !== i.id && <div className="mb-2 h-0.5 rounded bg-accent" />}
              <TaskCard task={i} project={p} epic={view.lanes === "goal" ? undefined : epics?.get(i.id)} compact={view.size === "compact"} faded={drag === i.id} onDrag={() => setDrag(i.id)} onDrop={stopDrag} />
            </div>
          ))}
          {here !== null && here >= cards.filter((c) => c.id !== drag).length && <div className="h-0.5 rounded bg-accent" />}
        </div>
      </section>
    );
  };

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
        <ViewPicker view={view} onView={(v) => { setView(v); keepBoardView(v); setFolded([]); }} />
      </FilterBar>
      {!lanes ? (
        <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-5 pb-4">
          {p.columns.map((col) => {
            const { head, full } = headOf(col);
            return cellOf(null, col, head, full);
          })}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto px-5 pb-4">
          <div className="w-max min-w-full space-y-3">
            <div className="sticky top-0 z-10 flex gap-3 bg-surface pb-1">
              {p.columns.map((col) => {
                const { head, full } = headOf(col);
                return <div key={col} className={cn("w-[280px] flex-none rounded-xl border bg-panel", full ? "border-warn" : "border-line")}>{head}</div>;
              })}
            </div>
            {lanes.map((lane) => {
              const open = !folded.includes(lane.id);
              const points = sumPoints(lane.tasks);
              return (
                <section key={lane.id} aria-label={`Carril ${lane.name}`}>
                  <button type="button" aria-expanded={open} onClick={() => setFolded(open ? [...folded, lane.id] : folded.filter((x) => x !== lane.id))}
                    className="sticky left-0 mb-1.5 flex max-w-[600px] items-center gap-2 rounded-md px-1 py-0.5 text-left hover:bg-hover">
                    {open ? <ChevronDown size={14} className="flex-none text-faint" /> : <ChevronRight size={14} className="flex-none text-faint" />}
                    {lane.colour && <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: lane.colour }} />}
                    <span className="truncate text-[13px] font-semibold text-text">{lane.name}</span>
                    <span className="flex-none text-[11.5px] text-faint">{lane.tasks.length}{points > 0 && ` · ${pointsText(points)}`}</span>
                  </button>
                  {open && <div className="flex gap-3">{p.columns.map((col) => cellOf(lane, col, null, false))}</div>}
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
