import { Blocks } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/bridge";
import { COMMUNITY_PERMISSIONS, COMMUNITY_REPO, communitySource, type CommunityList, type CommunityModule } from "../../lib/community";
import type { ModuleDataSummary } from "../../lib/moduleCatalog";
import { moduleMessage } from "../../lib/moduleMessage";
import { useApp } from "../../store/app";
import { Chip, GhostButton, Modal, PrimaryButton } from "../common/forms";
import { cn } from "../ui";
import { formatSize } from "./formatSize";
import { UninstallDialog } from "./UninstallDialog";

const STATUS: Record<CommunityModule["status"], string> = {
  missing: "No instalado", active: "Instalado", outdated: "Actualización pendiente", blocked: "Retirado de la Tienda",
};

function PermissionList({ of }: { of: CommunityModule["permissions"] }) {
  return <ul className="list-disc space-y-1 pl-5 text-text">{of.map((p) => <li key={p}>{COMMUNITY_PERMISSIONS[p]}</li>)}</ul>;
}

/** What the user accepts before a module is installed, or before an update that asks for more. */
function PermissionsDialog({ module, onClose, onAccept }: { module: CommunityModule; onClose: () => void; onAccept: () => void }) {
  const update = module.status === "outdated";
  return (
    <Modal title={`${update ? "Actualizar" : "Instalar"} ${module.name}`} onClose={onClose} footer={<>
      <GhostButton className="ml-auto" onClick={onClose}>Cancelar</GhostButton>
      <PrimaryButton onClick={onAccept}>{update ? "Aceptar y actualizar" : "Aceptar e instalar"}</PrimaryButton>
    </>}>
      <div className="space-y-3 text-[13px] leading-relaxed text-dim">
        <p>{`Lo creó ${module.author}, no el equipo de NoteVault. Revisamos su código antes de publicarlo.`}</p>
        {update && module.newPermissions.length > 0 && <div><p className="mb-1">La versión nueva también podrá:</p><PermissionList of={module.newPermissions} /></div>}
        {!update && (module.permissions.length
          ? <div><p className="mb-1">Este módulo podrá:</p><PermissionList of={module.permissions} /></div>
          : <p className="text-text">No pide ningún permiso: no puede ver ni crear notas.</p>)}
        <p>Guarda sus propios datos en tu bóveda. No tiene acceso a internet ni al resto de tus archivos.</p>
      </div>
    </Modal>
  );
}

function CommunityCard({ module, onList, onOpen }: { module: CommunityModule; onList: (list: CommunityList) => void; onOpen: () => void }) {
  const { id, name, status, sha256 } = module;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [accepting, setAccepting] = useState<CommunityModule | null>(null);
  const [asking, setAsking] = useState<ModuleDataSummary | null>(null);

  const run = async (action: () => Promise<CommunityList | null>) => {
    setBusy(true);
    setError("");
    try {
      const list = await action();
      if (list) onList(list);
    } catch (cause) {
      setError(moduleMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const askUninstall = async () => {
    const data = await api.officialPackageData(id);
    if (!data) return api.communityUninstall(id);
    setAsking(data);
    return null;
  };
  const uninstallWith = async ({ vault, items }: ModuleDataSummary) => {
    const { data, ...list } = await api.communityUninstall(id, { vault, paths: items.map((i) => i.path) });
    if (data === "trashed") useApp.getState().toast("info", `${name} se desinstaló. Puedes restaurar sus datos desde Papelera, en la Tienda.`);
    else useApp.getState().toast("error", `${name} se desinstaló, pero sus datos no se pudieron mover y siguen en la bóveda.`);
    return list;
  };

  return (
    <article aria-label={name} aria-busy={busy} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 flex-none place-items-center rounded-lg bg-accent-soft text-accent-text" aria-hidden="true"><Blocks size={20} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-semibold break-words text-text">{name}</h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-dim">
            <Chip>Comunidad</Chip><span className="break-words">{`de ${module.author}`}</span><span>{`v${module.version} · ${formatSize(module.byteLength)}`}</span>
          </p>
        </div>
        <span role="status" className={cn("flex-none text-xs", status === "active" ? "text-mint" : status === "missing" ? "text-dim" : "text-warn")}>{STATUS[status]}</span>
      </div>
      <p className="flex-1 text-[13px] leading-relaxed break-words text-dim">{module.description}</p>
      {status === "blocked" && <p className="text-[13px] text-warn">Se retiró esta versión y ya no se puede abrir. Tus datos siguen en la bóveda.</p>}
      <div className="flex flex-wrap gap-2">
        {module.canOpen && <PrimaryButton disabled={busy} onClick={onOpen}>Abrir</PrimaryButton>}
        {status === "missing" && <PrimaryButton disabled={busy} onClick={() => setAccepting(module)}>Instalar</PrimaryButton>}
        {status === "outdated" && (
          <GhostButton disabled={busy} onClick={() => (module.newPermissions.length ? setAccepting(module) : void run(() => api.communityInstall(id, sha256)))}>Actualizar</GhostButton>
        )}
        {status !== "missing" && <GhostButton disabled={busy} onClick={() => void run(askUninstall)}>Desinstalar</GhostButton>}
        <GhostButton onClick={() => void api.openExternal(communitySource(module.file)).catch((cause) => setError(moduleMessage(cause)))}>Ver código</GhostButton>
      </div>
      {/* The version shown is the one accepted, even if the list changes behind the dialog. */}
      {accepting && <PermissionsDialog module={accepting} onClose={() => setAccepting(null)} onAccept={() => {
        setAccepting(null);
        void run(() => api.communityInstall(id, accepting.sha256));
      }} />}
      {asking && <UninstallDialog name={name} data={asking} onClose={() => setAsking(null)} onUninstall={(remove) => {
        setAsking(null);
        void run(() => (remove ? uninstallWith(asking) : api.communityUninstall(id)));
      }} />}
      {error && <p role="alert" className="text-[13px] text-warn">{error}</p>}
    </article>
  );
}

export function CommunitySection({ list, shown, onList, onOpen }: {
  list: CommunityList; shown: CommunityModule[]; onList: (list: CommunityList) => void; onOpen: (id: string) => void;
}) {
  return (
    <section aria-label="Comunidad" className="space-y-3 border-t border-line pt-5">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="text-[16px] font-semibold text-text">Comunidad</h2>
          <p className="mt-1 text-[13px] text-dim">Módulos creados por otras personas. Revisamos cada uno antes de publicarlo, y funcionan aislados: sin internet y solo con los permisos que aceptes.</p>
        </div>
        <GhostButton onClick={() => void api.openExternal(COMMUNITY_REPO).catch(() => undefined)}>Proponer un módulo</GhostButton>
      </header>
      {list.offline && <p role="status" className="text-[13px] text-dim">No se pudo consultar el catálogo de la comunidad. Los módulos instalados funcionan igual.</p>}
      {!list.offline && !list.modules.length && <p className="text-[13px] text-dim">Todavía no hay módulos de la comunidad.</p>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-3 empty:hidden">
        {shown.map((m) => <CommunityCard key={m.id} module={m} onList={onList} onOpen={() => onOpen(m.id)} />)}
      </div>
    </section>
  );
}
