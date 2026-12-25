// The epics of a software project in time.

import { useMemo } from "react";
import { roadMap } from "../../lib/projectMeasure";
import { epicColour } from "../../lib/projectSoftware";
import { MONTHS, shortDate, todayIso } from "../../lib/tasks";
import { descendants, issueById, useProjects } from "../../store/projects";
import { cn } from "../ui";
import { submetaNumbers } from "./submetaNumbers";

const share = (n: number): string => `${n * 100}%`;

/** `ids`: the epics that pass the filters of the panel. */
export function RoadMap({ ids }: { ids: Set<string> }) {
  const detail = useProjects((s) => s.detail)!;
  const openIssue = useProjects((s) => s.openIssue);
  const map = useMemo(() => roadMap(detail.issues.filter((i) => i.type !== "Submeta" || ids.has(i.id)), detail.cycles, todayIso()), [detail, ids]);
  const progress = (id: string): number => submetaNumbers([...descendants(detail, id)].flatMap((x) => issueById(detail, x) ?? [])).progress;

  if (!map.rows.length && !map.undated.length) return <p className="py-6 text-center text-[12.5px] text-faint">No hay épicas que mostrar.</p>;
  return (
    <section aria-label="Hoja de ruta" className="overflow-x-auto rounded-xl border border-line bg-card">
      {map.rows.length > 0 && (
        <div className="grid min-w-[640px] grid-cols-[220px_1fr]">
          <div className="border-b border-r border-line" />
          <div className="relative h-8 border-b border-line">
            {map.months.map((m) => (
              <span key={m.start} className="absolute inset-y-0 truncate border-l border-line px-2 py-1.5 text-[11.5px] text-dim first:border-l-0" style={{ left: share(m.left), width: share(m.width) }}>
                {MONTHS[Number(m.start.slice(5, 7)) - 1]}{m.start.slice(5, 7) === "01" || m.start === map.from ? ` ${m.start.slice(0, 4)}` : ""}
              </span>
            ))}
          </div>
          {map.rows.map((r) => {
            const done = progress(r.epic.id);
            const late = !r.epic.done && done < 1 && r.end < todayIso();
            const when = r.start === r.end ? shortDate(r.start) : `${shortDate(r.start)} – ${shortDate(r.end)}`;
            const colour = epicColour(r.epic);
            return (
              <div key={r.epic.id} className="contents">
                <button type="button" onClick={() => openIssue(r.epic.id)} className="min-w-0 border-r border-line px-3 py-2 text-left hover:bg-hover">
                  <span className="block truncate text-[13px] text-text">{r.epic.title}</span>
                  <span className={cn("block truncate text-[11px]", late ? "text-danger" : "text-faint")}>{when} · {Math.round(done * 100)} %{late ? " · atrasada" : ""}</span>
                </button>
                <div className="relative">
                  {map.months.slice(1).map((m) => <span key={m.start} className="absolute inset-y-0 border-l border-line" style={{ left: share(m.left) }} />)}
                  <button type="button" onClick={() => openIssue(r.epic.id)} aria-label={`${r.epic.title}, ${when}`}
                    title={`${r.epic.title}\n${when}\n${Math.round(done * 100)} % hecho${r.guessed ? "\nFechas tomadas de sus tareas y ciclos" : ""}`}
                    className={cn("absolute top-1/2 h-4 min-w-2 -translate-y-1/2 overflow-hidden rounded", r.guessed && "border border-dashed")}
                    style={{ left: share(r.left), width: share(r.width), background: `color-mix(in srgb, ${colour} 28%, transparent)`, borderColor: colour }}>
                    <span className="block h-full" style={{ width: share(done), background: colour }} />
                  </button>
                  <span className="pointer-events-none absolute inset-y-0 border-l-2 border-accent" style={{ left: share(map.today) }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="space-y-1 border-t border-line px-3 py-2 text-[12px] text-faint first:border-t-0">
        {map.rows.length > 0 && <p>La línea vertical es hoy.{map.rows.some((r) => r.guessed) && " Con borde punteado, las fechas salen de sus tareas y ciclos: ponle inicio y vencimiento a la épica para fijarlas."}</p>}
        {map.undated.length > 0 && (
          <p>Sin fechas todavía: {map.undated.map((e, n) => (
            <span key={e.id}>{n > 0 && ", "}<button type="button" className="text-accent-text hover:underline" onClick={() => openIssue(e.id)}>{e.title}</button></span>
          ))}</p>
        )}
      </div>
    </section>
  );
}
