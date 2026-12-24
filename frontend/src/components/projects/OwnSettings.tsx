// The types and fields a project adds to the ones every project has, in its settings.

import { ArrowUp, Plus, X } from "lucide-react";
import { FIELD_KINDS, NO_COLOUR, NO_ICON } from "../../lib/projectOwn";
import type { OwnField, OwnType } from "../../lib/types";
import { GhostButton, inputBase } from "../common/forms";
import { cn, IconButton } from "../ui";

/** `was`: the name a type had when the window was opened. */
export type TypeDraft = OwnType & { was?: string };
/** `text`: the options as they are being written, separated by commas. */
export type FieldDraft = Omit<OwnField, "options"> & { text: string };

export const draftTypes = (types: OwnType[]): TypeDraft[] => types.map((t) => ({ ...t, was: t.name }));
export const draftFields = (fields: OwnField[]): FieldDraft[] => fields.map(({ options, ...f }) => ({ ...f, text: options.join(", ") }));
/** The rows left without a name are not sent. */
export const sentTypes = (types: TypeDraft[]): TypeDraft[] => types.filter((t) => t.name.trim());
export const sentFields = (fields: FieldDraft[]) => fields.filter((f) => f.name.trim()).map(({ text, ...f }) => ({ ...f, options: text.split(",").map((o) => o.trim()).filter(Boolean) }));

const replace = <T,>(list: T[], at: number, patch: Partial<T>): T[] => list.map((x, i) => (i === at ? { ...x, ...patch } : x));

export function OwnSettings({ types, fields, onTypes, onFields }: {
  types: TypeDraft[]; fields: FieldDraft[]; onTypes: (t: TypeDraft[]) => void; onFields: (f: FieldDraft[]) => void;
}) {
  const up = (at: number) => { const n = [...fields]; [n[at - 1], n[at]] = [n[at]!, n[at - 1]!]; onFields(n); };
  return (
    <details className="rounded-lg border border-line px-3 py-2">
      <summary className="cursor-pointer text-[12.5px] text-dim">Tipos y campos propios{types.length + fields.length > 0 && ` (${types.length + fields.length})`}</summary>
      <div className="mt-2 space-y-4">
        <section aria-label="Tipos propios" className="space-y-1">
          <p className="text-[11.5px] text-faint">Además de Tarea, Error o Mejora. Por ejemplo: Diseño, Trámite.</p>
          {types.map((t, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <input aria-label={`Icono del tipo ${i + 1}`} className={cn(inputBase, "w-12 text-center")} value={t.icon} onChange={(e) => onTypes(replace(types, i, { icon: e.target.value }))} />
              <input aria-label={`Nombre del tipo ${i + 1}`} autoFocus={!t.name} className={cn(inputBase, "min-w-0 flex-1")} value={t.name} onChange={(e) => onTypes(replace(types, i, { name: e.target.value }))} />
              <input type="color" aria-label={`Color del tipo ${i + 1}`} className="h-7 w-8 flex-none rounded border border-line bg-transparent" value={t.colour} onChange={(e) => onTypes(replace(types, i, { colour: e.target.value }))} />
              <IconButton title="Quitar tipo" onClick={() => onTypes(types.filter((_, j) => j !== i))}><X size={13} /></IconButton>
            </div>
          ))}
          {types.some((t) => t.was) && <p className="text-[11.5px] text-faint">Las tareas de un tipo quitado pasan a ser de tipo Tarea.</p>}
          <GhostButton onClick={() => onTypes([...types, { name: "", icon: NO_ICON, colour: NO_COLOUR }])}><Plus size={13} /> Tipo</GhostButton>
        </section>
        <section aria-label="Campos propios" className="space-y-1">
          <p className="text-[11.5px] text-faint">Lo que quieras anotar en cada tarea. Por ejemplo: Cliente, Canal, Presupuesto.</p>
          {fields.map((x, i) => (
            <div key={x.id || i} className="flex flex-wrap items-center gap-1.5">
              <input aria-label={`Nombre del campo ${i + 1}`} autoFocus={!x.name} className={cn(inputBase, "min-w-0 flex-1")} value={x.name} onChange={(e) => onFields(replace(fields, i, { name: e.target.value }))} />
              {/* Once it has values, another kind would not know how to read them. */}
              <select aria-label={`Clase del campo ${i + 1}`} className={cn(inputBase, "w-28")} value={x.kind} disabled={Boolean(x.id)} onChange={(e) => onFields(replace(fields, i, { kind: e.target.value as OwnField["kind"] }))}>
                {FIELD_KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
              <label className="flex items-center gap-1 text-[11.5px] text-dim"><input type="checkbox" checked={x.card} onChange={(e) => onFields(replace(fields, i, { card: e.target.checked }))} /> En el tablero</label>
              <IconButton title="Subir campo" disabled={i === 0} onClick={() => up(i)}><ArrowUp size={13} /></IconButton>
              <IconButton title="Quitar campo" onClick={() => onFields(fields.filter((_, j) => j !== i))}><X size={13} /></IconButton>
              {x.kind === "list" && <input aria-label={`Opciones del campo ${i + 1}`} className={cn(inputBase, "w-full")} placeholder="Opciones, separadas por comas" value={x.text} onChange={(e) => onFields(replace(fields, i, { text: e.target.value }))} />}
            </div>
          ))}
          <GhostButton onClick={() => onFields([...fields, { id: "", name: "", kind: "text", card: false, text: "" }])}><Plus size={13} /> Campo</GhostButton>
        </section>
      </div>
    </details>
  );
}
