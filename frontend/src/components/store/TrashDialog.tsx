import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import { isOfficialModuleId, officialModuleName, type VaultTrash } from "../../lib/moduleCatalog";
import { moduleMessage } from "../../lib/moduleMessage";
import { useApp } from "../../store/app";
import { GhostButton, Modal, PrimaryButton } from "../common/forms";
import { formatSize } from "./formatSize";

const amount = ({ files, bytes }: { files: number; bytes: number }) => `${files} ${files === 1 ? "archivo" : "archivos"} · ${formatSize(bytes)}`;

/** `2026-12-23 09-05-07`, as people read it. */
const when = (stamp: string) => {
  const [, y, m, d, h, min] = /^(\d+)-(\d+)-(\d+) (\d+)-(\d+)/.exec(stamp) ?? [];
  return y ? new Date(+y, +m! - 1, +d!, +h!, +min!).toLocaleString("es", { dateStyle: "long", timeStyle: "short" }) : stamp;
};

interface Pending { question: string; confirm: string; done: string; run: () => Promise<unknown> }

/** The trash of the open vault. Restoring is direct because nothing is lost; deleting for good asks first. */
export function TrashDialog({ names, onClose }: { /** Of the community modules, by id. */ names: Record<string, string>; onClose: () => void }) {
  const [trash, setTrash] = useState<VaultTrash | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const load = useCallback(() => api.vaultTrash().then(setTrash).catch((e: unknown) => setError(moduleMessage(e))), []);
  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError("");
    setPending(null);
    try {
      await action();
      useApp.getState().toast("info", done);
    } catch (e) {
      setError(moduleMessage(e));
    } finally {
      await load();
      setBusy(false);
      content.current?.focus(); // the button that was pressed may be gone
    }
  };
  const ask = (next: Pending | null) => {
    setPending(next);
    content.current?.focus();
  };

  const total = trash && trash.modules.reduce((all, m) => ({ files: all.files + m.files, bytes: all.bytes + m.bytes }), trash.other);
  const empty = !!total && !total.files && !trash.modules.length;
  const footer = pending ? <>
    <GhostButton className="ml-auto" onClick={() => ask(null)}>Cancelar</GhostButton>
    <PrimaryButton key="confirm" className="bg-[var(--nv-danger-btn,#b8353a)] hover:bg-[var(--nv-danger-btn,#b8353a)] hover:opacity-90" onClick={() => void run(pending.run, pending.done)}>{pending.confirm}</PrimaryButton>
  </> : trash && total && !empty ? (
    <GhostButton key="empty" className="ml-auto" disabled={busy} onClick={() => ask({
      question: `Se eliminará de forma definitiva todo lo que hay en la papelera: ${amount(total)}. Incluye las notas, metas, proyectos y adjuntos que borraste antes. No se puede deshacer.`,
      confirm: "Vaciar papelera", done: "La papelera está vacía.", run: () => api.vaultTrashEmpty(trash.vault, total.files),
    })}>Vaciar papelera</GhostButton>
  ) : undefined;

  return (
    <Modal title="Papelera" onClose={onClose} footer={footer}>
      <div ref={content} tabIndex={-1} aria-busy={busy} className="space-y-3 text-[13px] leading-relaxed text-dim outline-none">
        {error && <p role="alert" className="text-warn">{error}</p>}
        {pending ? <p className="text-text">{pending.question}</p>
          : empty ? <p>La papelera de esta bóveda está vacía.</p>
          : trash && (
            <>
              <p>Lo eliminado de la bóveda <span className="break-all text-text">{trash.vault}</span>.</p>
              {trash.modules.length > 0 && (
                <ul aria-label="Datos de módulos" className="space-y-2">
                  {trash.modules.map(({ id, stamp, ...size }) => {
                    const name = isOfficialModuleId(id) ? officialModuleName(id) : names[id] ?? id;
                    const of = `de ${name}, ${when(stamp)}`;
                    return (
                      <li key={`${id}/${stamp}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-3 py-2">
                        <span className="min-w-0 flex-1 basis-52">
                          <span className="block text-[14px] text-text">Datos de {name}</span>
                          <span className="block text-xs">{`${when(stamp)} · ${amount(size)}`}</span>
                        </span>
                        <GhostButton disabled={busy} aria-label={`Restaurar los datos ${of}`}
                          onClick={() => void run(() => api.vaultTrashRestore(trash.vault, id, stamp), `Los datos de ${name} están de vuelta en la bóveda.`)}>Restaurar</GhostButton>
                        <GhostButton disabled={busy} danger aria-label={`Eliminar los datos ${of}`} onClick={() => ask({
                          question: `Se eliminarán de forma definitiva los datos de ${name} del ${when(stamp)}: ${amount(size)}. No se puede deshacer.`,
                          confirm: "Eliminar", done: `Se eliminaron los datos de ${name}.`, run: () => api.vaultTrashDelete(trash.vault, id, stamp),
                        })}>Eliminar</GhostButton>
                      </li>
                    );
                  })}
                </ul>
              )}
              {trash.modules.length > 0 && <p>Si el módulo ya tiene datos nuevos, al restaurar pasan a la papelera: no se pierden ni se mezclan.</p>}
              {trash.other.files > 0 && <p>Otros elementos que borraste (notas, metas, proyectos, adjuntos…): {amount(trash.other)}.</p>}
            </>
          )}
      </div>
    </Modal>
  );
}
