import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ModuleNotices } from "../lib/bridge";
import { moduleMessage } from "../lib/moduleMessage";
import { DOWNLOAD_CANCELLED, isIncluded, OFFICIAL_MODULES, officialModuleName, type OfficialModuleId } from "../lib/moduleCatalog";
import { isModuleAvailable, useApp } from "../store/app";
import { GhostButton, PrimaryButton } from "./common/forms";

const names = (ids: readonly OfficialModuleId[]): string =>
  new Intl.ListFormat("es", { type: "conjunction" }).format(ids.map(officialModuleName));

/** What to choose from the first time: what does not come installed. The voice dictation waits in the store: it is a much bigger download. */
const CHOICES = OFFICIAL_MODULES.filter((m) => m.id !== "dictado" && !isIncluded(m.id));

/**
 * What the user must not have to guess about their modules: an update is on the way, a module now installs separately
 * and their data is still there, or, the first time, that there are modules to choose from. It never blocks the app.
 */
export function ModuleNotice() {
  const vault = useApp((s) => s.info?.vault_path);
  const notes = useApp((s) => isModuleAvailable("notas", s.info));
  const tasks = useApp((s) => isModuleAvailable("tareas", s.info));
  const [notices, setNotices] = useState<ModuleNotices>({ outdated: [], suggested: [], welcome: false });
  const [chosen, setChosen] = useState<readonly OfficialModuleId[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.officialModuleNotices().then(setNotices).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (vault) load();
  }, [vault, load]);
  // Installed, updated or removed from anywhere: this notice or the store.
  const removed = useRef(new Set<OfficialModuleId>());
  useEffect(() => window.nv?.onModuleAvailability?.((id, active) => {
    if (!active) removed.current.add(id);
    load();
  }), [load]);

  const download = async (ids: readonly OfficialModuleId[], from: "outdated" | "missing") => {
    setBusy(true);
    removed.current.clear();
    // While one downloads, the user may remove another in the store: it must not come back.
    const wanted = async (id: OfficialModuleId) =>
      !removed.current.has(id) && (await api.officialPackageStatus(id))?.status === from;
    try {
      for (const id of ids) {
        if (!(await wanted(id))) continue;
        await api.officialPackageDownload(id).catch((e: unknown) => {
          if (moduleMessage(e) !== DOWNLOAD_CANCELLED) throw e;
        });
      }
    } catch (e) {
      useApp.getState().toast("error", moduleMessage(e));
    } finally {
      setBusy(false);
      load();
    }
  };
  const decline = async () => {
    await api.officialModulesDecline(notices.suggested).catch(() => undefined);
    load();
  };

  const skip = async () => {
    await api.officialModulesSkipWelcome().catch(() => undefined);
    load();
  };

  const { outdated, suggested, welcome } = notices;
  const here = new Intl.ListFormat("es").format([...(notes ? ["las notas"] : []), ...(tasks ? ["las tareas"] : []), "el calendario"]);
  const installed = `${here[0]!.toUpperCase()}${here.slice(1)} ${notes || tasks ? "ya vienen instalados" : "ya viene instalado"}.`;
  if (!outdated.length && !suggested.length && !welcome) return null;
  return (
    <section aria-label="Avisos de módulos" aria-busy={busy} className="flex-none divide-y divide-line border-b border-line bg-panel text-[13px] text-text">
      {outdated.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2" data-testid="modules-outdated">
          <p role="status" className="min-w-0 flex-1 basis-72">
            Actualización pendiente: {names(outdated)}. Se instala sola cuando hay conexión o, si la cancelas, al volver a abrir la app. Tus datos están intactos.
          </p>
          <PrimaryButton disabled={busy} onClick={() => void download(outdated, "outdated")}>{busy ? "Instalando…" : "Actualizar ahora"}</PrimaryButton>
        </div>
      )}
      {welcome && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5" data-testid="modules-welcome">
          <fieldset disabled={busy} className="min-w-0 flex-1 basis-96">
            <legend className="font-semibold">¿Qué quieres usar?</legend>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
              {CHOICES.map(({ id, name }) => (
                <label key={id} className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--nv-accent)]" checked={chosen.includes(id)}
                    onChange={(e) => setChosen((all) => (e.target.checked ? [...all, id] : all.filter((x) => x !== id)))} />
                  {name}
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-dim">{installed} Puedes cambiar esto cuando quieras en la Tienda.</p>
          </fieldset>
          <GhostButton disabled={busy} onClick={() => void skip()}>Ahora no</GhostButton>
          <PrimaryButton disabled={busy || !chosen.length}
            onClick={() => void download(CHOICES.map((m) => m.id).filter((id) => chosen.includes(id)), "missing")}>{busy ? "Instalando…" : "Instalar"}</PrimaryButton>
        </div>
      )}
      {suggested.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2" data-testid="modules-suggested">
          <p role="status" className="min-w-0 flex-1 basis-72">
            Esta bóveda tiene datos de {names(suggested)}. {suggested.length === 1 ? "Instala el módulo" : "Instala los módulos"} para volver a verlos.
          </p>
          <GhostButton disabled={busy} onClick={() => void decline()}>Ahora no</GhostButton>
          <PrimaryButton disabled={busy} onClick={() => void download(suggested, "missing")}>{busy ? "Instalando…" : "Instalar"}</PrimaryButton>
        </div>
      )}
    </section>
  );
}
