import { useEffect, useState } from "react";
import { create } from "zustand";
import { api, isElectron, type OfficialModuleId, type OfficialPackageStatus, type OptionalModuleStatus } from "../../lib/bridge";
import { useApp } from "../../store/app";
import { GhostButton, input, Modal, PrimaryButton } from "../common/forms";

const STATUS_LABEL = {
  missing: "No instalado",
  active: "Activo",
  disabled: "Desactivado",
  damaged: "Paquete dañado",
};

export const useOptionalModulesDialog = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

export function OptionalModulesDialog() {
  const { open, set } = useOptionalModulesDialog();
  if (!open) return null;
  return (
    <Modal title="Módulos opcionales" onClose={() => set(false)} width={540}
      footer={<GhostButton onClick={() => set(false)}>Cerrar</GhostButton>}>
      <OptionalModulesSection onNoteCreated={(path) => {
        set(false);
        void useApp.getState().openNote(path);
      }} />
    </Modal>
  );
}

function moduleMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error))
    .replace(/^Error invoking remote method 'nv':\s*/, "")
    .replace(/^(?:ApiError|ModulePackageIntegrityError|Error):\s*/, "");
}

function OfficialPackageCard({ id, title, description }: { id: OfficialModuleId; title: string; description: string }) {
  const [model, setModel] = useState<OfficialPackageStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isElectron()) return;
    let live = true;
    api.officialPackageStatus(id).then((next) => {
      if (live) setModel(next);
    }).catch((cause) => {
      if (live) setError(moduleMessage(cause));
    });
    return () => { live = false; };
  }, [id]);

  async function run(action: (id: OfficialModuleId) => Promise<OfficialPackageStatus>) {
    setBusy(true);
    setError("");
    try {
      setModel(await action(id));
    } catch (cause) {
      setError(moduleMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!model) return error ? <p role="alert" className="text-sm text-warn">{error}</p> : null;
  return (
    <article aria-label={title} aria-busy={busy} className="space-y-3 rounded-xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-text">{title}</h3>
        <span className="text-xs text-dim" role="status">{STATUS_LABEL[model.status]}</span>
      </div>
      <p className="text-xs text-dim">{description}</p>
      <div className="flex flex-wrap gap-2">
        {model.status !== "active" && <>
          <PrimaryButton disabled={busy} onClick={() => void run(api.officialPackageDownload)}>Instalar desde el catálogo</PrimaryButton>
          <GhostButton disabled={busy} onClick={() => void run(api.officialPackageImport)}>Importar archivo oficial</GhostButton>
        </>}
        {model.status !== "missing" && (
          <GhostButton disabled={busy} onClick={() => void run(api.officialPackageUninstall)}>Desinstalar</GhostButton>
        )}
      </div>
      {model.status !== "active" && <p className="break-all text-xs text-dim">Archivo oficial: {model.fileName}</p>}
      {error && <p role="alert" className="text-sm text-warn">{error}</p>}
    </article>
  );
}

function OptionalModulesSection({ onNoteCreated }: { onNoteCreated: (path: string) => void }) {
  const [model, setModel] = useState<OptionalModuleStatus>();
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function apply(next: OptionalModuleStatus) {
    setModel(next);
    setTitle("title" in next ? next.title : "");
  }

  useEffect(() => {
    let current = true;
    api.optionalModuleStatus().then((next) => {
      if (current) apply(next);
    }).catch((e: Error) => {
      if (current) setError(moduleMessage(e));
    });
    return () => { current = false; };
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (e) {
      setError(moduleMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3" aria-label="Módulos opcionales">
      <p className="text-xs text-dim">Puedes usar tus notas sin módulos. Instala solo los que necesites.</p>
      {!model && !error && <p className="text-sm text-dim" role="status">Cargando módulos…</p>}
      {model && (
        <div className="space-y-3 rounded-xl border border-line bg-surface p-3" aria-busy={busy}>
          <p className="text-xs font-semibold text-dim">{model.status === "missing" ? "Disponibles" : "Instalados"}</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-text">{model.name}</h3>
            <span className="text-xs text-dim">{STATUS_LABEL[model.status]}</span>
          </div>
          <p className="text-xs text-dim">{model.description}</p>
          {(model.status === "missing" || model.status === "damaged") && (
            <PrimaryButton disabled={busy} onClick={() => void run(async () => {
              apply(await api.optionalModuleDownload());
            })}>{model.status === "damaged" ? "Reparar desde el catálogo" : "Instalar desde el catálogo"}</PrimaryButton>
          )}
          {(model.status === "missing" || model.status === "damaged") && (
            <label className="block space-y-1.5 text-xs text-text">
              <span className="block">Instalar archivo de módulo</span>
              <input type="file" accept=".nvmodule" disabled={busy} className="block w-full text-xs" onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (!file) return;
                void run(async () => {
                  if (file.size !== model.byteLength) throw new Error(`Selecciona el archivo oficial ${model.fileName}.`);
                  const bytes = new Uint8Array(await file.arrayBuffer());
                  apply(await api.optionalModuleInstall(btoa(String.fromCharCode(...bytes))));
                });
              }} />
              <span className="block text-dim">Archivo del catálogo: {model.fileName}</span>
            </label>
          )}
          {model.status === "active" && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid flex-1 gap-1 text-xs text-text">
                Título predeterminado
                <input className={input} value={title} maxLength={60} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <GhostButton disabled={busy || !title.trim() || title === model.title} onClick={() => void run(async () => {
                apply(await api.optionalModuleConfigure(title));
                setMessage("Título guardado");
              })}>Guardar título</GhostButton>
            </div>
          )}
          {model.status !== "missing" && (
            <div className="flex flex-wrap gap-2">
              {model.status === "active" && (
                <PrimaryButton disabled={busy || title !== model.title} onClick={() => void run(async () => {
                  onNoteCreated((await api.optionalModuleCreateNote()).path);
                })}>Crear acta</PrimaryButton>
              )}
              {(model.status === "active" || model.status === "disabled") && (
                <GhostButton disabled={busy} onClick={() => void run(async () => {
                  apply(await api.optionalModuleEnable(model.status === "disabled"));
                })}>{model.status === "active" ? "Desactivar" : "Activar"}</GhostButton>
              )}
              <GhostButton disabled={busy} onClick={() => void run(async () => {
                apply(await api.optionalModuleUninstall());
              })}>Desinstalar</GhostButton>
            </div>
          )}
          <p className="text-xs text-dim">Desinstalar no borra tus actas ni el título guardado.</p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-warn">{error}</p>}
      {message && <p role="status" className="text-sm text-dim">{message}</p>}
      <OfficialPackageCard id="ejercicio" title="Ejercicio" description="Rutinas, biblioteca y seguimiento. Desinstalar no borra tu historial." />
      <OfficialPackageCard id="finanzas" title="Finanzas" description="Movimientos, presupuestos y metas de ahorro. Desinstalar no borra tus datos financieros." />
      <OfficialPackageCard id="alimentacion" title="Alimentación" description="Diario de comidas, agua y macronutrientes. Desinstalar no borra tus registros." />
      <OfficialPackageCard id="proyectos" title="Proyectos" description="Tableros Kanban, incidencias y vencimientos. Desinstalar no borra tus proyectos." />
      <OfficialPackageCard id="player" title="Reproductor de inglés" description="Reproduce podcasts y videos con transcripciones y graba tu voz. Desinstalar no borra tus fuentes ni grabaciones." />
    </section>
  );
}
