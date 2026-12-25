// The automatic rules of a project, in its settings: when something happens, what is done.

import { Plus, X } from "lucide-react";
import { RAISE } from "../../lib/projectRules";
import { PRIORITY_NAMES } from "../../lib/priority";
import type { ProjectPerson, ProjectRule } from "../../lib/types";
import { GhostButton, inputBase } from "../common/forms";
import { cn, IconButton } from "../ui";

/** While they are edited, a column or a type is named by `value`, which stays when its name is being changed. */
export interface Named { value: string; label: string }

const small = cn(inputBase, "py-1 text-[12.5px]");

export function RulesSettings({ rules, group, columns, done, types, people, onRules }: {
  rules: ProjectRule[]; group: string; columns: Named[]; done: string; types: Named[]; people: ProjectPerson[]; onRules: (r: ProjectRule[]) => void;
}) {
  const put = (at: number, patch: Partial<ProjectRule>) => onRules(rules.map((r, i) => (i === at ? { ...r, ...patch } : r)));
  const add = (r: Omit<ProjectRule, "id">) => onRules([...rules, { id: "", ...r }]);
  const has = (r: Omit<ProjectRule, "id">) => rules.some((x) => x.when === r.when && x.then === r.then && x.to === r.to);
  const first = (then: ProjectRule["then"]): string => (then === "status" ? done : then === "priority" ? RAISE : then === "assignee" ? people[0]?.id ?? "" : "");
  const examples: Array<[string, Omit<ProjectRule, "id">]> = [
    [`Al terminar todo lo de una ${group}, cerrarla`, { when: "group", of: "", then: "status", to: done }],
    ["Si una tarea vence, subir su prioridad", { when: "overdue", of: "", then: "priority", to: RAISE }],
  ];
  const left = examples.filter(([, r]) => !has(r));
  const options = (list: Named[], value: string) => (
    <>
      {!list.some((x) => x.value === value) && <option value={value}>Elegir…</option>}
      {list.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
    </>
  );
  return (
    <details className="rounded-lg border border-line px-3 py-2">
      <summary className="cursor-pointer text-[12.5px] text-dim">Reglas automáticas{rules.length > 0 && ` (${rules.length})`}</summary>
      <div className="mt-2 space-y-2">
        <p className="text-[11.5px] text-faint">Lo que la app hace por ti cuando algo pasa. Cada cambio queda en el historial de la tarea.</p>
        {rules.map((r, i) => {
          const name = (what: string) => `${what} de la regla ${i + 1}`;
          return (
            <div key={r.id || `new${i}`} role="group" aria-label={`Regla ${i + 1}`} className="flex flex-wrap items-center gap-1.5 rounded-md bg-surface px-2 py-1.5">
              <span className="text-[12px] text-dim">Cuando</span>
              <select aria-label={name("Motivo")} className={small} value={r.when} onChange={(e) => {
                const when = e.target.value as ProjectRule["when"];
                put(i, { when, of: when === "enters" ? columns[0]?.value ?? "" : "" });
              }}>
                <option value="group">se termina todo lo de una {group}</option>
                <option value="subtasks">se terminan las subtareas de una tarea</option>
                <option value="unblocked">una tarea deja de estar bloqueada</option>
                <option value="overdue">una tarea vence</option>
                <option value="enters">una tarea entra en</option>
                <option value="created">se crea</option>
              </select>
              {r.when === "enters" && <select aria-label={name("Columna")} className={small} value={r.of} onChange={(e) => put(i, { of: e.target.value })}>{options(columns, r.of)}</select>}
              {r.when === "created" && <select aria-label={name("Tipo")} className={small} value={r.of} onChange={(e) => put(i, { of: e.target.value })}>{options([{ value: "", label: "cualquier tarea" }, ...types], r.of)}</select>}
              <span className="text-[12px] text-dim">→</span>
              <select aria-label={name("Acción")} className={small} value={r.then} onChange={(e) => put(i, { then: e.target.value as ProjectRule["then"], to: first(e.target.value as ProjectRule["then"]) })}>
                <option value="status">pasarla a</option>
                <option value="priority">su prioridad:</option>
                {(people.length > 0 || r.then === "assignee") && <option value="assignee">asignarla a</option>}
                <option value="label">ponerle la etiqueta</option>
              </select>
              {r.then === "label" ? <input aria-label={name("Etiqueta")} className={cn(small, "w-32")} value={r.to} onChange={(e) => put(i, { to: e.target.value })} />
                : (
                  <select aria-label={name("Valor")} className={small} value={r.to} onChange={(e) => put(i, { to: e.target.value })}>
                    {options(r.then === "status" ? columns : r.then === "assignee" ? people.map((p) => ({ value: p.id, label: p.name }))
                      : [{ value: RAISE, label: "subirla un nivel" }, ...[4, 3, 2, 1].map((n) => ({ value: String(n), label: PRIORITY_NAMES[n]! }))], r.to)}
                  </select>
                )}
              <IconButton title={`Quitar la regla ${i + 1}`} className="ml-auto" onClick={() => onRules(rules.filter((_, j) => j !== i))}><X size={13} /></IconButton>
            </div>
          );
        })}
        {rules.some((r) => r.when === "overdue") && <p className="text-[11.5px] text-faint">Se aplica una vez por vencimiento, también a las que ya están vencidas.</p>}
        <div className="flex flex-wrap gap-1.5">
          <GhostButton onClick={() => add({ when: "enters", of: columns[0]?.value ?? "", then: "label", to: "" })}><Plus size={13} /> Regla</GhostButton>
          {left.map(([text, r]) => <GhostButton key={text} className="text-[12px]" onClick={() => add(r)}><Plus size={12} /> {text}</GhostButton>)}
        </div>
      </div>
    </details>
  );
}
