// Named routines (Push, Pull, Legs…) that are not tied to a weekday: pick one when starting a
// workout and its exercises lead the day. Created and edited here.

import { useEffect, useState } from "react";
import { ListChecks, Trash2 } from "lucide-react";
import { api } from "../../lib/bridge";
import type { Routine } from "../../lib/exerciseTypes";
import { useApp } from "../../store/app";
import { useExercise } from "../../store/exercise";
import { GhostButton, Modal, PrimaryButton, input } from "../common/forms";
import { cn } from "../ui";

export function useRoutines(): [Routine[], () => void] {
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    api.exRoutines().then((r) => alive && setRoutines(Array.isArray(r) ? r : [])).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [version]);
  return [routines, () => setVersion((v) => v + 1)];
}

export function RoutineManager({ onClose }: { onClose: () => void }) {
  const toast = useApp((s) => s.toast);
  const list = useExercise((s) => s.list);
  const days = useExercise((s) => s.days);
  const [routines, reload] = useRoutines();
  const [editing, setEditing] = useState<{ id?: string; name: string; exercise_ids: string[] } | null>(null);

  const save = async () => {
    if (!editing) return;
    try {
      await api.exRoutineSave(editing);
      toast("info", `Rutina «${editing.name.trim()}» guardada`);
      setEditing(null);
      reload();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };
  const remove = async (r: Routine) => {
    if (!window.confirm(`¿Eliminar la rutina «${r.name}»? Los ejercicios y sus registros se quedan.`)) return;
    await api.exRoutineRemove(r.id).catch((e) => toast("error", (e as Error).message));
    reload();
  };
  const toggle = (id: string) =>
    setEditing((e) =>
      e && { ...e, exercise_ids: e.exercise_ids.includes(id) ? e.exercise_ids.filter((x) => x !== id) : [...e.exercise_ids, id] },
    );
  const nameOf = (id: string) => list.find((e) => e.id === id)?.name ?? id;

  return (
    <Modal title="Rutinas" width={640} onClose={onClose}>
      {!editing ? (
        <>
          <p className="text-[12.5px] text-dim">
            Una rutina (Push, Pull, Piernas…) no depende del día de la semana: la eliges al empezar el entrenamiento y sus
            ejercicios encabezan el día.
          </p>
          {routines.length === 0 && <p className="text-[12.5px] text-faint">Aún no tienes rutinas.</p>}
          {routines.map((r) => (
            <div key={r.id} data-routine={r.id} className="flex items-start gap-2 rounded-xl border border-line px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-text">{r.name}</div>
                <div className="text-[11.5px] text-faint">{r.exercise_ids.map(nameOf).join(" · ")}</div>
              </div>
              <GhostButton onClick={() => setEditing({ ...r })}>Editar</GhostButton>
              <button type="button" title="Eliminar rutina" onClick={() => void remove(r)} className="rounded p-1.5 text-faint hover:text-danger">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          <PrimaryButton data-routine-new onClick={() => setEditing({ name: "", exercise_ids: [] })}>Nueva rutina</PrimaryButton>
        </>
      ) : (
        <>
          <input
            aria-label="Nombre de la rutina"
            className={input}
            placeholder="Push, Pull, Piernas…"
            value={editing.name}
            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
          />
          <p className="text-[11.5px] text-faint">Marca los ejercicios en el orden en que los haces.</p>
          {days.map((d) => {
            const ofDay = list.filter((e) => e.day === d.key);
            if (!ofDay.length) return null;
            return (
              <div key={d.key}>
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{d.name}</div>
                <div className="flex flex-wrap gap-1.5">
                  {ofDay.map((e) => {
                    const pos = editing.exercise_ids.indexOf(e.id);
                    return (
                      <button
                        key={e.id}
                        type="button"
                        data-routine-pick={e.id}
                        onClick={() => toggle(e.id)}
                        className={cn(
                          "rounded-lg border px-2 py-1 text-[12px]",
                          pos >= 0 ? "border-accent bg-accent-soft text-text" : "border-line text-dim hover:bg-hover",
                        )}
                      >
                        {pos >= 0 && <b className="mr-1 font-mono">{pos + 1}.</b>}
                        {e.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <div className="flex gap-2">
            <PrimaryButton data-routine-save onClick={() => void save()} disabled={!editing.name.trim() || editing.exercise_ids.length === 0}>
              Guardar rutina
            </PrimaryButton>
            <GhostButton onClick={() => setEditing(null)}>Cancelar</GhostButton>
          </div>
        </>
      )}
    </Modal>
  );
}

/** The routine picker and its manager, next to "Empezar entrenamiento". */
export function RoutinePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [routines, reload] = useRoutines();
  const [managing, setManaging] = useState(false);
  return (
    <>
      {routines.length > 0 && (
        <select
          aria-label="Rutina"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="rounded-lg border border-line bg-card px-2 py-1.5 text-[12.5px] text-text"
        >
          <option value="">La del día</option>
          {routines.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </select>
      )}
      <GhostButton data-routines-open onClick={() => setManaging(true)}>
        <ListChecks size={13} /> Rutinas
      </GhostButton>
      {managing && (
        <RoutineManager
          onClose={() => {
            setManaging(false);
            reload();
          }}
        />
      )}
    </>
  );
}
