// The columns of a project, to put them in order, name them and tell which one is done. Shared by the new project and the one being changed.

import { ArrowDown, ArrowUp, Check, Plus, X } from "lucide-react";
import { useState } from "react";
import { Field, GhostButton, inputBase } from "../common/forms";
import { cn, IconButton } from "../ui";

export interface Col { name: string; was: string | null; limit?: number }

/** What is sent of the columns being changed. */
export function flowOf(cols: Col[], done: string): { columns: string[]; done_column: string; limits: Record<string, number>; renames: Record<string, string> } {
  const named = cols.map((c) => ({ ...c, name: c.name.trim() })).filter((c) => c.name);
  return {
    columns: named.map((c) => c.name),
    done_column: (named.find((c) => c.was === done || c.name === done) ?? named.at(-1))?.name ?? "",
    limits: Object.fromEntries(named.filter((c) => c.limit).map((c) => [c.name, c.limit!])),
    renames: Object.fromEntries(named.filter((c) => c.was && c.was !== c.name).map((c) => [c.was!, c.name])),
  };
}

export function FlowSettings({ cols, done, software, onCols, onDone }: {
  cols: Col[]; done: string; software: boolean; onCols: (c: Col[]) => void; onDone: (name: string) => void;
}) {
  const [added, setAdded] = useState("");
  const put = (at: number, patch: Partial<Col>) => onCols(cols.map((c, i) => (i === at ? { ...c, ...patch } : c)));
  const swap = (a: number, b: number) => { const n = [...cols]; [n[a], n[b]] = [n[b]!, n[a]!]; onCols(n); };
  const add = () => { if (added.trim()) { onCols([...cols, { name: added.trim(), was: null }]); setAdded(""); } };
  return (
    <div>
      <Field label="Flujo (columnas del tablero)"><span /></Field>
      <ul className="space-y-1">
        {cols.map((c, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <input className={cn(inputBase, "min-w-0 flex-1")} aria-label={`Columna ${i + 1}`} value={c.name} onChange={(e) => put(i, { name: e.target.value })} />
            {software && (
              <input type="number" min={0} max={999} className={cn(inputBase, "w-20")} aria-label={`Máximo de tareas en ${c.name}`} title="Máximo de tareas a la vez. Vacío, sin límite." placeholder="Máx."
                value={c.limit ?? ""} onChange={(e) => put(i, { limit: Math.min(999, Math.max(0, Math.trunc(Number(e.target.value)))) || undefined })} />
            )}
            <button type="button" title="Columna de «hecho»" aria-pressed={(c.was ?? c.name) === done} onClick={() => onDone(c.was ?? c.name)}
              className={cn("grid h-7 w-7 flex-none place-items-center rounded-md", (c.was ?? c.name) === done ? "bg-mint-soft text-mint" : "text-faint hover:bg-hover")}>
              <Check size={14} />
            </button>
            <IconButton title="Subir" disabled={i === 0} onClick={() => swap(i, i - 1)}><ArrowUp size={13} /></IconButton>
            <IconButton title="Bajar" disabled={i === cols.length - 1} onClick={() => swap(i, i + 1)}><ArrowDown size={13} /></IconButton>
            <IconButton title="Quitar" disabled={cols.length < 2} onClick={() => onCols(cols.filter((_, j) => j !== i))}><X size={13} /></IconButton>
          </li>
        ))}
      </ul>
      <div className="mt-1.5 flex gap-1.5">
        <input className={cn(inputBase, "min-w-0 flex-1")} value={added} placeholder="Nueva columna" onChange={(e) => setAdded(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
        <GhostButton aria-label="Añadir columna" onClick={add}><Plus size={13} /></GhostButton>
      </div>
      <p className="mt-1 text-[11.5px] text-faint">✓ marca la columna de «hecho». Las tareas de una columna quitada pasan a la primera.{software && " Al pasar del máximo, el tablero avisa."}</p>
    </div>
  );
}
