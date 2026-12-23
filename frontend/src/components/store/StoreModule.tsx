import { Apple, ArrowLeft, Dumbbell, FileText, Headphones, Kanban, Package, Search, Wallet, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { api, type OfficialPackageStatus, type OptionalModuleStatus } from "../../lib/bridge";
import { DOWNLOAD_CANCELLED, isOfficialModuleId, STORE_MODULES, type CatalogModule } from "../../lib/moduleCatalog";
import { MODULE_DETAILS } from "../../lib/moduleDetails";
import { moduleMessage } from "../../lib/moduleMessage";
import { useApp } from "../../store/app";
import { Chip, GhostButton, inputBase, PrimaryButton } from "../common/forms";
import { cn } from "../ui";
import { MeetingControls, MeetingImport } from "./MeetingControls";

/** `included`: this build has the module inside, so there is no package to manage. */
type Model = OfficialPackageStatus | OptionalModuleStatus | { status: "included" };

const ICONS: Record<string, LucideIcon> = {
  ejercicio: Dumbbell, finanzas: Wallet, alimentacion: Apple, proyectos: Kanban, player: Headphones, "acta-reunion": FileText,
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

function formatSize(bytes: number): string {
  const [value, unit] = bytes >= 1_000_000 ? [bytes / 1_000_000, "MB"] : [Math.max(bytes / 1000, 0.1), "KB"];
  return `${value.toLocaleString("es", { maximumFractionDigits: 1 })} ${unit}`;
}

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
  const official = isOfficialModuleId(id) ? id : null;
  const downloading = percent !== null;
  const installLabel = INSTALL_LABEL[model.status];
  const meeting = !official && "fileName" in model ? model as OptionalModuleStatus : null;

  const run = async (action: () => Promise<Model>, done = "") => {
    setBusy(true);
    setError(null);
    setMessage("");
    try {
      onModel(await action());
      setMessage(done);
    } catch (cause) {
      const text = moduleMessage(cause);
      if (text !== DOWNLOAD_CANCELLED) setError({ text, status: model.status });
    } finally {
      setBusy(false);
    }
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
        {official && (model.status === "active" || model.status === "included") && (
          <PrimaryButton onClick={() => useApp.getState().setModule(official)}>Abrir</PrimaryButton>
        )}
        {downloading && official && <GhostButton onClick={() => void api.officialPackageCancel(official).catch(() => undefined)}>Cancelar</GhostButton>}
        {installLabel && !downloading && (
          <PrimaryButton disabled={busy} onClick={() => void run(() => (official ? api.officialPackageDownload(official) : api.optionalModuleDownload()))}>
            {installLabel}
          </PrimaryButton>
        )}
        {installLabel && !downloading && official && (
          <GhostButton disabled={busy} onClick={() => void run(() => api.officialPackageImport(official))}>Importar archivo oficial</GhostButton>
        )}
        {installLabel && meeting && <MeetingImport model={meeting} busy={busy} run={(action) => void run(action)} />}
        {model.status !== "missing" && model.status !== "included" && (
          <GhostButton disabled={busy && !downloading}
            onClick={() => void run(() => (official ? api.officialPackageUninstall(official) : api.optionalModuleUninstall()))}>Desinstalar</GhostButton>
        )}
        {children}
      </div>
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
  const page = STORE_MODULES.find((m) => m.id === open && models[m.id]);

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
        <header>
          <h1 className="text-[20px] font-bold text-text">Tienda</h1>
          <p className="mt-1 text-[13px] text-dim">Instala solo lo que uses. Puedes quitarlo cuando quieras: tus datos se quedan en la bóveda.</p>
        </header>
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
                {`${label} ${found.filter((m) => matches(m, id)).length}`}
              </GhostButton>
            ))}
          </div>
        </div>
        {error && <p role="alert" className="text-[13px] text-warn">{error}</p>}
        {loading && <p role="status" className="text-[13px] text-dim">Cargando módulos…</p>}
        {!loading && !shown.length && <p role="status" className="py-10 text-center text-[13px] text-dim">Ningún módulo coincide con lo que buscas.</p>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-3">
          {shown.map((m) => (
            <StoreCard key={m.id} {...props(m)} onOpen={() => show(m.id)} />
          ))}
        </div>
      </div>
    </section>
  );
}
