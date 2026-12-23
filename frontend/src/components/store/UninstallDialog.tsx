import { useEffect, useRef, useState } from "react";
import type { ModuleDataSummary } from "../../lib/moduleCatalog";
import { GhostButton, Modal, PrimaryButton } from "../common/forms";
import { formatSize } from "./formatSize";

const CHOICES = [
  { remove: false, label: "Conservar mis datos", hint: "Se quedan en la bóveda y vuelven a aparecer si lo instalas otra vez." },
  { remove: true, label: "Eliminar también mis datos", hint: "Se mueven a la papelera de la bóveda. Antes verás qué se mueve." },
];

/** Asks what to do with the data of a module. Removing it takes a second step that shows what goes. */
export function UninstallDialog({ name, data, onClose, onUninstall }: {
  name: string; data: ModuleDataSummary; onClose: () => void; onUninstall: (remove: boolean) => void;
}) {
  const [remove, setRemove] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const step = useRef<HTMLDivElement>(null);
  const shown = useRef(confirming);
  // Changing step removes the button that had the focus: it goes to the new content, so the keyboard stays in the dialog.
  useEffect(() => {
    if (shown.current !== confirming) step.current?.focus();
    shown.current = confirming;
  }, [confirming]);
  const footer = confirming ? <>
    <GhostButton className="ml-auto" onClick={() => setConfirming(false)}>Atrás</GhostButton>
    <PrimaryButton key="confirm" className="bg-[var(--nv-danger-btn,#b8353a)] hover:bg-[var(--nv-danger-btn,#b8353a)] hover:opacity-90" onClick={() => onUninstall(true)}>
      Desinstalar y mover los datos
    </PrimaryButton>
  </> : <>
    <GhostButton className="ml-auto" onClick={onClose}>Cancelar</GhostButton>
    <PrimaryButton key="next" onClick={() => (remove ? setConfirming(true) : onUninstall(false))}>{remove ? "Continuar" : "Desinstalar"}</PrimaryButton>
  </>;
  return (
    <Modal title={`Desinstalar ${name}`} onClose={onClose} footer={footer}>
      <div ref={step} tabIndex={-1} className="outline-none">{confirming ? (
        <div className="space-y-3 text-[13px] leading-relaxed text-dim">
          <p>Esto se moverá a la papelera de la bóveda abierta, <span className="break-all text-text">{data.vault}</span>:</p>
          <ul className="space-y-2">
            {data.items.map(({ path, files, bytes }) => (
              <li key={path} className="rounded-lg border border-line px-3 py-2">
                <span className="font-mono text-xs break-all text-text">{path}</span>
                <span className="block text-xs">{`${files} ${files === 1 ? "archivo" : "archivos"} · ${formatSize(bytes)}`}</span>
              </li>
            ))}
          </ul>
          <p>Se mueve todo lo que hay en esas carpetas, también lo que hayas añadido tú. Las demás bóvedas no cambian.</p>
          <p>Nada se borra de forma definitiva: para recuperarlo, devuelve las carpetas a su lugar desde <span className="font-mono text-xs break-all">.notevault/.papelera/modulos</span>.</p>
        </div>
      ) : (
        <fieldset className="space-y-2">
          <legend className="mb-2 text-[13px] text-dim">¿Qué hacemos con los datos que guardaste en este módulo?</legend>
          {CHOICES.map((choice) => (
            <label key={choice.label} className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line px-3 py-2.5 hover:bg-hover">
              <input type="radio" name="module-data" className="mt-1 accent-[var(--nv-accent)]" checked={remove === choice.remove} onChange={() => setRemove(choice.remove)} />
              <span>
                <span className="block text-[14px] text-text">{choice.label}</span>
                <span className="block text-[13px] text-dim">{choice.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}</div>
    </Modal>
  );
}
