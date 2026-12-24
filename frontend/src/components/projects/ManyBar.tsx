// What can be done with several tasks of the list at once.

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/bridge";
import { groupWords, isSoftware, typeName, typesOf } from "../../lib/projectSoftware";
import { useApp } from "../../store/app";
import { useProjects } from "../../store/projects";
import { GhostButton, inputBase, PRIORITY_NAMES } from "../common/forms";
import { cn, confirmAction } from "../ui";
import { useRun } from "./useRun";

const small = cn(inputBase, "max-w-44 py-1 text-[12px]");
const NONE = "-";
const tasks = (n: number): string => `${n} ${n === 1 ? "tarea" : "tareas"}`;

/** A menu that does something and goes back to its name. */
function Do({ label, options, onPick }: { label: string; options: Array<[string, string]>; onPick: (value: string) => void }) {
  return (
    <select aria-label={`${label} de las elegidas`} className={small} value="" onChange={(e) => onPick(e.target.value === NONE ? "" : e.target.value)}>
      <option value="">{label}…</option>
      {options.map(([value, text]) => <option key={value} value={value || NONE}>{text}</option>)}
    </select>
  );
}

export function ManyBar({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const { project: p, issues, people, cycles, versions } = useProjects((s) => s.detail)!;
  const meta = useProjects((s) => s.meta);
  const toast = useApp((s) => s.toast);
  const run = useRun();
  const [label, setLabel] = useState("");
  const software = isSoftware(p);
  const words = groupWords(p);

  const change = async (fields: Record<string, unknown>) => {
    const open = issues.filter((i) => ids.includes(i.id) && !i.done && i.criteria.some((c) => !c.done)).length;
    await run(async () => {
      const { changed, skipped } = await api.issuesUpdate(p.id, ids, fields);
      const left = skipped ? ` En ${tasks(skipped)} no se aplica.` : "";
      const unchecked = fields.status === p.done_column && open ? ` ${open} con criterios sin marcar.` : "";
      toast("info", `${tasks(changed)} ${changed === 1 ? "cambiada" : "cambiadas"}.${left}${unchecked}`);
    });
  };
  const addLabel = async () => {
    if (label.trim()) await change({ add_labels: [label.trim()] });
    setLabel("");
  };
  const remove = async () => {
    if (await confirmAction("Eliminar tareas", `¿Eliminar ${tasks(ids.length)}, con sus subtareas? Van a la papelera de la vault.`, "Eliminar", true)
      && await run(() => api.issuesDelete(p.id, ids))) onDone();
  };
  const labels = [...new Set(issues.filter((i) => ids.includes(i.id)).flatMap((i) => i.labels))].sort();

  return (
    <div role="toolbar" aria-label="Cambiar las tareas elegidas" className="mx-5 mb-3 flex flex-none flex-wrap items-center gap-2 rounded-xl border border-accent bg-card px-3 py-2">
      <span className="text-[12.5px] font-semibold text-text">{ids.length === 1 ? "1 elegida" : `${ids.length} elegidas`}</span>
      <Do label="Estado" options={p.columns.map((c) => [c, c])} onPick={(status) => void change({ status })} />
      <Do label="Prioridad" options={[4, 3, 2, 1].map((n) => [String(n), PRIORITY_NAMES[n]!])} onPick={(v) => void change({ priority: Number(v) })} />
      <Do label="Tipo" options={typesOf(meta?.types ?? [], p).filter((t) => t !== "Submeta" && t !== "Subtarea").map((t) => [t, typeName(t, p)])} onPick={(type) => void change({ type })} />
      {people.length > 0 && <Do label="Responsable" options={[...people.map((x): [string, string] => [x.id, x.name]), ["", "Sin responsable"]]} onPick={(assignee) => void change({ assignee })} />}
      {p.cycle_weeks && <Do label="Ciclo" options={[...cycles.filter((c) => c.state !== "cerrado").map((c): [string, string] => [c.id, `Ciclo ${c.number} · ${c.state}`]), ["", "Backlog"]]} onPick={(cycle) => void change({ cycle })} />}
      {software && versions.some((v) => !v.released) && <Do label="Versión" options={[...versions.filter((v) => !v.released).map((v): [string, string] => [v.id, v.name]), ["", "Sin versión"]]} onPick={(version) => void change({ version })} />}
      <Do label={words.one === "épica" ? "Épica" : "Submeta"} options={[...issues.filter((i) => i.type === "Submeta").map((g): [string, string] => [g.id, g.title]), ["", `Sin ${words.one}`]]} onPick={(parent) => void change({ parent })} />
      <input aria-label="Añadir etiqueta a las elegidas" className={cn(small, "w-32")} placeholder="+ Etiqueta" value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void addLabel()} />
      {labels.length > 0 && <Do label="Quitar etiqueta" options={labels.map((l) => [l, l])} onPick={(l) => void change({ remove_labels: [l] })} />}
      <span className="flex-1" />
      <GhostButton danger onClick={() => void remove()}><Trash2 size={13} /> Eliminar</GhostButton>
    </div>
  );
}
