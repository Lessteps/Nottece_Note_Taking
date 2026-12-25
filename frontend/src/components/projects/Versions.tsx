// Versiones: what goes out together in a software project, what is left of it and its notes.

import { Copy, Pencil, Plus, Rocket, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import { versionNotes, versionProgress } from "../../lib/projectMeasure";
import { pointsText } from "../../lib/projectSoftware";
import { shortDate, todayIso } from "../../lib/tasks";
import type { ProjectVersion } from "../../lib/types";
import { useApp } from "../../store/app";
import { useProjects } from "../../store/projects";
import { BlockProgress } from "../common/charts";
import { Chip, Field, GhostButton, input, inputBase, Modal, PrimaryButton } from "../common/forms";
import { ink } from "../../lib/ink";
import { cn, confirmAction, IconButton } from "../ui";
import { useRun } from "./useRun";

type Doing = { what: "edit" | "release" | "notes"; version: ProjectVersion | null };

function EditDialog({ pid, version, onClose }: { pid: string; version: ProjectVersion | null; onClose: () => void }) {
  const run = useRun();
  const [name, setName] = useState(version?.name ?? "");
  const [date, setDate] = useState(version?.date ?? "");
  const [description, setDescription] = useState(version?.description ?? "");
  const save = async () => {
    if (await run(() => api.versionSave(pid, version?.id ?? "", { name, date: date || null, description }))) onClose();
  };
  return (
    <Modal title={version ? `Editar ${version.name}` : "Nueva versión"} onClose={onClose}
      footer={<><span className="flex-1" /><GhostButton onClick={onClose}>Cancelar</GhostButton><PrimaryButton onClick={() => void save()}>{version ? "Guardar" : "Crear versión"}</PrimaryButton></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nombre"><input autoFocus className={input} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} placeholder="1.2" /></Field>
        <Field label="Fecha prevista"><input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <Field label="De qué trata"><textarea rows={3} className={cn(input, "resize-y")} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Encabeza las notas de la versión" /></Field>
    </Modal>
  );
}

function ReleaseDialog({ pid, version, left, others, onClose }: { pid: string; version: ProjectVersion; left: number; others: ProjectVersion[]; onClose: () => void }) {
  const run = useRun();
  const [to, setTo] = useState(others[0]?.id ?? "");
  const release = async () => {
    if (await run(() => api.versionRelease(pid, version.id, to))) onClose();
  };
  return (
    <Modal title={`Publicar ${version.name}`} onClose={onClose} width={440}
      footer={<><span className="flex-1" /><GhostButton onClick={onClose}>Cancelar</GhostButton><PrimaryButton onClick={() => void release()}>Publicar</PrimaryButton></>}>
      <p className="text-[13px] text-dim">Queda publicada con la fecha de hoy y ya no se le pueden añadir tareas. Aquí solo se anota: no sube nada a ningún sitio.</p>
      {left > 0 && (
        <Field label={left === 1 ? "Queda 1 tarea sin terminar. ¿A dónde pasa?" : `Quedan ${left} tareas sin terminar. ¿A dónde pasan?`}>
          <select className={input} value={to} onChange={(e) => setTo(e.target.value)}>
            {others.map((v) => <option key={v.id} value={v.id}>A la {v.name}</option>)}
            <option value="">Sin versión</option>
          </select>
        </Field>
      )}
    </Modal>
  );
}

function NotesDialog({ version, onClose }: { version: ProjectVersion; onClose: () => void }) {
  const issues = useProjects((s) => s.detail!.issues);
  const toast = useApp((s) => s.toast);
  const text = versionNotes(version, issues);
  const copy = async () => {
    if (await copyText(text)) toast("info", "Notas copiadas.");
    else toast("error", "No se pudieron copiar. Selecciona el texto y cópialo.");
  };
  return (
    <Modal title={`Notas de la ${version.name}`} onClose={onClose} width={600}
      footer={<><span className="flex-1 text-[12px] text-faint">Solo entra lo que está terminado.</span><GhostButton onClick={onClose}>Cerrar</GhostButton><PrimaryButton onClick={() => void copy()}><Copy size={13} /> Copiar</PrimaryButton></>}>
      <textarea readOnly aria-label="Notas de la versión" rows={14} className={cn(input, "resize-y font-mono text-[12.5px]")} value={text} />
    </Modal>
  );
}

function VersionCard({ version, act }: { version: ProjectVersion; act: (what: Doing["what"]) => void }) {
  const detail = useProjects((s) => s.detail)!;
  const openIssue = useProjects((s) => s.openIssue);
  const updateIssue = useProjects((s) => s.updateIssue);
  const run = useRun();
  const { project: p, issues } = detail;
  const { tasks, total, done, points, pointsDone, progress } = versionProgress(issues, version.id);
  const late = !version.released && version.date !== null && version.date < todayIso();
  // An epic is not given to a version, and a subtask goes with its task.
  const free = version.released ? [] : issues.filter((i) => !i.version && !i.done && i.type !== "Submeta" && i.type !== "Subtarea");
  const remove = async () => {
    if (await confirmAction("Eliminar versión", `¿Eliminar la ${version.name}? Sus tareas se conservan, sin versión.`, "Eliminar", true)) await run(() => api.versionRemove(p.id, version.id));
  };
  return (
    <section aria-label={`Versión ${version.name}`} className="rounded-xl border border-line bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h2 className="text-[15px] font-semibold text-text">{version.name}</h2>
        {version.released ? <Chip colour="var(--nv-mint)">Publicada el {shortDate(version.released)}</Chip>
          : version.date && <Chip colour={late ? "var(--nv-danger)" : undefined}>{late ? "Debía salir el" : "Sale el"} {shortDate(version.date)}</Chip>}
        <span className="flex-1" />
        {points > 0 && <span className="text-[12px] text-dim">{pointsDone}/{pointsText(points)}</span>}
        <span className="text-[12px] text-dim">{done}/{total} terminadas</span>
        <BlockProgress value={progress} colour={p.colour} />
        <GhostButton onClick={() => act("notes")}>Notas</GhostButton>
        {version.released ? <GhostButton onClick={() => void run(() => api.versionSave(p.id, version.id, { released: null }))}>Volver a abrir</GhostButton>
          : <PrimaryButton onClick={() => act("release")}><Rocket size={13} /> Publicar</PrimaryButton>}
        <IconButton title={`Editar ${version.name}`} onClick={() => act("edit")}><Pencil size={13} /></IconButton>
        <IconButton title={`Eliminar ${version.name}`} onClick={() => void remove()}><Trash2 size={13} /></IconButton>
      </div>
      {version.description && <p className="mt-1 whitespace-pre-line text-[12.5px] text-dim">{version.description}</p>}
      <details className="mt-2" open={!version.released}>
        <summary className="cursor-pointer text-[12px] text-faint">Tareas ({total})</summary>
        <ul className="mt-1">
          {tasks.map((i) => (
            <li key={i.id} className="group flex items-center gap-2.5 rounded-md px-1 py-1 hover:bg-hover">
              <span className="text-[12px]" style={{ color: ink(i.type_colour) }} title={i.type}>{i.icon}</span>
              <span className="w-14 flex-none truncate font-mono text-[11px] text-faint">{i.key}</span>
              <button type="button" onClick={() => openIssue(i.id)} className={cn("min-w-0 flex-1 truncate text-left text-[13px]", i.done ? "text-faint line-through" : "text-text")}>{i.title}</button>
              <span className="text-[11.5px] text-dim">{i.status}</span>
              {!version.released && <GhostButton aria-label={`Quitar ${i.key} de la ${version.name}`} className="border-transparent px-1.5 py-0.5 text-[11.5px]" onClick={() => void updateIssue(i.id, { version: "" })}>Quitar</GhostButton>}
            </li>
          ))}
        </ul>
        {free.length > 0 && (
          <select aria-label={`Añadir tarea a la ${version.name}`} className={cn(inputBase, "mt-1 max-w-full py-1 text-[12px]")} value="" onChange={(e) => void updateIssue(e.target.value, { version: version.id })}>
            <option value="">+ Añadir una tarea…</option>
            {free.map((i) => <option key={i.id} value={i.id}>{i.key} {i.title}</option>)}
          </select>
        )}
      </details>
    </section>
  );
}

export function Versions() {
  const detail = useProjects((s) => s.detail)!;
  const [doing, setDoing] = useState<Doing | null>(null);
  const { project: p, versions } = detail;
  const open = versions.filter((v) => !v.released);
  const out = versions.filter((v) => v.released).reverse();
  const close = () => setDoing(null);
  const card = (v: ProjectVersion) => <VersionCard key={v.id} version={v} act={(what) => setDoing({ what, version: v })} />;
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-6 pt-3">
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-[12.5px] text-dim">Una versión reúne lo que sale junto. Al publicarla, sus notas se arman con lo que se terminó.</p>
        <PrimaryButton onClick={() => setDoing({ what: "edit", version: null })}><Plus size={14} /> Nueva versión</PrimaryButton>
      </div>
      {!versions.length && <p className="rounded-xl border border-dashed border-line py-8 text-center text-[12.5px] text-faint">Sin versiones todavía. Crea la primera y añádele tareas.</p>}
      {open.map(card)}
      {out.length > 0 && <h2 className="pt-1 text-[12px] font-semibold text-dim">Publicadas</h2>}
      {out.map(card)}
      {doing?.what === "edit" && <EditDialog pid={p.id} version={doing.version} onClose={close} />}
      {doing?.what === "release" && <ReleaseDialog pid={p.id} version={doing.version!} left={versionProgress(detail.issues, doing.version!.id).tasks.filter((i) => !i.done).length}
        others={open.filter((v) => v.id !== doing.version!.id)} onClose={close} />}
      {doing?.what === "notes" && <NotesDialog version={doing.version!} onClose={close} />}
    </div>
  );
}
