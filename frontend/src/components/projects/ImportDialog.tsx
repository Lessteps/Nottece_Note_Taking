// A new project with the tasks of Jira, or of any app that exports a CSV.

import { FileUp } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import { guessColumns, headersOf, IMPORT_COLUMNS, planImport, type ImportColumns, type ImportPlan } from "../../lib/projectImport";
import { typeName } from "../../lib/projectSoftware";
import { useApp } from "../../store/app";
import { useProjects } from "../../store/projects";
import { Field, GhostButton, input, inputBase, Modal, PrimaryButton } from "../common/forms";
import { cn } from "../ui";

/** Excel does not always save in UTF-8. */
async function textOf(file: File): Promise<string> {
  const text = await file.text();
  return text.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(await file.arrayBuffer()) : text;
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function Summary({ plan }: { plan: ImportPlan }) {
  const types = [...new Set(plan.tasks.map((t) => t.type))].map((t) => `${typeName(t, { kind: plan.software ? "software" : "" })} (${plan.tasks.filter((x) => x.type === t).length})`);
  const rows: Array<[string, string]> = [
    ["Tareas", `${plan.tasks.length}, ${count(plan.tasks.filter((t) => t.status === plan.done).length, "terminada", "terminadas")}`],
    ["Tipos", types.join(" · ")],
    ["Tablero", `${plan.columns.join(" → ")}${plan.merged.length ? `. Las de ${plan.merged.join(", ")} pasan a ${plan.done}.` : ""}`],
    ["Personas", plan.people.join(", ")],
    ["Versiones", plan.software ? plan.versions.join(", ") : ""],
    ["Claves", plan.key ? `Se conservan, como ${plan.key}-${plan.tasks[0]!.number}` : plan.projects > 1 ? `Hay tareas de ${plan.projects} proyectos: reciben claves nuevas y la de origen queda en su descripción.` : "Reciben claves nuevas"],
    ["Sin título", plan.skipped ? `${count(plan.skipped, "fila que no se importa", "filas que no se importan")}` : ""],
  ];
  return (
    <dl aria-label="Lo que se va a crear" className="grid grid-cols-[90px_1fr] gap-x-3 gap-y-1.5 rounded-lg border border-line bg-surface px-3 py-2.5 text-[12.5px]">
      {rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-faint">{k}</dt><dd className="max-h-24 overflow-y-auto break-words text-text">{v}</dd></div>)}
    </dl>
  );
}

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const loadAll = useProjects((s) => s.loadAll);
  const open = useProjects((s) => s.open);
  const toast = useApp((s) => s.toast);
  const [text, setText] = useState("");
  const [columns, setColumns] = useState<ImportColumns | null>(null);
  const [name, setName] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const headers = useMemo(() => headersOf(text), [text]);
  const [plan, problem] = useMemo((): [ImportPlan | null, string] => {
    if (!columns) return [null, ""];
    try {
      return [planImport(text, columns), ""];
    } catch (e) {
      return [null, (e as Error).message];
    }
  }, [text, columns]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const read = await textOf(file);
    const guessed = guessColumns(headersOf(read));
    setText(read);
    setFileName(file.name);
    setColumns(guessed);
    const base = file.name.replace(/\.[^.]+$/, "");
    try {
      setName(planImport(read, guessed).name || base);
    } catch {
      setName(base);
    }
  };
  const create = async () => {
    setBusy(true);
    try {
      const p = await api.projectsImport({ text, columns: columns!, name });
      await loadAll();
      await open(p.id);
      onClose();
      toast("info", `${count(plan!.tasks.length, "tarea importada", "tareas importadas")}.`);
    } catch (e) {
      toast("error", (e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Importar proyecto" onClose={onClose} width={620}
      footer={<><span className="flex-1" /><GhostButton onClick={onClose}>Cancelar</GhostButton>
        <PrimaryButton disabled={!plan || busy} onClick={() => void create()}>{busy ? "Importando…" : "Crear proyecto"}</PrimaryButton></>}>
      <p className="text-[12.5px] leading-relaxed text-dim">
        En Jira, busca las actividades de tu proyecto y usa <strong className="text-text">Exportar → CSV (todos los campos)</strong>. También sirve el CSV de otra app o de una hoja de cálculo, con una tarea por fila.
      </p>
      <div className="flex items-center gap-3">
        <GhostButton onClick={() => picker.current?.click()}><FileUp size={14} /> {columns ? "Elegir otro archivo…" : "Elegir archivo…"}</GhostButton>
        <span className="min-w-0 truncate text-[12.5px] text-dim">{fileName}</span>
        <input ref={picker} type="file" hidden accept=".csv,text/csv" aria-label="Archivo CSV" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {columns && (
        <>
          <Field label="Nombre del proyecto"><input className={input} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          {problem && <p role="alert" className="text-[12.5px] text-rose">{problem}</p>}
          {plan && <Summary plan={plan} />}
          <details open={Boolean(problem)} className="rounded-lg border border-line px-3 py-2">
            <summary className="cursor-pointer text-[12.5px] text-dim">De qué columna sale cada cosa</summary>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
              {IMPORT_COLUMNS.map(([id, label]) => (
                <label key={id} className="flex items-center gap-2 text-[12px] text-dim">
                  <span className="w-28 flex-none">{label}</span>
                  <select className={cn(inputBase, "min-w-0 flex-1 py-1 text-[12px]")} value={columns[id][0] ?? ""} onChange={(e) => setColumns({ ...columns, [id]: e.target.value ? [e.target.value] : [] })}>
                    <option value="">No está</option>
                    {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </details>
          <p className="text-[11.5px] text-faint">No se importan los sprints, los comentarios ni los adjuntos. El archivo se lee en tu equipo: no se envía a ningún sitio.</p>
        </>
      )}
    </Modal>
  );
}
