// The people of a project: who they are and who is who uses this vault.

import { Trash2, Users } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/bridge";
import type { ProjectPerson } from "../../lib/types";
import { useProjects } from "../../store/projects";
import { GhostButton, input, Modal, PrimaryButton } from "../common/forms";
import { cn, confirmAction, IconButton } from "../ui";
import { useRun } from "./useRun";

export function Avatar({ person, size = 20 }: { person: ProjectPerson; size?: number }) {
  const initials = person.name.split(/\s+/).slice(0, 2).map((w) => [...w][0]?.toUpperCase() ?? "").join("");
  return (
    <span title={person.name} role="img" aria-label={person.name} className="grid flex-none place-items-center rounded-full font-semibold text-black/80"
      style={{ width: size, height: size, fontSize: size * 0.42, background: person.colour }}>{initials}</span>
  );
}

/** Who does a task of the open project; nothing when nobody does. */
export function PersonMark({ id }: { id: string }) {
  const person = useProjects((s) => s.detail?.people.find((p) => p.id === id));
  return person ? <Avatar person={person} /> : null;
}

export function PeopleButton() {
  const people = useProjects((s) => s.detail?.people) ?? [];
  const [open, setOpen] = useState(false);
  return (
    <>
      <GhostButton onClick={() => setOpen(true)} title="Personas del proyecto">
        {people.length ? <span className="flex -space-x-1.5">{people.slice(0, 4).map((p) => <Avatar key={p.id} person={p} size={18} />)}</span> : <Users size={13} />}
        {people.length > 4 ? `+${people.length - 4}` : "Personas"}
      </GhostButton>
      {open && <PeopleDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function PersonRow({ pid, person, isMe }: { pid: string; person: ProjectPerson; isMe: boolean }) {
  const run = useRun();
  const issues = useProjects((s) => s.detail?.issues) ?? [];
  const [name, setName] = useState(person.name);
  const tasks = issues.filter((i) => i.assignee === person.id && !i.done).length;
  const rename = async () => {
    const next = name.trim();
    if (next === person.name) return;
    const saved = Boolean(next) && await run(async () => {
      await api.personSave(pid, { id: person.id, name: next });
      if (isMe) await api.personMe(next);
    });
    if (!saved) setName(person.name);
  };
  const remove = async () => {
    if (!tasks || await confirmAction("Quitar del proyecto", `${person.name} tiene ${tasks} ${tasks === 1 ? "tarea" : "tareas"} sin terminar: se quedan sin responsable.`, "Quitar", true)) await run(() => api.personRemove(pid, person.id));
  };
  return (
    <li className="flex items-center gap-2.5">
      <Avatar person={person} size={26} />
      <input aria-label={`Nombre de ${person.name}`} className={cn(input, "min-w-0 flex-1")} value={name} onChange={(e) => setName(e.target.value)}
        onBlur={() => void rename()} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      <span className="w-20 flex-none text-[12px] text-dim">{isMe ? "Tú" : ""}{isMe && tasks ? " · " : ""}{tasks ? `${tasks} ${tasks === 1 ? "tarea" : "tareas"}` : ""}</span>
      <IconButton title={`Quitar a ${person.name}`} className="hover:text-danger" onClick={() => void remove()}><Trash2 size={13} /></IconButton>
    </li>
  );
}

function PeopleDialog({ onClose }: { onClose: () => void }) {
  const { project, people, me } = useProjects((s) => s.detail)!;
  const run = useRun();
  const [mine, setMine] = useState("");
  const [other, setOther] = useState("");
  const joined = Boolean(me && people.some((p) => p.id === me.id));

  const join = () => run(async () => {
    const who = me ?? await api.personMe(mine);
    await api.personSave(project.id, who);
  });
  const add = async () => {
    if (other.trim() && await run(() => api.personSave(project.id, { name: other }))) setOther("");
  };

  return (
    <Modal title={`Personas de ${project.name}`} onClose={onClose} footer={<PrimaryButton onClick={onClose}>Listo</PrimaryButton>}>
      <p className="text-[12.5px] leading-relaxed text-dim">
        Ponle un responsable a cada tarea para saber quién hace qué. De momento solo se ven en tu bóveda: nadie recibe avisos ni necesita una cuenta.
      </p>
      {!joined && (
        <div className="flex items-center gap-2">
          {me ? <span className="flex-1 text-[13px] text-text">Aún no estás en este proyecto.</span>
            : <input autoFocus aria-label="Tu nombre" placeholder="Tu nombre" className={cn(input, "flex-1")} value={mine} onChange={(e) => setMine(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && mine.trim()) void join(); }} />}
          <GhostButton onClick={() => void join()} disabled={!me && !mine.trim()}>Añadirme</GhostButton>
        </div>
      )}
      {people.length > 0 && <ul className="space-y-2" aria-label="Personas">{people.map((p) => <PersonRow key={p.id} pid={project.id} person={p} isMe={p.id === me?.id} />)}</ul>}
      <div className="flex items-center gap-2">
        <input aria-label="Nombre de otra persona" placeholder="Añadir a otra persona" className={cn(input, "flex-1")} value={other} onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void add(); }} />
        <GhostButton onClick={() => void add()} disabled={!other.trim()}>Añadir</GhostButton>
      </div>
    </Modal>
  );
}
