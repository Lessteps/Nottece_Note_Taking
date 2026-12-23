import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { BUILD_STAMP } from "../../buildInfo";
import { RELEASES_URL, type AppAbout, type AppUpdateCheck } from "../../lib/appUpdate";
import { api } from "../../lib/bridge";
import { SUPPORT_URL } from "../../lib/supportNotice";
import { useApp } from "../../store/app";
import { GhostButton } from "../common/forms";
import { Group, Row } from "./parts";

const REPO_URL = "https://github.com/Lessteps/Nottece_Note_Taking";
const CHECKED: Record<AppUpdateCheck, string> = {
  available: "Hay una versión nueva. Verás un aviso arriba de la app cuando esté lista.",
  latest: "Tienes la última versión.",
  failed: "No se pudo comprobar. Revisa tu conexión e inténtalo de nuevo.",
  unsupported: "Esta copia no se actualiza sola.",
};

export function AboutSection() {
  const [about, setAbout] = useState<AppAbout | null>(null);
  const [check, setCheck] = useState<AppUpdateCheck | "busy" | null>(null);
  useEffect(() => { api.appAbout().then(setAbout).catch(() => undefined); }, []);
  const open = (url: string) => void api.openExternal(url).catch((e) => useApp.getState().toast("error", (e as Error).message));
  const look = async () => {
    setCheck("busy");
    setCheck(await api.appUpdateCheck().catch(() => "failed" as const));
  };

  return (
    <>
      <div className="flex items-center gap-4 rounded-xl border border-line bg-surface p-4">
        <span className="grid h-12 w-12 flex-none place-items-center rounded-xl bg-accent-soft text-2xl" aria-hidden="true">⚡</span>
        <div className="min-w-0">
          <div className="text-[16px] font-semibold text-text">NoteVault</div>
          <div className="text-[12.5px] text-dim">{about && `Versión ${about.version} · `}compilado {BUILD_STAMP}</div>
        </div>
      </div>
      <Group title="Actualizaciones">
        {about?.updates
          ? <Row label="Se actualiza sola" hint={<span role="status">{check === "busy" ? "Buscando…" : check ? CHECKED[check] : "Busca versiones nuevas cada seis horas."}</span>}>
              <GhostButton disabled={check === "busy"} onClick={() => void look()}>Buscar ahora</GhostButton>
            </Row>
          : <Row label="Esta copia no se actualiza sola" hint="Descarga la versión nueva cuando salga e instálala encima. Tus notas no se tocan.">
              <GhostButton onClick={() => open(RELEASES_URL)}><ExternalLink size={13} /> Ver la última versión</GhostButton>
            </Row>}
      </Group>
      <Group title="El proyecto">
        <Row label="Código abierto" hint="Mira cómo está hecha o cuenta un problema.">
          <GhostButton onClick={() => open(REPO_URL)}><ExternalLink size={13} /> GitHub</GhostButton>
        </Row>
        <Row label="Apoyar NoteVault" hint="Es gratis. Cualquier ayuda permite seguir desarrollándola.">
          <GhostButton onClick={() => open(SUPPORT_URL)}><ExternalLink size={13} /> Apoyar</GhostButton>
        </Row>
      </Group>
    </>
  );
}
