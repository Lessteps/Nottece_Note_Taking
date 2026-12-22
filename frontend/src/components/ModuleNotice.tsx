import { useCallback, useEffect, useState } from "react";
import { api, type ModuleNotices } from "../lib/bridge";
import { moduleMessage } from "../lib/moduleMessage";
import { DOWNLOAD_CANCELLED, officialModuleName, type OfficialModuleId } from "../lib/moduleCatalog";
import { useApp } from "../store/app";
import { GhostButton, PrimaryButton } from "./common/forms";

const names = (ids: readonly OfficialModuleId[]): string =>
  new Intl.ListFormat("es", { type: "conjunction" }).format(ids.map(officialModuleName));

/**
 * Two things the user must not have to guess when a module is not where it used to be: its update is on the way,
 * or it now installs separately and their data is still there.
 */
export function ModuleNotice() {
  const vault = useApp((s) => s.info?.vault_path);
  const [notices, setNotices] = useState<ModuleNotices>({ outdated: [], suggested: [] });
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.officialModuleNotices().then(setNotices).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (vault) load();
  }, [vault, load]);
  // Installed, updated or removed from anywhere: this notice or the store.
  useEffect(() => window.nv?.onModuleAvailability?.(load), [load]);

  const download = async (ids: readonly OfficialModuleId[], from: "outdated" | "missing") => {
    setBusy(true);
    // While one downloads, the user may remove another in the store: it must not come back.
    const wanted = async (id: OfficialModuleId) => (await api.officialPackageStatus(id))?.status === from;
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

  const { outdated, suggested } = notices;
  if (!outdated.length && !suggested.length) return null;
  return (
    <section aria-label="Avisos de módulos" aria-busy={busy} className="flex-none divide-y divide-line border-b border-line bg-panel text-[13px] text-text">
      {outdated.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2" data-testid="modules-outdated">
          <p role="status" className="min-w-0 flex-1 basis-72">
            Actualización pendiente: {names(outdated)}. Se instala sola cuando hay conexión. Tus datos están intactos.
          </p>
          <PrimaryButton disabled={busy} onClick={() => void download(outdated, "outdated")}>{busy ? "Instalando…" : "Actualizar ahora"}</PrimaryButton>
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
