import { useEffect, useState } from "react";
import { RELEASES_URL, type AppUpdateState } from "../lib/appUpdate";
import { api } from "../lib/bridge";
import { useApp } from "../store/app";
import { GhostButton, PrimaryButton } from "./common/forms";

/** A new version of the app is ready, or has to be downloaded. It never blocks the app. */
export function AppUpdateNotice() {
  const [update, setUpdate] = useState<AppUpdateState>({ status: "none" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let changed = false; // the event is newer than the answer to the first question
    const off = window.nv?.onAppUpdate?.((state) => {
      changed = true;
      setUpdate(state);
    });
    api.appUpdateState().then((state) => { if (!changed) setUpdate(state); }).catch(() => undefined);
    return off;
  }, []);
  if (update.status === "none") return null;

  const { version } = update;
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      useApp.getState().toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Actualización de NoteVault" aria-busy={busy} data-testid="app-update"
      className="flex flex-none flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2 text-[13px] text-text">
      <p role="status" className="min-w-0 flex-1 basis-72">
        {update.status === "manual" ? `Hay una versión nueva, NoteVault ${version}. Esta copia no se puede actualizar sola: descárgala e instálala.`
          : update.needsPassword ? `NoteVault ${version} está lista. Tu sistema pedirá la contraseña para instalarla.`
          : `NoteVault ${version} está lista. Se instala sola al cerrar la app.`}
      </p>
      <GhostButton disabled={busy} onClick={() => setUpdate({ status: "none" })}>Más tarde</GhostButton>
      {update.status === "manual"
        ? <PrimaryButton disabled={busy} onClick={() => void act(() => api.openExternal(RELEASES_URL))}>Descargar</PrimaryButton>
        : <PrimaryButton disabled={busy} onClick={() => void act(api.appUpdateInstall)}>{update.needsPassword ? "Instalar y reiniciar" : "Reiniciar ahora"}</PrimaryButton>}
    </section>
  );
}
