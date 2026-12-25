// Project editor (create / edit, with its Kanban flow) and the create-issue form.

import { ArrowDown, ArrowUp, Check, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { todayIso } from "../../lib/tasks";
import { PROJECT_KINDS, projectKind } from "../../lib/projectKinds";
import { renameRules } from "../../lib/projectRules";
import type { ProjectPerson, ProjectRule } from "../../lib/types";
import { bugText, groupWords, isSoftware, POINTS, SEVERITIES, SOFTWARE, storyText, typeIcon, typeName, typesOf } from "../../lib/projectSoftware";
import { useApp } from "../../store/app";
import { descendants, useProjects } from "../../store/projects";
import { cn, IconButton } from "../ui";
import { ColourRow, Field, GhostButton, input, inputBase, Modal, PrimaryButton, PRIORITY_NAMES } from "../common/forms";

import { draftFields, draftTypes, OwnSettings, sentFields, sentTypes, type FieldDraft, type TypeDraft } from "./OwnSettings";
import { RulesSettings } from "./RulesSettings";

interface Col { name: string; was: string | null; limit?: number }

export function ProjectDialog() {
  const editing = useProjects((s) => s.editing);
  const setEditing = useProjects((s) => s.setEditing);
  const meta = useProjects((s) => s.meta);
  const areas = useProjects((s) => s.areas);
  const cards = useProjects((s) => s.cards);
  const open = useProjects((s) => s.open);
  const reload = useProjects((s) => s.reload);
  const loadAll = useProjects((s) => s.loadAll);
  const toast = useApp((s) => s.toast);
  const project = editing ? cards.find((c) => c.id === editing) : undefined;

  const [f, setF] = useState<Record<string, unknown>>({});
  const [cols, setCols] = useState<Col[]>([]);
  const [done, setDone] = useState("");
  const [types, setTypes] = useState<TypeDraft[]>([]);
  const [fields, setFields] = useState<FieldDraft[]>([]);
  const [rules, setRules] = useState<ProjectRule[]>([]);
  const [people, setPeople] = useState<ProjectPerson[]>([]);
  const [newCol, setNewCol] = useState("");
  const [kind, setKind] = useState("blanco");
  const [withTasks, setWithTasks] = useState(true);
  const [weeks, setWeeks] = useState(0);
  const pickKind = (id: string) => {
    const [from, to] = [projectKind(kind)!, projectKind(id)!];
    setKind(id);
    setCols(to.columns.map((name) => ({ name, was: null })));
    setDone(to.columns.at(-1)!);
    setWeeks(to.cycleWeeks);
    setF((x) => ({ ...x, kind: to.mode ?? "", icon: !x.icon || x.icon === from.icon ? to.icon : x.icon }));
  };

  useEffect(() => {
    if (editing === null) return;
    const p = project;
    setF({
      name: p?.name ?? "", key: p?.key ?? "", icon: p?.icon ?? "", status: p?.status ?? meta?.statuses[0] ?? "Planeado",
      area: p?.area ?? "", start: p?.start ?? todayIso(), deadline: p?.deadline ?? "",
      colour: p?.colour ?? meta?.palette[cards.length % (meta?.palette.length || 1)] ?? "#2383e2",
      kind: p?.kind ?? "", in_calendar: p?.in_calendar ?? false, description: p?.description ?? "",
    });
    const c = p?.columns ?? meta?.default_columns ?? ["Por hacer", "En curso", "En revisión", "Hecho"];
    setCols(c.map((name) => ({ name, was: p ? name : null, limit: p?.limits[name] })));
    setDone(p?.done_column ?? c[c.length - 1]!);
    setTypes(draftTypes(p?.types ?? []));
    setFields(draftFields(p?.fields ?? []));
    setRules(p?.rules ?? []);
    setPeople([]);
    let gone = false;
    // A card does not have its people. Without them, only the rules that give tasks to someone have nobody to choose.
    if (p) api.projectsGet(p.id).then((d) => { if (!gone) setPeople(d.people); }, () => undefined);
    setKind("blanco");
    setWithTasks(true);
    setWeeks(0);
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  if (editing === null) return null;
  const set = (patch: Record<string, unknown>) => setF((x) => ({ ...x, ...patch }));

  const save = async () => {
    const columns = cols.map((c) => c.name.trim()).filter(Boolean);
    const renames: Record<string, string> = {};
    for (const c of cols) if (c.was && c.was !== c.name.trim() && c.name.trim()) renames[c.was] = c.name.trim();
    const doneName = cols.find((c) => c.was === done || c.name === done)?.name.trim() ?? columns[columns.length - 1];
    const limits = Object.fromEntries(cols.filter((c) => c.limit && c.name.trim()).map((c) => [c.name.trim(), c.limit!]));
    const sent = { ...f, columns, limits, done_column: doneName, renames, deadline: f.deadline || null, start: f.start || null };
    if (!project) delete (sent as Record<string, unknown>).key;
    try {
      if (project) {
        const own = sentTypes(types);
        const named = renameRules(rules, { columns: renames, types: Object.fromEntries(own.filter((t) => t.was).map((t) => [t.was!, t.name.trim()])) });
        await api.projectsUpdate(project.id, { ...sent, types: own, fields: sentFields(fields), rules: named });
        setEditing(null);
        await reload();
        await loadAll();
      } else {
        const p = await api.projectsCreate({ ...sent, template: kind, with_tasks: withTasks, cycle_weeks: weeks });
        setEditing(null);
        await loadAll();
        await open(p.id);
      }
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  return (
    <Modal title={project ? "Editar proyecto" : "Nuevo proyecto"} onClose={() => setEditing(null)} width={600}
      footer={<><span className="flex-1" /><GhostButton onClick={() => setEditing(null)}>Cancelar</GhostButton>
        <PrimaryButton onClick={() => void save()}>{project ? "Guardar" : "Crear proyecto"}</PrimaryButton></>}>
      {!project && (
        <div role="radiogroup" aria-label="Plantilla" className="grid grid-cols-3 gap-2">
          {PROJECT_KINDS.map((k) => (
            <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} onClick={() => pickKind(k.id)}
              className={cn("rounded-lg border px-3 py-2 text-left", kind === k.id ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-line-strong")}>
              <span className="block text-[13px] font-semibold text-text">{k.icon || "📄"} {k.name}</span>
              <span className="mt-0.5 block text-[11.5px] leading-snug text-dim">{k.hint}</span>
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-[70px_1fr_100px] gap-3">
        <Field label="Icono"><input className={input} value={String(f.icon ?? "")} onChange={(e) => set({ icon: e.target.value })} placeholder="🌐" /></Field>
        <Field label="Nombre"><input className={input} autoFocus value={String(f.name ?? "")} onChange={(e) => set({ name: e.target.value })} placeholder="p. ej. Portafolio web" /></Field>
        {project && <Field label="Clave"><input className={input} value={String(f.key ?? "")} onChange={(e) => set({ key: e.target.value.toUpperCase() })} /></Field>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Estado">
          <select className={input} value={String(f.status)} onChange={(e) => set({ status: e.target.value })}>
            {meta?.statuses.map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Área">
          <select className={input} value={String(f.area ?? "")} onChange={(e) => set({ area: e.target.value })}>
            <option value="">Sin área</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.icon} {a.name}</option>)}
          </select>
        </Field>
        {!project && (
          <Field label="Ciclos de trabajo">
            <select className={input} value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
              <option value={0}>Sin ciclos</option>
              <option value={1}>De 1 semana</option>
              <option value={2}>De 2 semanas</option>
              <option value={4}>De 4 semanas</option>
            </select>
          </Field>
        )}
        {!project && projectKind(kind)!.tasks.length > 0 && (
          <label className="flex items-center gap-2 self-end pb-2 text-[12.5px] text-dim">
            <input type="checkbox" className="accent-[var(--nv-accent)]" checked={withTasks} onChange={(e) => setWithTasks(e.target.checked)} />
            Empezar con {projectKind(kind)!.tasks.length} tareas de ejemplo
          </label>
        )}
        <Field label="Inicio"><input type="date" className={input} value={String(f.start ?? "")} onChange={(e) => set({ start: e.target.value })} /></Field>
        <Field label="Entrega"><input type="date" className={input} value={String(f.deadline ?? "")} onChange={(e) => set({ deadline: e.target.value })} /></Field>
      </div>
      <Field label="Color"><ColourRow colours={meta?.palette ?? []} value={String(f.colour ?? "#2383e2")} onChange={(c) => set({ colour: c })} /></Field>
      <label className="flex items-center gap-2 text-[12.5px] text-dim">
        <input type="checkbox" className="accent-[var(--nv-accent)]" checked={Boolean(f.in_calendar)} onChange={(e) => set({ in_calendar: e.target.checked })} />
        Mostrar sus tareas con fecha en el calendario general
      </label>
      <label className="flex items-center gap-2 text-[12.5px] text-dim">
        <input type="checkbox" className="accent-[var(--nv-accent)]" checked={f.kind === SOFTWARE} onChange={(e) => set({ kind: e.target.checked ? SOFTWARE : "" })} />
        Proyecto de software: épicas, historias, puntos y errores con gravedad
      </label>
      <div>
        <Field label="Flujo (columnas del tablero)"><span /></Field>
        <ul className="space-y-1">
          {cols.map((c, i) => (
            <li key={i} className="flex items-center gap-1.5">
              <input className={cn(inputBase, "flex-1")} value={c.name}
                onChange={(e) => setCols(cols.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              {f.kind === SOFTWARE && (
                <input type="number" min={0} max={999} className={cn(inputBase, "w-20")} aria-label={`Máximo de tareas en ${c.name}`} title="Máximo de tareas a la vez. Vacío, sin límite." placeholder="Máx."
                  value={c.limit ?? ""} onChange={(e) => setCols(cols.map((x, j) => (j === i ? { ...x, limit: Math.min(999, Math.max(0, Math.trunc(Number(e.target.value)))) || undefined } : x)))} />
              )}
              <button type="button" title="Columna de «hecho»" onClick={() => setDone(c.was ?? c.name)}
                className={cn("grid h-7 w-7 place-items-center rounded-md", (c.was ?? c.name) === done ? "bg-mint-soft text-mint" : "text-faint hover:bg-hover")}>
                <Check size={14} />
              </button>
              <IconButton title="Subir" disabled={i === 0} onClick={() => { const n = [...cols]; [n[i - 1], n[i]] = [n[i]!, n[i - 1]!]; setCols(n); }}><ArrowUp size={13} /></IconButton>
              <IconButton title="Bajar" disabled={i === cols.length - 1} onClick={() => { const n = [...cols]; [n[i + 1], n[i]] = [n[i]!, n[i + 1]!]; setCols(n); }}><ArrowDown size={13} /></IconButton>
              <IconButton title="Quitar" disabled={cols.length < 2} onClick={() => setCols(cols.filter((_, j) => j !== i))}><X size={13} /></IconButton>
            </li>
          ))}
        </ul>
        <div className="mt-1.5 flex gap-1.5">
          <input className={cn(inputBase, "flex-1")} value={newCol} placeholder="Nueva columna"
            onChange={(e) => setNewCol(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && newCol.trim()) { setCols([...cols, { name: newCol.trim(), was: null }]); setNewCol(""); } }} />
          <GhostButton onClick={() => { if (newCol.trim()) { setCols([...cols, { name: newCol.trim(), was: null }]); setNewCol(""); } }}><Plus size={13} /></GhostButton>
        </div>
        <p className="mt-1 text-[11.5px] text-faint">✓ marca la columna de «hecho». Las tareas de una columna quitada pasan a la primera.{f.kind === SOFTWARE && " Al pasar del máximo, el tablero avisa."}</p>
      </div>
      {project && <OwnSettings types={types} fields={fields} onTypes={setTypes} onFields={setFields} />}
      {project && (
        <RulesSettings rules={rules} onRules={setRules} group={groupWords({ kind: String(f.kind ?? "") }).one} people={people} done={done}
          columns={cols.filter((c) => c.name.trim()).map((c) => ({ value: c.was ?? c.name.trim(), label: c.name.trim() }))}
          types={[...typesOf(meta?.types ?? [], { kind: String(f.kind ?? ""), types: [] }).map((t) => ({ value: t, label: typeName(t, { kind: String(f.kind ?? "") }) })),
            ...sentTypes(types).map((t) => ({ value: t.was || t.name.trim(), label: t.name.trim() }))]} />
      )}
      <Field label="Descripción">
        <textarea rows={3} className={cn(input, "resize-y")} value={String(f.description ?? "")} onChange={(e) => set({ description: e.target.value })} />
      </Field>
    </Modal>
  );
}

const NO_STORY = { who: "", want: "", so: "" };
const NO_BUG = { steps: "", expected: "", actual: "" };

export function CreateIssueDialog() {
  const creating = useProjects((s) => s.creating);
  const setCreating = useProjects((s) => s.setCreating);
  const detail = useProjects((s) => s.detail);
  const meta = useProjects((s) => s.meta);
  const reload = useProjects((s) => s.reload);
  const openIssue = useProjects((s) => s.openIssue);
  const toast = useApp((s) => s.toast);
  const [title, setTitle] = useState("");
  const [type, setType] = useState("Tarea");
  const [status, setStatus] = useState("");
  const [parent, setParent] = useState("");
  const [priority, setPriority] = useState(2);
  const [cycle, setCycle] = useState("");
  const [story, setStory] = useState(NO_STORY);
  const [bug, setBug] = useState(NO_BUG);
  const [severity, setSeverity] = useState("");
  const [points, setPoints] = useState("");
  const [criteria, setCriteria] = useState("");
  const [colour, setColour] = useState("");
  const [version, setVersion] = useState("");

  useEffect(() => {
    if (!creating || !detail) return;
    const par = detail.issues.find((i) => i.id === creating.parent);
    setTitle("");
    setType(creating.type ?? (par && par.type !== "Submeta" ? "Subtarea" : par && isSoftware(detail.project) ? "Historia" : "Tarea"));
    setStatus(creating.status ?? detail.project.columns[0]!);
    setParent(creating.parent ?? "");
    setPriority(2);
    setStory(NO_STORY);
    setBug(NO_BUG);
    setSeverity("");
    setPoints("");
    setCriteria("");
    setVersion("");
    // Each epic starts with a colour of its own.
    const palette = meta?.palette ?? [];
    setColour(palette[detail.issues.filter((i) => i.type === "Submeta").length % (palette.length || 1)] ?? "#a78bfa");
    // From the board, a new task goes where it is being looked at.
    const { tab, cycleView } = useProjects.getState();
    setCycle(creating.cycle ?? (tab === "tablero" ? detail.cycles.find((c) => c.state !== "cerrado" && c.state === cycleView)?.id : undefined) ?? "");
    // Only when it is opened: a reload must not wipe what is being written.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creating]);

  if (!creating || !detail) return null;
  const p = detail.project;
  const software = isSoftware(p);
  const epic = software && type === "Submeta";
  const sized = software && !epic && type !== "Subtarea";
  // A subtask goes in the cycle of its task, and an epic in none.
  const planned = Boolean(p.cycle_weeks) && !epic && (detail.issues.find((i) => i.id === parent)?.type ?? "Submeta") === "Submeta";
  const versions = sized ? detail.versions.filter((v) => !v.released) : [];
  const parents = detail.issues.filter((i) => i.type !== "Subtarea");
  if (software) parents.sort((a, b) => Number(b.type === "Submeta") - Number(a.type === "Submeta"));
  const save = async () => {
    const description = !software ? "" : type === "Historia" ? storyText(story) : type === "Error" ? bugText(bug) : "";
    try {
      const x = await api.issueCreate(p.id, {
        title: title.trim() || "Nueva tarea", type, status, parent, priority, ...(planned && { cycle }), ...(description && { description }), ...(epic && { colour }),
        ...(sized && { points: points ? Number(points) : null, criteria: criteria.split("\n").map((text) => ({ text, done: false })) }),
        ...(sized && type === "Error" && { severity }), ...(sized && version && { version }),
      });
      setCreating(null);
      await reload();
      openIssue(parent ? parent : x.id);
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  return (
    <Modal title={`Crear tarea en ${p.key}`} onClose={() => setCreating(null)}
      footer={<><span className="flex-1" /><GhostButton onClick={() => setCreating(null)}>Cancelar</GhostButton>
        <PrimaryButton onClick={() => void save()}>Crear</PrimaryButton></>}>
      <Field label="Título">
        <input autoFocus className={input} value={title} onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void save()} placeholder="¿Qué hay que hacer?" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tipo">
          <select className={input} value={type} onChange={(e) => setType(e.target.value)}>
            {typesOf(meta?.types ?? [], p, type).map((t) => <option key={t} value={t}>{typeIcon(t, meta, p)} {typeName(t, p)}</option>)}
          </select>
        </Field>
        <Field label="Estado">
          <select className={input} value={status} onChange={(e) => setStatus(e.target.value)}>
            {p.columns.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Prioridad">
          <select className={input} value={priority} onChange={(e) => setPriority(Number(e.target.value))}>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{PRIORITY_NAMES[n]}</option>)}
          </select>
        </Field>
        <Field label="Padre">
          <select className={input} value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">Sin padre</option>
            {parents.map((i) => <option key={i.id} value={i.id}>{i.icon} {i.key} {i.title}</option>)}
          </select>
        </Field>
        {planned && (
          <Field label="Ciclo">
            <select className={input} value={cycle} onChange={(e) => setCycle(e.target.value)}>
              <option value="">Backlog</option>
              {detail.cycles.filter((c) => c.state !== "cerrado").map((c) => <option key={c.id} value={c.id}>Ciclo {c.number} · {c.state}</option>)}
            </select>
          </Field>
        )}
        {sized && (
          <Field label="Puntos">
            <select className={input} value={points} onChange={(e) => setPoints(e.target.value)}>
              <option value="">Sin estimar</option>
              {POINTS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
        )}
        {versions.length > 0 && (
          <Field label="Versión">
            <select className={input} value={version} onChange={(e) => setVersion(e.target.value)}>
              <option value="">Sin versión</option>
              {versions.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </Field>
        )}
        {sized && type === "Error" && (
          <Field label="Gravedad">
            <select className={input} value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="">Sin indicar</option>
              {SEVERITIES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
        )}
      </div>
      {epic && <Field label="Color"><ColourRow colours={meta?.palette ?? []} value={colour} onChange={setColour} /></Field>}
      {software && type === "Historia" && (
        <>
          <Field label="Como"><input className={input} value={story.who} onChange={(e) => setStory({ ...story, who: e.target.value })} placeholder="clienta de la tienda" /></Field>
          <Field label="Quiero"><input className={input} value={story.want} onChange={(e) => setStory({ ...story, want: e.target.value })} placeholder="pagar con tarjeta" /></Field>
          <Field label="Para"><input className={input} value={story.so} onChange={(e) => setStory({ ...story, so: e.target.value })} placeholder="no tener que salir a pagar" /></Field>
        </>
      )}
      {software && type === "Error" && (
        <>
          <Field label="Pasos para repetirlo (uno por línea)"><textarea rows={3} className={cn(input, "resize-y")} value={bug.steps} onChange={(e) => setBug({ ...bug, steps: e.target.value })} /></Field>
          <Field label="Qué se esperaba"><textarea rows={2} className={cn(input, "resize-y")} value={bug.expected} onChange={(e) => setBug({ ...bug, expected: e.target.value })} /></Field>
          <Field label="Qué pasó"><textarea rows={2} className={cn(input, "resize-y")} value={bug.actual} onChange={(e) => setBug({ ...bug, actual: e.target.value })} /></Field>
        </>
      )}
      {sized && (
        <Field label="Criterios de aceptación (uno por línea)">
          <textarea rows={3} className={cn(input, "resize-y")} value={criteria} onChange={(e) => setCriteria(e.target.value)} placeholder="Qué tiene que cumplirse para darla por hecha" />
        </Field>
      )}
    </Modal>
  );
}

export function parentOptions(d: NonNullable<ReturnType<typeof useProjects.getState>["detail"]>, id: string) {
  const banned = descendants(d, id);
  banned.add(id);
  return d.issues.filter((i) => !banned.has(i.id) && i.type !== "Subtarea")
    .sort((a, b) => (isSoftware(d.project) ? Number(b.type === "Submeta") - Number(a.type === "Submeta") : 0) || a.number - b.number);
}
