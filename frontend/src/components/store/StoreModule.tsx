import { Apple, ArrowLeft, Dumbbell, FileText, Globe, Headphones, Kanban, Mic, Package, PenLine, Search, SquareCheck, Trash2, Wallet, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { CommunityList } from "../../lib/community";
import { api, type OfficialPackageStatus, type OptionalModuleStatus } from "../../lib/bridge";
import { DOWNLOAD_CANCELLED, isOfficialModuleId, officialPlace, STORE_MODULES, type CatalogModule, type ModuleDataSummary } from "../../lib/moduleCatalog";
import { MODULE_DETAILS } from "../../lib/moduleDetails";
import { moduleMessage } from "../../lib/moduleMessage";
import { useApp } from "../../store/app";
import { Chip, GhostButton, inputBase, PrimaryButton } from "../common/forms";
import { cn } from "../ui";
import { CommunitySection } from "./CommunitySection";
import { CommunityView } from "./CommunityView";
import { DictationVoiceList } from "./DictationVoiceList";
import { formatSize } from "./formatSize";
import { MeetingControls, MeetingImport } from "./MeetingControls";
import { TrashDialog } from "./TrashDialog";
import { UninstallDialog } from "./UninstallDialog";

/** `included`: this build has the module inside, so there is no package to manage. */
type Model = OfficialPackageStatus | OptionalModuleStatus | { status: "included" };

const ICONS: Record<string, LucideIcon> = {
  ejercicio: Dumbbell, finanzas: Wallet, alimentacion: Apple, proyectos: Kanban, notas: PenLine, tareas: SquareCheck, player: Headphones, web: Globe, dictado: Mic, "acta-reunion": FileText,
};

const STATUS_LABEL: Record<Model["status"], string> = {
  included: "Incluido en la app",
  missing: "No instalado",
  active: "Activo",
  disabled: "Desactivado",
  outdated: "Actualización pendiente",
  damaged: "Paquete dañado",
};

const INSTALL_LABEL: Partial<Record<Model["status"], string>> = { missing: "Instalar", outdated: "Actualizar", damaged: "Reparar" };

const FILTERS = [["all", "Todos"], ["installed", "Instalados"], ["available", "Disponibles"]] as const;
type Filter = (typeof FILTERS)[number][0];

const plain = (text: string): string => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const readStatus = async (id: string): Promise<Model> =>
  isOfficialModuleId(id) ? (await api.officialPackageStatus(id)) ?? { status: "included" } : api.optionalModuleStatus();

interface ModuleProps {
  module: CatalogModule;
  model: Model;
  /** How far its download is; null when there is none. */
  percent: number | null;
  onModel: (model: Model) => void;
}

function ModuleHeading({ module, model, level: Title }: { module: CatalogModule; model: Model; level: "h1" | "h2" }) {
  const Icon = ICONS[module.id] ?? Package;
  return (
    <div className="flex items-start gap-3">
      <span className="grid h-10 w-10 flex-none place-items-center rounded-lg bg-accent-soft text-accent-text" aria-hidden="true"><Icon size={20} /></span>
      <div className="min-w-0 flex-1">
        <Title className={cn("font-semibold text-text", Title === "h1" ? "text-[20px]" : "text-[14px]")}>{module.name}</Title>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-dim">
          <Chip>{module.source === "official" ? "Oficial" : "Comunidad"}</Chip>
          {"byteLength" in model && <span>{formatSize(model.byteLength)}</span>}
        </p>
      </div>
      <span role="status" className={cn("flex-none text-xs", model.status === "active" ? "text-mint" : model.status === "outdated" || model.status === "damaged" ? "text-warn" : "text-dim")}>
        {STATUS_LABEL[model.status]}
      </span>
    </div>
  );
}

/** Everything that can be done with a module, with the progress and the result of each operation. */
function ModuleActions({ module: { id, name }, model, percent, onModel, children }: ModuleProps & { children?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  /** With the status it happened in: once the module moves on (it updated on its own), the error is old news. */
  const [error, setError] = useState<{ text: string; status: Model["status"] } | null>(null);
  const [message, setMessage] = useState("");
  /** The data the user is being asked about before uninstalling. */
  const [asking, setAsking] = useState<ModuleDataSummary | null>(null);
  const official = isOfficialModuleId(id) ? id : null;
  const place = official && officialPlace(official);
  const downloading = percent !== null;
  const installLabel = INSTALL_LABEL[model.status];
  const meeting = !official && "fileName" in model ? model as OptionalModuleStatus : null;

  const run = async (action: () => Promise<Model | null>, done = "") => {
    setBusy(true);
    setError(null);
    setMessage("");
    try {
      const next = await action();
      if (next) onModel(next);
      setMessage(done);
    } catch (cause) {
      const text = moduleMessage(cause);
      if (text !== DOWNLOAD_CANCELLED) setError({ text, status: model.status });
    } finally {
      setBusy(false);
    }
  };

  const uninstall = async (): Promise<Model | null> => {
    if (!official) return api.optionalModuleUninstall();
    const data = await api.officialPackageData(official);
    if (!data) return api.officialPackageUninstall(official);
    setAsking(data);
    return null;
  };
  const uninstallWith = async ({ vault, items }: ModuleDataSummary): Promise<Model> => {
    const { data, ...next } = await api.officialPackageUninstall(official!, { vault, paths: items.map((i) => i.path) });
    // A toast: with the «Instalados» filter the card is gone by now.
    if (data === "trashed") useApp.getState().toast("info", `${name} se desinstaló. Puedes restaurar sus datos desde Papelera, en la Tienda.`);
    else useApp.getState().toast("error", `${name} se desinstaló, pero sus datos no se pudieron mover y siguen en la bóveda. Si falta algo, míralo en Papelera, en la Tienda.`);
    return next;
  };

  return (
    <div aria-busy={busy || downloading} className="space-y-3">
      {downloading && (
        <div className="flex items-center gap-2">
          <div role="progressbar" aria-label={`Descargando ${name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-elevated">
            <div className="h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <span className="w-9 text-right font-mono text-[11px] text-dim">{percent}%</span>
        </div>
      )}

      {/* Keyed by status: its title field starts again from what is saved. */}
      {meeting && !installLabel && <MeetingControls key={meeting.status} model={meeting} busy={busy} run={(action, done) => void run(action, done)} />}

      <div className="flex flex-wrap gap-2 empty:hidden">
        {place && (model.status === "active" || model.status === "included") && (
          <PrimaryButton onClick={() => useApp.getState().setModule(place)}>Abrir</PrimaryButton>
        )}
        {downloading && official && <GhostButton onClick={() => void api.officialPackageCancel(official).catch(() => undefined)}>Cancelar</GhostButton>}
        {installLabel && !downloading && (
          <PrimaryButton disabled={busy} onClick={() => void run(() => (official ? api.officialPackageDownload(official) : api.optionalModuleDownload()))}>
            {installLabel}
          </PrimaryButton>
        )}
        {installLabel && !downloading && official && "fileName" in model && (
          <GhostButton disabled={busy} onClick={() => void run(() => api.officialPackageImport(official))}>Importar archivo oficial</GhostButton>
        )}
        {installLabel && meeting && <MeetingImport model={meeting} busy={busy} run={(action) => void run(action)} />}
        {model.status !== "missing" && model.status !== "included" && (
          <GhostButton disabled={busy && !downloading}
            onClick={() => void run(uninstall)}>Desinstalar</GhostButton>
        )}
        {children}
      </div>
      {asking && official && (
        <UninstallDialog name={name} data={asking} onClose={() => setAsking(null)} onUninstall={(remove) => {
          setAsking(null);
          void run(() => (remove ? uninstallWith(asking) : api.officialPackageUninstall(official)));
        }} />
      )}
      {error?.status === model.status && <p role="alert" className="text-[13px] text-warn">{error.text}</p>}
      {message && <p role="status" className="text-[13px] text-dim">{message}</p>}
    </div>
  );
}

function StoreCard({ onOpen, ...props }: ModuleProps & { onOpen: () => void }) {
  const { module, model } = props;
  return (
    <article aria-label={module.name} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <ModuleHeading module={module} model={model} level="h2" />
      <p className="flex-1 text-[13px] leading-relaxed text-dim">{module.description}</p>
      <ModuleActions {...props}>
        <GhostButton aria-label={`Ver ficha de ${module.name}`} data-module-page={module.id} onClick={onOpen}>Ver ficha</GhostButton>
      </ModuleActions>
    </article>
  );
}

function ModulePage({ onBack, ...props }: ModuleProps & { onBack: () => void }) {
  const { module, model } = props;
  const details = MODULE_DETAILS[module.id];
  const back = useRef<HTMLDivElement>(null);
  useEffect(() => back.current?.querySelector("button")?.focus(), []);
  return (
    <article aria-label={module.name} className="space-y-6">
      <div ref={back} className="flex"><GhostButton onClick={onBack}><ArrowLeft size={14} aria-hidden="true" /> Volver a la Tienda</GhostButton></div>
      <ModuleHeading module={module} model={model} level="h1" />
      <p className="text-[14px] leading-relaxed text-dim">{module.description}</p>
      <ModuleActions {...props} />
      {module.id === "dictado" && <DictationVoiceList percent={props.percent} model={model} onChange={() => void readStatus(module.id).then(props.onModel, () => undefined)} />}
      {INSTALL_LABEL[model.status] && "fileName" in model && <p className="text-xs break-all text-dim">Archivo oficial: {model.fileName}</p>}
      {details && <>
        {details.screenshots.length > 0 && (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,420px),1fr))] gap-3">
            {details.screenshots.map(({ file, alt }) => (
              <img key={file} src={`store/${file}.webp`} alt={alt} width={1280} height={800} className="h-auto w-full max-w-3xl rounded-xl border border-line" />
            ))}
          </div>
        )}
        <DetailList title="Qué hace" items={details.features} />
        <DetailList title="Qué datos guarda" items={details.data} />
      </>}
    </article>
  );
}

function DetailList({ title, items }: { title: string; items: string[] }) {
  return (
    <section aria-label={title}>
      <h2 className="text-[14px] font-semibold text-text">{title}</h2>
      <ul className="mt-2 max-w-3xl list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-dim">
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </section>
  );
}

export function StoreModule() {
  const [models, setModels] = useState<Record<string, Model>>({});
  const [progress, setProgress] = useState<Record<string, number | null>>({});
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState("");
  const [trash, setTrash] = useState(false);
  const [community, setCommunity] = useState<CommunityList | null>(null);
  /** The community module on screen. */
  const [running, setRunning] = useState("");
  const root = useRef<HTMLElement>(null);

  const load = useCallback((id: string) => {
    readStatus(id)
      .then((model) => {
        setModels((all) => ({ ...all, [id]: model }));
        // A download that started before this screen opened.
        setProgress((all) => ({ ...all, [id]: "progress" in model ? model.progress : null }));
      })
      .catch((e: unknown) => setError(moduleMessage(e)));
  }, []);
  useEffect(() => {
    for (const { id } of STORE_MODULES) load(id);
    // Modules also change on their own: the automatic update, or the notice at the top of the window.
    const offAvailability = window.nv?.onModuleAvailability?.(load);
    const offProgress = window.nv?.onModuleProgress?.((id, percent) => setProgress((all) => ({ ...all, [id]: percent })));
    return () => { offAvailability?.(); offProgress?.(); };
  }, [load]);

  useEffect(() => {
    // First what is already known, and then what the catalog says now.
    let live = true;
    const show = (list: CommunityList) => { if (live) setCommunity(list); };
    api.communityList(false).then(show).then(() => api.communityList(true)).then(show)
      .catch(() => { if (live) setCommunity((known) => ({ modules: known?.modules ?? [], offline: true })); });
    return () => { live = false; };
  }, []);

  const wanted = plain(query.trim());
  const found = STORE_MODULES.filter((m) => models[m.id] && plain(`${m.name} ${m.description}`).includes(wanted));
  const matches = (m: CatalogModule, by: Filter) => by === "all" || (models[m.id]!.status === "missing") === (by === "available");
  const shown = found.filter((m) => matches(m, filter));
  const loading = !error && STORE_MODULES.some((m) => !models[m.id]);

  const props = (m: CatalogModule): ModuleProps => ({
    module: m, model: models[m.id]!, percent: progress[m.id] ?? null, onModel: (model) => setModels((all) => ({ ...all, [m.id]: model })),
  });
  const show = (id: string) => {
    setOpen(id);
    root.current?.scrollTo?.({ top: 0 });
  };
  const back = () => {
    const from = open;
    flushSync(() => show(""));
    // Back to where the page was opened from, or to the search box if the filter no longer shows that module.
    (root.current?.querySelector<HTMLElement>(`[data-module-page="${from}"]`) ?? root.current?.querySelector("input"))?.focus();
  };
  const runs = community?.modules.find((m) => m.id === running);
  if (runs) return <CommunityView module={runs} onBack={() => setRunning("")} />;

  const others = (community?.modules ?? []).filter((m) => plain(`${m.name} ${m.description} ${m.author}`).includes(wanted));
  const inFilter = (m: { status: string }, by: Filter) => by === "all" || (m.status === "missing") === (by === "available");
  const page = STORE_MODULES.find((m) => m.id === open && models[m.id]);
  const addons = shown.filter((m) => m.addon);
  const grid = (modules: readonly CatalogModule[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-3">
      {modules.map((m) => <StoreCard key={m.id} {...props(m)} onOpen={() => show(m.id)} />)}
    </div>
  );

  if (page) {
    return (
      <section ref={root} aria-label="Tienda" className="min-w-0 flex-1 overflow-y-auto bg-bg">
        <div className="mx-auto max-w-6xl p-6"><ModulePage key={page.id} {...props(page)} onBack={back} /></div>
      </section>
    );
  }
  return (
    <section ref={root} aria-label="Tienda" className="min-w-0 flex-1 overflow-y-auto bg-bg">
      <div className="mx-auto max-w-6xl space-y-5 p-6">
        <header className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1 basis-72">
            <h1 className="text-[20px] font-bold text-text">Tienda</h1>
            <p className="mt-1 text-[13px] text-dim">Instala solo lo que uses. Puedes quitarlo cuando quieras y elegir si conservas sus datos.</p>
          </div>
          <GhostButton onClick={() => setTrash(true)}><Trash2 size={14} aria-hidden="true" /> Papelera</GhostButton>
        </header>
        {trash && <TrashDialog names={Object.fromEntries((community?.modules ?? []).map((m) => [m.id, m.name]))} onClose={() => setTrash(false)} />}
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-0 flex-1 basis-64">
            <Search size={14} aria-hidden="true" className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
            <input type="search" aria-label="Buscar módulos" placeholder="Buscar módulos" value={query}
              onChange={(e) => setQuery(e.target.value)} className={cn(inputBase, "w-full pl-8")} />
          </label>
          <div role="group" aria-label="Filtrar módulos" className="flex flex-wrap gap-1">
            {FILTERS.map(([id, label]) => (
              <GhostButton key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}
                className={cn(filter === id && "border-accent bg-accent-soft text-text")}>
                {`${label} ${found.filter((m) => matches(m, id)).length + others.filter((m) => inFilter(m, id)).length}`}
              </GhostButton>
            ))}
          </div>
        </div>
        {error && <p role="alert" className="text-[13px] text-warn">{error}</p>}
        {loading && <p role="status" className="text-[13px] text-dim">Cargando módulos…</p>}
        {!loading && !shown.length && !others.some((m) => inFilter(m, filter)) && <p role="status" className="py-10 text-center text-[13px] text-dim">Ningún módulo coincide con lo que buscas.</p>}
        {grid(shown.filter((m) => !m.addon))}
        {addons.length > 0 && (
          <section aria-label="Complementos" className="space-y-3 border-t border-line pt-5">
            <header>
              <h2 className="text-[16px] font-semibold text-text">Complementos</h2>
              <p className="mt-1 text-[13px] text-dim">Funciones extra para toda la app. Instala solo las que quieras.</p>
            </header>
            {grid(addons)}
          </section>
        )}
        {community && (
          <CommunitySection list={community} shown={others.filter((m) => inFilter(m, filter))} onList={setCommunity} onOpen={setRunning} />
        )}
      </div>
    </section>
  );
}
