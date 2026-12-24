// The filters of the board and the list: the same ones, and the ones kept with a name.

import { Bookmark, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { api } from "../../lib/bridge";
import { EMPTY_FILTER, isEmptyFilter, NOBODY, sameFilter } from "../../lib/projectFilter";
import { valueText } from "../../lib/projectOwn";
import { capital, groupWords, isSoftware, typeName, typesOf } from "../../lib/projectSoftware";
import type { OwnField, TaskFilter } from "../../lib/types";
import { useProjects } from "../../store/projects";
import { Field, GhostButton, input, inputBase, Modal, PrimaryButton, PRIORITY_NAMES } from "../common/forms";
import { cn } from "../ui";
import { useRun } from "./useRun";

const small = cn(inputBase, "max-w-52 py-1 text-[12px]");

function SaveDialog({ onClose }: { onClose: () => void }) {
  const { project: p } = useProjects((s) => s.detail)!;
  const filter = useProjects((s) => s.filter);
  const run = useRun();
  const [name, setName] = useState("");
  const save = async () => {
    // With the name of another it takes its place.
    const rest = p.filters.filter((f) => f.name.toLowerCase() !== name.trim().toLowerCase());
    if (await run(() => api.projectsUpdate(p.id, { filters: [...rest, { name, filter }] }))) onClose();
  };
  return (
    <Modal title="Guardar filtro" onClose={onClose} width={380}
      footer={<><span className="flex-1" /><GhostButton onClick={onClose}>Cancelar</GhostButton><PrimaryButton onClick={() => void save()}>Guardar</PrimaryButton></>}>
      <Field label="Nombre"><input autoFocus className={input} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} placeholder="p. ej. Errores urgentes" /></Field>
      <p className="text-[12px] text-dim">Queda en el proyecto, para el tablero y la lista.</p>
    </Modal>
  );
}

/** `children`: what only one of the two has, next to the search. */
export function FilterBar({ children }: { children?: ReactNode }) {
  const detail = useProjects((s) => s.detail)!;
  const meta = useProjects((s) => s.meta);
  const f = useProjects((s) => s.filter);
  const setFilter = useProjects((s) => s.setFilter);
  const run = useRun();
  const [saving, setSaving] = useState(false);
  const { project: p, issues, people, versions } = detail;
  const labels = useMemo(() => [...new Set(issues.flatMap((i) => i.labels))].sort(), [issues]);
  const set = (patch: Partial<TaskFilter>) => setFilter({ ...f, ...patch });
  const setOwn = (id: string, value: string) => set({ own: { ...f.own, [id]: value } });
  const group = capital(groupWords(p).one);
  const current = p.filters.find((x) => sameFilter(x.filter, f));
  /** The ones worth choosing from: what is written freely is searched, not listed. */
  const choices = (x: OwnField): string[] => (x.kind === "list" ? x.options : x.kind === "check" ? ["sí", "no"]
    : x.kind === "text" ? [...new Set(issues.map((i) => valueText(i.fields[x.id])).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")) : []);

  return (
    <div className="flex flex-none flex-wrap items-center gap-2 px-5 py-2.5">
      <input className={cn(small, "w-48")} placeholder="Buscar tareas…" value={f.q} onChange={(e) => set({ q: e.target.value })} />
      {children}
      {p.filters.length > 0 && (
        <select aria-label="Filtros guardados" className={small} value={current?.id ?? ""} onChange={(e) => setFilter(p.filters.find((x) => x.id === e.target.value)?.filter ?? EMPTY_FILTER)}>
          <option value="">Filtros guardados</option>
          {p.filters.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      )}
      <select aria-label="Filtrar por tipo" className={small} value={f.type} onChange={(e) => set({ type: e.target.value })}>
        <option value="">Tipo: todos</option>
        {typesOf(meta?.types ?? [], p, f.type || undefined).filter((t) => t !== "Submeta" || !isSoftware(p)).map((t) => <option key={t} value={t}>{typeName(t, p)}</option>)}
      </select>
      {people.length > 0 && (
        <select aria-label="Responsable" className={small} value={f.person} onChange={(e) => set({ person: e.target.value })}>
          <option value="">Responsable: todos</option>
          {people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          <option value={NOBODY}>Sin responsable</option>
        </select>
      )}
      <select aria-label="Filtrar por prioridad" className={small} value={f.priority} onChange={(e) => set({ priority: Number(e.target.value) })}>
        <option value={0}>Prioridad: todas</option>
        {[4, 3, 2, 1].map((n) => <option key={n} value={n}>{PRIORITY_NAMES[n]}</option>)}
      </select>
      {labels.length > 0 && (
        <select aria-label="Filtrar por etiqueta" className={small} value={f.label} onChange={(e) => set({ label: e.target.value })}>
          <option value="">Etiqueta: todas</option>
          {labels.map((l) => <option key={l}>{l}</option>)}
        </select>
      )}
      <select aria-label={group} className={small} value={f.goal} onChange={(e) => set({ goal: e.target.value })}>
        <option value="">{group}: todas</option>
        {issues.filter((i) => i.type === "Submeta").map((g) => <option key={g.id} value={g.id}>{g.key} {g.title}</option>)}
      </select>
      {isSoftware(p) && versions.length > 0 && (
        <select aria-label="Filtrar por versión" className={small} value={f.version} onChange={(e) => set({ version: e.target.value })}>
          <option value="">Versión: todas</option>
          {versions.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      )}
      {p.fields.map((x) => [x, choices(x)] as const).filter(([, list]) => list.length > 0).map(([x, list]) => (
        <select key={x.id} aria-label={`Filtrar por ${x.name}`} className={small} value={f.own[x.id] ?? ""} onChange={(e) => setOwn(x.id, e.target.value)}>
          <option value="">{x.name}: todo</option>
          {list.map((o) => <option key={o} value={o}>{x.kind === "check" ? `${x.name}: ${o}` : o}</option>)}
        </select>
      ))}
      <label className="flex items-center gap-1.5 text-[12px] text-dim"><input type="checkbox" checked={f.overdue} onChange={(e) => set({ overdue: e.target.checked })} /> Vencidas</label>
      <label className="flex items-center gap-1.5 text-[12px] text-dim"><input type="checkbox" checked={f.week} onChange={(e) => set({ week: e.target.checked })} /> Vencen esta semana</label>
      {!isEmptyFilter(f) && (
        <>
          <GhostButton className="py-1 text-[12px]" onClick={() => setFilter(EMPTY_FILTER)}><X size={12} /> Quitar filtros</GhostButton>
          {current
            ? <GhostButton className="py-1 text-[12px]" onClick={() => void run(() => api.projectsUpdate(p.id, { filters: p.filters.filter((x) => x.id !== current.id) }))}>Olvidar «{current.name}»</GhostButton>
            : <GhostButton className="py-1 text-[12px]" onClick={() => setSaving(true)}><Bookmark size={12} /> Guardar filtro…</GhostButton>}
        </>
      )}
      {saving && <SaveDialog onClose={() => setSaving(false)} />}
    </div>
  );
}
