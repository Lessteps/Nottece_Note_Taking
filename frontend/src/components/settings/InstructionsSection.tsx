// The instructions the AI follows when it creates study material: they are read, changed by hand or by asking for it, taken back
// to an earlier version, and extended with the person's own. Only «Guardar» writes: everything else leaves a draft.
import { ClipboardCopy, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import { joinOwnInstructions, OWN_INSTRUCTION_LIMIT, OWN_INSTRUCTIONS_LIMIT } from "../../lib/instructionLimits";
import type { OwnInstruction, SkillInfo } from "../../lib/types";
import { useApp } from "../../store/app";
import { type OwnDraft, useInstructionDrafts } from "../../store/instructionDrafts";
import { GhostButton, input, inputBase, PrimaryButton } from "../common/forms";
import { cn, confirmAction } from "../ui";
import { Group, Row } from "./parts";

type Kind = SkillInfo["kind"];
const KINDS: Record<Kind, { label: string; hint: string }> = {
  theory: { label: "Notas", hint: "Cómo se escribe la nota de teoría de cada tema. No cambies los nombres de sus títulos: el mapa del tema se arma leyéndolos." },
  canvas: { label: "Mapas", hint: "Cómo se relacionan los temas de un área y cómo son los mapas que pides en el chat. El mapa de cada tema sale de su nota." },
  practica: { label: "Práctica", hint: "Qué competencias se entrenan en cada tema y cuántos ejercicios lleva cada una." },
  ejercicios: { label: "Ejercicios", hint: "Cómo se redacta cada ejercicio. Es opcional: si está vacío, se usan las reglas de la app." },
  temario: { label: "Temario", hint: "Cómo se eligen las áreas y los temas de una materia nueva." },
  subtemas: { label: "Subtemas", hint: "Cómo se agrega un tema dentro de un área que ya existe." },
};
const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const count = (n: number) => `${n.toLocaleString("es")} ${n === 1 ? "palabra" : "palabras"}`;
/** `20261029-100000_deadbeef` is a UTC moment. */
function when(id: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})?/.exec(id);
  if (!m) return id;
  return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +(m[6] ?? 0))).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" });
}

export function InstructionsSection() {
  const vault = useApp((s) => s.info?.vault_path ?? "");
  const [subjects, setSubjects] = useState<Array<{ subject: string; skills: SkillInfo[] }> | null>(null);
  const [asked, setAsked] = useState("");
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try {
      setSubjects((await api.skillsList()).subjects ?? []);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void reload(); }, [reload, vault]);

  if (error) return <Notice alert>{error}</Notice>;
  if (!subjects) return <Notice>Cargando…</Notice>;
  const current = subjects.find((s) => s.subject === asked) ?? subjects[0];
  if (!current) return <Notice>Todavía no hay ninguna materia con instrucciones. Aparecen aquí al crear un espacio de estudio en Notas.</Notice>;
  return (
    <>
      {subjects.length > 1 && (
        <label className="flex items-center gap-3 px-1 text-[13px] font-medium text-text">
          Materia
          <select className={inputBase} value={current.subject} onChange={(e) => setAsked(e.target.value)}>
            {subjects.map((s) => <option key={s.subject}>{s.subject}</option>)}
          </select>
        </label>
      )}
      <Own key={`${vault}|${current.subject}`} subject={current.subject} vault={vault} />
      <Texts subject={current.subject} skills={current.skills} vault={vault} reload={reload} />
    </>
  );
}

function Notice({ children, alert }: { children: string; alert?: boolean }) {
  return <p role={alert ? "alert" : "status"} className={cn("rounded-xl border border-dashed border-line p-4 text-[13px]", alert ? "text-warn" : "text-dim")}>{children}</p>;
}

function Texts({ subject, skills, vault, reload }: { subject: string; skills: SkillInfo[]; vault: string; reload: () => Promise<void> }) {
  const [kind, setKind] = useState<Kind>("theory");
  const [saved, setSaved] = useState<{ key: string; text: string } | null>(null);
  const [status, setStatus] = useState({ key: "", text: "" });
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState("");
  const { texts, setText } = useInstructionDrafts();
  const keyOf = (k: Kind) => `${vault}|${subject}/${k}`;
  const key = keyOf(kind);
  const info = skills.find((s) => s.kind === kind);
  // Until its own text arrives there is nothing to edit: never the text of the one before.
  const ready = saved?.key === key;
  const text = texts[key] ?? (ready ? saved.text : "");
  const dirty = ready && key in texts;
  const say = (message: string) => setStatus({ key, text: message });

  useEffect(() => {
    let alive = true;
    const failed = (e: unknown) => { if (alive) setStatus({ key, text: `⚠ ${(e as Error).message}` }); };
    api.skillsGet({ subject, kind }).then((r) => { if (alive) setSaved({ key, text: r.text ?? "" }); }, failed);
    return () => { alive = false; };
  }, [subject, kind, key]);

  /** A draft that says the same as the saved text is not a draft. */
  const write = (next: string) => setText(key, next === saved?.text ? null : next);
  /** One thing at a time; what it answers belongs to the text it was asked for, wherever the person is by then. */
  const run = async (what: string, job: () => Promise<string>) => {
    setBusy(what);
    try { say(await job()); } catch (e) { say(`⚠ ${(e as Error).message}`); } finally { setBusy(""); }
  };
  /** The draft as it is by now, not as it was when this was drawn. */
  const draftNow = () => useInstructionDrafts.getState().texts[key];
  const save = () => run("save", async () => {
    await api.skillsSave({ subject, kind, text });
    setSaved((now) => (now?.key === key ? { key, text } : now));
    // What was typed while it was being saved is still a draft.
    if (useInstructionDrafts.getState().texts[key] === text) setText(key, null);
    await reload();
    return "Guardado. Se usa desde la próxima vez que la IA cree algo.";
  });
  const recover = (versionId: string | null) => run("version", async () => {
    const r = versionId ? await api.skillsGet({ subject, kind, versionId }) : await api.skillsDefault({ subject, kind });
    if (!r.text) return "La app no trae un texto original para esta instrucción.";
    if (draftNow() !== undefined && !(await confirmAction("¿Reemplazar lo que escribiste?", "Tienes cambios sin guardar en esta instrucción.", "Reemplazar"))) return "";
    write(r.text);
    return "Está en el editor. Pulsa «Guardar» para usarla.";
  });
  const ask = (mode: "app" | "prompt") => run(mode, async () => {
    const r = await api.skillsAiEdit({ subject, kind, instruction: request, mode, text });
    if (mode === "prompt") {
      if (!(await copyText(r.prompt))) throw new Error("No se pudo copiar.");
      return "Prompt copiado. Pégalo en tu IA y trae aquí su respuesta.";
    }
    if (!r.proposal) return "La IA no propuso ningún cambio.";
    if (draftNow() !== texts[key] && !(await confirmAction("¿Usar la propuesta de la IA?", `Llegó la de «${KINDS[kind].label}» de ${subject}, pero el texto cambió mientras la escribía. Si la usas, reemplaza lo que hay en el editor.`, "Usar la propuesta"))) return "";
    write(r.proposal);
    setRequest("");
    return `Propuesta de la IA en el editor: ${count(words(r.proposal))} (antes ${count(words(text))}). Revísala antes de guardar.`;
  });

  return (
    <>
      <Group title="Textos de la materia">
        <div className="space-y-3 p-4">
          <div role="tablist" aria-label="Qué instrucción" className="flex flex-wrap gap-1">
            {skills.map((s) => (
              <button key={s.kind} type="button" role="tab" aria-selected={s.kind === kind} data-testid={`instruction-${s.kind}`} onClick={() => setKind(s.kind)}
                className={cn("h-8 rounded-lg px-3 text-[12.5px] font-medium transition-colors", s.kind === kind ? "bg-accent-soft text-accent-text" : "text-dim hover:bg-hover hover:text-text")}>
                {KINDS[s.kind].label}{keyOf(s.kind) in texts && <span title="Sin guardar" aria-label="sin guardar"> •</span>}
              </button>
            ))}
          </div>
          <p className="text-[12px] leading-relaxed text-dim">{KINDS[kind].hint}</p>
          <textarea aria-label="Texto de la instrucción" data-testid="instruction-text" value={text} disabled={!ready || busy === "app"} spellCheck={false}
            placeholder={ready ? "Todavía está vacía." : "Cargando…"} onChange={(e) => write(e.target.value)}
            className={`${input} h-72 resize-y font-mono text-[12px] leading-relaxed`} />
          {info && text.length > info.reads && (
            <p className="text-[12px] text-warn">La IA lee los primeros {info.reads.toLocaleString("es")} caracteres y este texto tiene {text.length.toLocaleString("es")}: lo del final no se tiene en cuenta.</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <span role="status" data-testid="instruction-status" className="min-w-0 flex-1 basis-40 break-words text-[12px] text-dim">
            {(status.key === key && status.text) || (dirty ? "Sin guardar" : count(words(text)))}
          </span>
          <GhostButton onClick={() => { setText(key, null); say(""); }} disabled={!dirty || busy !== ""}>Descartar</GhostButton>
          <PrimaryButton onClick={() => void save()} disabled={!dirty || !text.trim() || busy !== ""}>Guardar</PrimaryButton>
        </div>
      </Group>

      <Group title="Pedir un cambio">
        <div className="space-y-3 p-4">
          <textarea aria-label="Qué quieres cambiar" value={request} onChange={(e) => setRequest(e.target.value)} rows={2} className={`${input} resize-y`}
            placeholder={`Qué cambiar en «${KINDS[kind].label}». Por ejemplo: explicaciones más cortas, con un ejemplo cotidiano`} />
          <div className="flex flex-wrap gap-2">
            <GhostButton onClick={() => void ask("app")} disabled={!ready || busy !== "" || request.trim().length < 5}><Sparkles size={14} aria-hidden /> {busy === "app" ? "Escribiendo…" : "Proponer con la IA"}</GhostButton>
            <GhostButton onClick={() => void ask("prompt")} disabled={!ready || busy !== "" || request.trim().length < 5} title="Para pegarlo en otra IA"><ClipboardCopy size={14} aria-hidden /> Copiar prompt</GhostButton>
          </div>
        </div>
      </Group>

      <Group title="Versiones anteriores">
        {info?.past.map((p) => (
          <Row key={p.id} testId="instruction-past" label={when(p.id)} hint={count(p.words)}>
            <GhostButton onClick={() => void recover(p.id)} disabled={!ready || busy !== ""}>Recuperar</GhostButton>
          </Row>
        ))}
        <Row label="Texto original" hint={info?.past.length ? "El que trae la app para esta materia." : "El que trae la app para esta materia. Al guardar un cambio, aquí también quedan las tres últimas versiones."}>
          <GhostButton onClick={() => void recover(null)} disabled={!ready || busy !== ""}>Recuperar</GhostButton>
        </Row>
      </Group>
    </>
  );
}

function Own({ subject, vault }: { subject: string; vault: string }) {
  const [items, setItems] = useState<OwnInstruction[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const key = `${vault}|${subject}`;
  const draft = useInstructionDrafts((s) => s.own[key]);
  const setOwn = useInstructionDrafts((s) => s.setOwn);
  const setDraft = (d: OwnDraft | null) => setOwn(key, d);
  const apply = async (job: Promise<OwnInstruction[]>, done?: () => void) => {
    setBusy(true);
    try { setItems(await job); setError(""); done?.(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => {
    let alive = true;
    api.skillsCustomList(subject).then((list) => { if (alive) setItems(Array.isArray(list) ? list : []); }, (e: Error) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [subject]);

  const save = (sent: OwnDraft) => apply(api.skillsCustomSave({ subject, ...sent }), () => {
    // What was typed while it was being saved is still a draft, of something that exists by now.
    const now = useInstructionDrafts.getState().own[key];
    if (now === sent) setOwn(key, null);
    else if (now?.name.trim() === sent.name.trim()) setOwn(key, { ...now, isNew: false });
  });

  return (
    <Group title="Tus instrucciones">
      {items.map((s) => (
        <Row key={s.name} testId="own-instruction" label={s.name} hint={<span className="line-clamp-2">{s.text}</span>}>
          <GhostButton onClick={() => setDraft({ ...s, isNew: false })} disabled={busy || !!draft} aria-label={`Editar ${s.name}`}>Editar</GhostButton>
          <GhostButton danger disabled={busy || !!draft} aria-label={`Eliminar ${s.name}`} onClick={async () => {
            if (await confirmAction(`¿Eliminar «${s.name}»?`, "La IA dejará de seguirla. El archivo va a la papelera.", "Eliminar", true)) await apply(api.skillsCustomDelete({ subject, name: s.name }));
          }}>Eliminar</GhostButton>
        </Row>
      ))}
      {joinOwnInstructions(items).length > OWN_INSTRUCTIONS_LIMIT && (
        <p className="px-4 py-3 text-[12px] text-warn">La IA lee los primeros {OWN_INSTRUCTIONS_LIMIT.toLocaleString("es")} caracteres de tus instrucciones, por orden de nombre, y entre todas suman más: las últimas no se tienen en cuenta.</p>
      )}
      {draft ? (
        <div className="space-y-3 p-4">
          <input aria-label="Nombre de la instrucción" className={input} value={draft.name} disabled={!draft.isNew} maxLength={60} placeholder="Nombre" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <textarea aria-label="Tu instrucción" className={`${input} resize-y`} rows={4} maxLength={OWN_INSTRUCTION_LIMIT} value={draft.text}
            placeholder="Por ejemplo: usa ejemplos de fútbol y evita las palabras técnicas" onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
          <div className="flex flex-wrap justify-end gap-2">
            <GhostButton onClick={() => { setDraft(null); setError(""); }} disabled={busy}>Cancelar</GhostButton>
            <PrimaryButton disabled={busy || !draft.name.trim() || !draft.text.trim()} onClick={() => void save(draft)}>Guardar instrucción</PrimaryButton>
          </div>
        </div>
      ) : (
        <Row label="Agregar una instrucción" hint={`Con tus palabras. La IA la sigue, además de los textos de abajo, al armar el temario y escribir notas, práctica y ejercicios de ${subject}.`}>
          <GhostButton onClick={() => setDraft({ name: "", text: "", isNew: true })} disabled={busy}>Agregar</GhostButton>
        </Row>
      )}
      {error && <p role="alert" className="px-4 py-3 text-[12.5px] text-warn">{error}</p>}
    </Group>
  );
}
