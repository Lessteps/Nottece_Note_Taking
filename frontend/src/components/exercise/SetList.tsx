// The sets of one exercise on one day, one line each: kind, kg, reps, log and remove.
// Presentational: the row owns the values and the saving; this only draws them and reports edits.

import { Check, Plus, X } from "lucide-react";
import { SET_KIND_LABELS, SET_KINDS, type ExerciseSet, type SetKind } from "../../lib/exerciseSets";
import { inputBase } from "../common/forms";
import { cn } from "../ui";

/** One set as typed: strings, so a half-written number is never coerced while typing. */
export interface SetDraft {
  weight: string;
  reps: string;
  kind: SetKind;
}

const KIND_SHORT: Record<SetKind, string> = { warmup: "C", normal: "", failure: "F", drop: "D" };

export function SetList({
  name,
  drafts,
  previous,
  disabled,
  onEdit,
  onCommit,
  onLog,
  onAdd,
  onRemove,
}: {
  name: string;
  drafts: SetDraft[];
  /** What was done in the same set last session, shown as the placeholder. */
  previous: ExerciseSet[];
  disabled: boolean;
  onEdit: (index: number, patch: Partial<SetDraft>) => void;
  /** A field lost focus or the kind changed: time to save. */
  onCommit: () => void;
  onLog: (index: number) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
}) {
  const small = cn(inputBase, "w-16 py-1 text-right text-[12px]");
  let working = 0;
  return (
    <div data-set-list className="pl-7">
      <div className="grid grid-cols-[2.5rem_5.5rem_4.5rem_4.5rem_1.75rem_1.75rem] items-center gap-x-2 gap-y-1 text-[11px] text-faint">
        <span>Serie</span>
        <span>Anterior</span>
        <span className="text-right">kg</span>
        <span className="text-right">reps</span>
        <span />
        <span />
        {drafts.map((d, i) => {
          const prev = previous[i];
          const logged = d.weight.trim() !== "" || d.reps.trim() !== "";
          const label = d.kind === "warmup" ? "C" : String(++working);
          return (
            <div key={i} className="contents" data-set-row={i}>
              <select
                aria-label={`Tipo de serie ${i + 1}: ${name}`}
                title={SET_KIND_LABELS[d.kind]}
                value={d.kind}
                disabled={disabled}
                onChange={(e) => {
                  onEdit(i, { kind: e.target.value as SetKind });
                  onCommit();
                }}
                className={cn(
                  "w-10 rounded-md border border-line bg-card py-0.5 text-center font-mono text-[11.5px]",
                  d.kind === "warmup" ? "text-amber-400" : d.kind === "failure" ? "text-danger" : d.kind === "drop" ? "text-accent-text" : "text-text",
                )}
              >
                {SET_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k === "normal" ? label : KIND_SHORT[k]} · {SET_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
              <span className="truncate font-mono text-faint" data-set-previous>
                {prev ? `${prev.weight > 0 ? `${prev.weight}kg` : "—"} × ${prev.reps}` : "—"}
              </span>
              <input
                className={small}
                placeholder={prev && prev.weight > 0 ? String(prev.weight) : "kg"}
                aria-label={`Peso serie ${i + 1}: ${name}`}
                value={d.weight}
                disabled={disabled}
                onChange={(e) => onEdit(i, { weight: e.target.value })}
                onBlur={onCommit}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
              <input
                className={small}
                placeholder={prev && prev.reps > 0 ? String(prev.reps) : "reps"}
                aria-label={`Reps serie ${i + 1}: ${name}`}
                value={d.reps}
                disabled={disabled}
                onChange={(e) => onEdit(i, { reps: e.target.value })}
                onBlur={onCommit}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
              <button
                type="button"
                data-set-log={i}
                aria-label={`Registrar serie ${i + 1}: ${name}`}
                title={logged ? "Serie registrada" : "Registrar la serie (copia la anterior si está vacía) y empezar el descanso"}
                disabled={disabled}
                onClick={() => onLog(i)}
                className={cn(
                  "grid h-6 w-6 place-items-center rounded-md border transition-colors",
                  logged ? "border-mint/40 bg-mint/15 text-mint" : "border-line text-faint hover:bg-hover hover:text-text",
                )}
              >
                <Check size={12} />
              </button>
              <button
                type="button"
                data-set-remove={i}
                aria-label={`Quitar serie ${i + 1}: ${name}`}
                disabled={disabled}
                onClick={() => onRemove(i)}
                className="grid h-6 w-6 place-items-center rounded-md text-faint hover:bg-hover hover:text-danger"
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        data-set-add
        disabled={disabled}
        onClick={onAdd}
        className="mt-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] text-dim hover:bg-hover hover:text-text"
      >
        <Plus size={12} /> Serie
      </button>
    </div>
  );
}
