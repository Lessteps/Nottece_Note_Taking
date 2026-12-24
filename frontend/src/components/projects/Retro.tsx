// What was learnt in a cycle that is over.

import { useState } from "react";
import { api } from "../../lib/bridge";
import type { CycleRetro, ProjectCycle } from "../../lib/types";
import { Field, GhostButton, input, Modal, PrimaryButton } from "../common/forms";
import { cn } from "../ui";
import { useRun } from "./useRun";

const PARTS: Array<[keyof CycleRetro, string]> = [["well", "Qué salió bien"], ["wrong", "Qué salió mal"], ["change", "Qué cambiar en el próximo"]];

export const hasRetro = (c: ProjectCycle): boolean => PARTS.some(([k]) => c.retro[k]);

export function RetroNotes({ cycle }: { cycle: ProjectCycle }) {
  if (!hasRetro(cycle)) return null;
  return (
    <dl className="grid w-full grid-cols-3 gap-3 pb-1 text-[12px]">
      {PARTS.filter(([k]) => cycle.retro[k]).map(([k, label]) => (
        <div key={k}>
          <dt className="text-faint">{label}</dt>
          <dd className="whitespace-pre-line text-dim">{cycle.retro[k]}</dd>
        </div>
      ))}
    </dl>
  );
}

export function RetroDialog({ pid, cycle, onClose }: { pid: string; cycle: ProjectCycle; onClose: () => void }) {
  const run = useRun();
  const [retro, setRetro] = useState(cycle.retro);
  const save = async () => {
    if (await run(() => api.cycleUpdate(pid, cycle.id, { retro }))) onClose();
  };
  return (
    <Modal title={`Retrospectiva del ciclo ${cycle.number}`} onClose={onClose}
      footer={<><span className="flex-1" /><GhostButton onClick={onClose}>Cancelar</GhostButton><PrimaryButton onClick={() => void save()}>Guardar</PrimaryButton></>}>
      <p className="text-[12.5px] text-dim">Se terminaron {cycle.finished} de {cycle.total} tareas. Lo que quieras cambiar se verá en el ciclo siguiente.</p>
      {PARTS.map(([k, label]) => (
        <Field key={k} label={label}>
          <textarea rows={3} className={cn(input, "resize-y")} value={retro[k]} onChange={(e) => setRetro({ ...retro, [k]: e.target.value })} />
        </Field>
      ))}
    </Modal>
  );
}
