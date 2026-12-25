// The charts of a software project: what is left of the cycle, what each one finishes and how long a task takes.

import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { cycleBurndown, spread, velocity } from "../../lib/projectMeasure";
import { shortDate, todayIso } from "../../lib/tasks";
import type { TaskTime } from "../../lib/types";
import { useProjects } from "../../store/projects";
import { BarList, Columns, LineChart } from "../common/charts";
import { Panel } from "../common/StatTile";

const none = "text-[12.5px] text-faint";

export function CycleCharts() {
  const detail = useProjects((s) => s.detail)!;
  const [times, setTimes] = useState<TaskTime[]>([]);
  const pid = detail.project.id;
  useEffect(() => {
    let gone = false;
    api.projectTimes(pid).then((t) => { if (!gone) setTimes(t); }, () => undefined);
    return () => { gone = true; };
  }, [pid, detail]);

  const current = detail.cycles.find((c) => c.state === "actual");
  const burn = current ? cycleBurndown(current, detail.issues, todayIso()) : null;
  const speed = velocity(detail.cycles);
  const took = spread(times);
  return (
    <div className="grid grid-cols-3 gap-4 max-xl:grid-cols-2">
      <Panel title={current ? `Lo que queda del ciclo ${current.number}` : "Lo que queda del ciclo"} subtitle={burn ? `En ${burn.unit}, al final de cada día` : undefined}>
        {burn ? (
          <>
            <LineChart detailed width={320} labels={burn.days.map((d) => shortDate(d))} series={[
              { name: "Queda", values: burn.left, colour: "var(--nv-accent)" }, { name: "Ritmo parejo", values: burn.ideal, colour: "var(--nv-faint)", dashed: true },
            ]} />
            <p className="mt-1 flex gap-4 text-[11.5px] text-dim">
              <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-accent" /> Queda</span>
              <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-faint" /> Ritmo parejo</span>
            </p>
          </>
        ) : <p className={none}>{current ? "Este ciclo todavía no tiene tareas." : "Trabaja por ciclos, en «Planificar», para ver cuánto falta cada día."}</p>}
      </Panel>
      <Panel title="Velocidad" subtitle={speed.rows.length ? `${speed.unit === "puntos" ? "Puntos terminados" : "Tareas terminadas"} en cada ciclo` : undefined}>
        {speed.rows.length ? <Columns showValues height={160} values={speed.rows.map((r) => r.value)} labels={speed.rows.map((r) => `Ciclo ${r.number}`)} />
          : <p className={none}>Aparece cuando se cierra el primer ciclo con tareas.</p>}
      </Panel>
      <Panel title="Cuánto tarda una tarea" subtitle={took ? "Desde que se empieza hasta que se termina" : undefined}>
        {took ? (
          <>
            <BarList rows={took.rows} />
            <p className="mt-3 text-[12px] text-dim">{took.half === 0 ? "La mitad se termina el mismo día." : `La mitad se termina en ${took.half} ${took.half === 1 ? "día" : "días"} o menos.`}</p>
          </>
        ) : <p className={none}>Aparece cuando se termina la primera tarea.</p>}
      </Panel>
    </div>
  );
}
