import type { HomeOverview } from "../../lib/types";
import { useApp } from "../../store/app";
import { useProjects } from "../../store/projects";
import { cn } from "../ui";

type Project = HomeOverview["projects"]["active"][number];

export function HomeProjectCards({ projects, selected, select }: { projects: Project[]; selected: string | null; select: (id: string) => void }) {
  return (
    <>
      {projects.map((p) => {
        const isSelected = selected === p.id || (!selected && projects[0]?.id === p.id);
        const pct = Math.round(p.progress * 100);

        return (
          <div
            key={p.id}
            onClick={() => select(p.id)}
            className={cn(
              "p-3.5 rounded-xl bg-surface border cursor-pointer transition flex items-center justify-between",
              isSelected
                ? "border-accent/70 bg-accent-soft shadow-xs"
                : "border-line hover:border-accent/50"
            )}
          >
            <div className="flex items-center space-x-3">
              <div className="w-8 h-8 rounded-lg bg-elevated border border-accent/40 text-accent flex items-center justify-center text-xs">
                {p.icon || "📂"}
              </div>
              <div>
                <h4 className="text-xs font-semibold text-text">{p.name}</h4>
                <p className="text-[10px] text-dim font-mono">Proyecto activo</p>
              </div>
            </div>
            <div className="text-right">
              <span className="text-xs font-bold text-accent font-mono">{pct}%</span>
              <span className="text-[10px] text-emerald-400 block font-mono">En curso</span>
            </div>
          </div>
        );
      })}
    </>
  );
}

export function HomeProjectDetail({ activeProj, issues }: { activeProj: Project; issues: HomeOverview["projects"]["issues"] }) {
  const setModule = useApp((state) => state.setModule);
  const pct = Math.round(activeProj.progress * 100);
  const projIssues = issues.filter((i) => i.project.id === activeProj.id);

  return (
    <div className="lg:col-span-6 p-4 rounded-xl bg-surface border border-line flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between pb-2 border-b border-line">
          <div>
            <span className="text-[10px] font-mono uppercase text-accent tracking-wider">
              Proyecto Seleccionado
            </span>
            <h4 className="text-sm font-bold text-text">{activeProj.name}</h4>
          </div>
          <span className="text-base font-bold font-mono text-accent">{pct}%</span>
        </div>

        <div className="mt-4 space-y-2">
          <span className="text-xs font-mono text-dim block">
            Issues en sprint: {projIssues.length}
          </span>
          {projIssues.length > 0 ? (
            <div className="space-y-1.5">
              {projIssues.map((iss) => (
                <div key={iss.id} className="p-2 rounded-lg bg-card border border-line flex items-center justify-between text-xs">
                  <div className="flex items-center space-x-2 truncate">
                    <span className="font-mono text-accent text-[11px]">{iss.key}</span>
                    <span className={cn("text-text truncate", iss.done && "line-through text-faint")}>
                      {iss.title}
                    </span>
                  </div>
                  <span className={cn("font-mono text-[10px] shrink-0 ml-2", iss.done ? "text-emerald-400" : "text-faint")}>
                    {iss.done ? "Hecho" : iss.due || "En progreso"}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-faint italic py-2">Sin issues asignadas en el sprint actual.</p>
          )}
        </div>
      </div>

      <div className="pt-3 mt-4 border-t border-line flex justify-between items-center text-xs">
        <span className="text-faint font-mono text-[10px]">Progreso general: {pct}%</span>
        <button
          type="button"
          onClick={() => {
            useProjects.getState().open(activeProj.id);
            setModule("proyectos");
          }}
          className="text-accent hover:underline text-xs font-semibold cursor-pointer"
        >
          Abrir en Proyectos →
        </button>
      </div>
    </div>
  );
}
