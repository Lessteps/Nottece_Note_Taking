// An idea turned into an epic with its stories, by the AI of the app or by any other. Nothing is created until it is accepted.

import { ArrowUp, Copy, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import { epicPrompt, readEpic, type EpicIdea, type StoryIdea } from "../../lib/epicIdea";
import { POINTS, pointsText, storyText } from "../../lib/projectSoftware";
import { useApp } from "../../store/app";
import { useProjects } from "../../store/projects";
import { Field, GhostButton, input, inputBase, Modal, PrimaryButton } from "../common/forms";
import { cn, confirmAction, IconButton } from "../ui";
import { useRun } from "./useRun";

function Story({ story, n, onChange, onUp, onRemove }: { story: StoryIdea; n: number; onChange: (s: StoryIdea) => void; onUp?: () => void; onRemove: () => void }) {
  return (
    <li aria-label={`Historia ${n}`} className="space-y-1.5 rounded-lg border border-line bg-surface p-2.5">
      <div className="flex items-center gap-1.5">
        <input aria-label={`Título de la historia ${n}`} className={cn(inputBase, "min-w-0 flex-1 font-semibold")} value={story.title} onChange={(e) => onChange({ ...story, title: e.target.value })} />
        <select aria-label={`Puntos de la historia ${n}`} className={cn(inputBase, "w-28")} value={story.points ?? ""} onChange={(e) => onChange({ ...story, points: Number(e.target.value) || null })}>
          <option value="">Sin estimar</option>
          {[...new Set([...POINTS, ...(story.points ? [story.points] : [])])].sort((a, b) => a - b).map((x) => <option key={x} value={x}>{pointsText(x)}</option>)}
        </select>
        <IconButton title="Subir historia" disabled={!onUp} onClick={() => onUp?.()}><ArrowUp size={13} /></IconButton>
        <IconButton title="Quitar historia" onClick={onRemove}><X size={13} /></IconButton>
      </div>
      <p className="text-[12.5px] text-dim">{storyText(story).replace(/\*\*/g, "").replace(/\n/g, " ")}</p>
      <textarea aria-label={`Criterios de la historia ${n}`} rows={Math.max(2, story.criteria.length)} className={cn(inputBase, "w-full resize-y text-[12.5px]")} placeholder="Criterios de aceptación, uno por línea"
        value={story.criteria.join("\n")} onChange={(e) => onChange({ ...story, criteria: e.target.value.split("\n") })} />
    </li>
  );
}

export function EpicIdeaDialog({ onClose }: { onClose: () => void }) {
  const { project: p, issues } = useProjects((s) => s.detail)!;
  const toast = useApp((s) => s.toast);
  const run = useRun();
  const [idea, setIdea] = useState("");
  const [answer, setAnswer] = useState("");
  const [epic, setEpic] = useState<EpicIdea | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const read = async (from: () => EpicIdea | Promise<EpicIdea>) => {
    setBusy(true);
    setProblem("");
    try {
      setEpic(await from());
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  };
  const copy = async () => {
    const epics = issues.filter((i) => i.type === "Submeta").map((i) => i.title);
    const copied = await copyText(epicPrompt(idea, p, epics));
    toast(copied ? "info" : "error", copied ? "Petición copiada: pégala en tu IA." : "No se pudo copiar.");
  };
  const create = async () => {
    setBusy(true);
    if (await run(() => api.projectsEpicCreate(p.id, epic!))) onClose();
    setBusy(false);
  };
  const close = async () => {
    if (!epic || await confirmAction("Descartar la propuesta", "La épica y sus historias todavía no se han creado.", "Descartar", true)) onClose();
  };
  const change = (at: number, story: StoryIdea) => setEpic({ ...epic!, stories: epic!.stories.map((s, i) => (i === at ? story : s)) });
  const up = (at: number) => { const n = [...epic!.stories]; [n[at - 1], n[at]] = [n[at]!, n[at - 1]!]; setEpic({ ...epic!, stories: n }); };

  return (
    <Modal title="Convertir una idea en épica" onClose={() => void close()} width={680}
      footer={epic
        ? <><GhostButton onClick={() => setEpic(null)}>Volver a la idea</GhostButton><span className="flex-1" /><PrimaryButton disabled={busy || !epic.title.trim() || !epic.stories.length} onClick={() => void create()}>Crear épica con {epic.stories.length} {epic.stories.length === 1 ? "historia" : "historias"}</PrimaryButton></>
        : <><GhostButton disabled={!idea.trim()} onClick={() => void copy()}><Copy size={13} /> Copiar petición</GhostButton><span className="flex-1" /><PrimaryButton disabled={busy || !idea.trim()} onClick={() => void read(() => api.projectsEpicPropose(p.id, idea))}><Sparkles size={14} /> {busy ? "Pensando…" : "Proponer con mi IA"}</PrimaryButton></>}>
      {problem && <p role="alert" className="text-[12.5px] text-rose">{problem}</p>}
      {epic ? (
        <>
          <Field label="Épica"><input className={input} value={epic.title} onChange={(e) => setEpic({ ...epic, title: e.target.value })} /></Field>
          <Field label="Objetivo"><textarea rows={2} className={cn(input, "resize-y")} value={epic.goal} onChange={(e) => setEpic({ ...epic, goal: e.target.value })} /></Field>
          <ul className="space-y-2">
            {epic.stories.map((s, i) => <Story key={i} n={i + 1} story={s} onChange={(x) => change(i, x)} onUp={i ? () => up(i) : undefined} onRemove={() => setEpic({ ...epic, stories: epic.stories.filter((_, j) => j !== i) })} />)}
          </ul>
        </>
      ) : (
        <>
          <Field label="La idea"><textarea autoFocus rows={5} className={cn(input, "resize-y")} value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="p. ej. Que los clientes puedan pagar en la web con tarjeta, sin crear una cuenta" /></Field>
          <p className="text-[11.5px] text-faint">Tu IA recibe la idea, el nombre y la descripción del proyecto, y los títulos de sus épicas. Podrás corregir la propuesta antes de crear nada.</p>
          <details className="rounded-lg border border-line px-3 py-2">
            <summary className="cursor-pointer text-[12.5px] text-dim">Hacerlo con otra IA, copiando y pegando</summary>
            <div className="mt-2 space-y-2">
              <p className="text-[12px] text-dim">Escribe la idea, pulsa «Copiar petición», pégala en ChatGPT, Claude u otra, y pega aquí lo que responda.</p>
              <textarea aria-label="Respuesta de la otra IA" rows={4} className={cn(input, "resize-y font-mono text-[12px]")} value={answer} onChange={(e) => setAnswer(e.target.value)} />
              <GhostButton disabled={!answer.trim()} onClick={() => void read(() => readEpic(answer))}>Leer respuesta</GhostButton>
            </div>
          </details>
        </>
      )}
    </Modal>
  );
}
