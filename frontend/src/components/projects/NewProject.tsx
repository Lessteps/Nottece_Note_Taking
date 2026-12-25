// A new project, in two moments: what is going to be started, and how it is called while its board takes shape beside it.

import { ArrowLeft, ListChecks, Sparkles, Zap } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { ink } from "../../lib/ink";
import { PROJECT_KINDS, type ProjectKind, projectKind, stepDates } from "../../lib/projectKinds";
import { renameRules, ruleProblem, ruleText } from "../../lib/projectRules";
import { groupWords, SOFTWARE, typeIcon, typeName } from "../../lib/projectSoftware";
import { shortDate, todayIso } from "../../lib/tasks";
import { useApp } from "../../store/app";
import { useProjects } from "../../store/projects";
import { ColourRow, Field, GhostButton, input, inputBase, Modal, PrimaryButton } from "../common/forms";
import { cn } from "../ui";
import { type Col, flowOf, FlowSettings } from "./FlowSettings";

const tint = (colour: string, amount: number): string => `color-mix(in srgb, ${colour} ${amount}%, transparent)`;
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/** How many tasks are shown: enough to get the idea, without pushing out of sight what the template brings. */
const SHOWN = 3;
/** An epic holds tasks and is not a card of the board; a submeta with tasks is not either. */
const isGroup = (kind: ProjectKind, n: number): boolean => kind.tasks.some((t) => t.within === n);

/** Every template, to choose what is going to be started. */
export function KindGallery({ onPick }: { onPick: (id: string) => void }) {
  return (
    <div role="group" aria-label="Plantillas" className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
      {PROJECT_KINDS.map((k) => {
        const colour = k.colour || "#8b8b96";
        const brings = [k.tasks.length && plural(k.tasks.length, "tarea", "tareas"), k.types.length && plural(k.types.length, "tipo propio", "tipos propios"), k.rules.length && plural(k.rules.length, "regla", "reglas")].filter(Boolean);
        return (
          <button key={k.id} type="button" onClick={() => onPick(k.id)}
            className="group flex flex-col overflow-hidden rounded-xl border border-line bg-card text-left transition hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lg focus-visible:border-accent">
            <span aria-hidden className="flex h-[74px] w-full items-end gap-1.5 px-3 pt-3" style={{ background: `linear-gradient(135deg, ${tint(colour, 30)}, ${tint(colour, 6)})` }}>
              {k.columns.map((c, i) => (
                <span key={c} className="flex h-full min-w-0 flex-1 flex-col gap-1 rounded-t-md bg-card/70 px-1 pt-1.5">
                  <span className="h-1 w-3/4 rounded-full" style={{ background: tint(colour, 35 + (65 * (i + 1)) / k.columns.length) }} />
                  {Array.from({ length: k.tasks.length ? Math.max(1, 3 - i) : 0 }, (_, n) => <span key={n} className="h-2.5 rounded-sm border border-line bg-card" />)}
                </span>
              ))}
            </span>
            <span className="flex flex-1 flex-col p-3">
              <span className="text-[14px] font-semibold text-text">{k.icons[0] || "✨"} {k.name}</span>
              <span className="mt-1 text-[12px] leading-snug text-dim">{k.hint}</span>
              <span className="mt-auto pt-2.5 text-[11px] text-faint">{brings.join(" · ") || plural(k.columns.length, "columna", "columnas")}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Brings({ icon, label, checked, onChange, children }: { icon: ReactNode; label: string; checked: boolean; onChange: (on: boolean) => void; children?: ReactNode }) {
  return (
    <div className={cn("rounded-lg border border-line bg-surface px-3 py-2", !checked && "opacity-60")}>
      <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-text">
        <input type="checkbox" className="accent-[var(--nv-accent)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        {label}
        <span className="ml-auto text-faint">{icon}</span>
      </label>
      {checked && children && <div className="mt-1.5 pl-[21px] text-[12px] leading-relaxed text-dim">{children}</div>}
    </div>
  );
}

const EMPTY = { name: "", goal: "", icon: "", colour: "", status: "", area: "", start: "", deadline: "", in_calendar: false, kind: "" };

export function NewProjectWizard() {
  const editing = useProjects((s) => s.editing);
  const startKind = useProjects((s) => s.startKind);
  const setEditing = useProjects((s) => s.setEditing);
  const meta = useProjects((s) => s.meta);
  const areas = useProjects((s) => s.areas);
  const cards = useProjects((s) => s.cards);
  const toast = useApp((s) => s.toast);
  const [kindId, setKindId] = useState("");
  const [picking, setPicking] = useState(true);
  const [f, setF] = useState(EMPTY);
  const [cols, setCols] = useState<Col[]>([]);
  const [done, setDone] = useState("");
  const [weeks, setWeeks] = useState(0);
  const [bring, setBring] = useState({ tasks: true, own: true, rules: true });
  const [busy, setBusy] = useState(false);

  const colourOf = (k?: ProjectKind): string => k?.colour || meta?.palette[cards.length % (meta.palette.length || 1)] || "#2383e2";
  const pick = (id: string) => {
    const [from, to] = [projectKind(kindId), projectKind(id)!];
    setPicking(false);
    // The same one again: what was changed in it stays.
    if (from === to) return;
    setKindId(id);
    setCols(to.columns.map((name) => ({ name, was: name })));
    setDone(to.columns.at(-1)!);
    setWeeks(to.cycleWeeks);
    setBring({ tasks: true, own: true, rules: true });
    setF((x) => ({
      ...x, kind: to.mode ?? "",
      icon: !from || x.icon === from.icons[0] ? to.icons[0]! : x.icon,
      colour: !from || x.colour === colourOf(from) ? colourOf(to) : x.colour,
    }));
  };

  useEffect(() => {
    if (editing !== "") return;
    setF({ ...EMPTY, status: meta?.statuses[0] ?? "Planeado", start: todayIso() });
    setKindId("");
    setPicking(true);
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  useEffect(() => {
    if (editing === "" && projectKind(startKind)) pick(startKind);
    // After the one above has emptied it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, startKind]);

  if (editing !== "") return null;
  const kind = projectKind(kindId);
  if (picking || !kind) {
    return (
      <Modal title="Nuevo proyecto" onClose={() => setEditing(null)} width={960}>
        <div className="pb-1">
          <h2 className="text-[19px] font-semibold text-text">¿Qué vas a empezar?</h2>
          <p className="mt-0.5 text-[12.5px] text-dim">Cada plantilla arma el proyecto para esa forma de trabajar. Todo se puede cambiar después.</p>
        </div>
        <KindGallery onPick={pick} />
      </Modal>
    );
  }

  const set = (patch: Partial<typeof EMPTY>) => setF((x) => ({ ...x, ...patch }));
  const { renames, ...flow } = flowOf(cols, done);
  const types = bring.own ? kind.types : [];
  const fields = bring.own ? kind.fields : [];
  const world = { columns: flow.columns, types: [...(meta?.types ?? []), "Error", ...types.map((t) => t.name)], people: [] };
  // The ones that name a column that was taken away, or a type that is not brought, would not work.
  const rules = bring.rules ? renameRules(kind.rules, { columns: renames }).filter((r) => !ruleProblem(r, world)) : [];
  const tasks = bring.tasks ? kind.tasks : [];
  const dates = stepDates(kind, f.deadline, todayIso());
  const group = groupWords(f);
  const daysLeft = f.deadline ? Math.round((Date.parse(f.deadline) - Date.parse(todayIso())) / 86_400_000) : null;

  const save = async () => {
    if (busy) return;
    setBusy(true);
    const { goal, ...own } = f;
    try {
      const p = await api.projectsCreate({
        ...own, ...flow, description: goal.trim(), start: f.start || null, deadline: f.deadline || null,
        template: kind.id, with_tasks: tasks.length > 0, cycle_weeks: weeks, types, fields, rules,
      });
      setEditing(null);
      await useProjects.getState().loadAll();
      await useProjects.getState().open(p.id);
    } catch (e) {
      toast("error", (e as Error).message);
    }
    setBusy(false);
  };

  return (
    <Modal title="Nuevo proyecto" onClose={() => setEditing(null)} width={1060}
      footer={<><GhostButton onClick={() => setPicking(true)}><ArrowLeft size={13} /> Cambiar plantilla</GhostButton><span className="flex-1" />
        <GhostButton onClick={() => setEditing(null)}>Cancelar</GhostButton>
        <PrimaryButton disabled={busy} onClick={() => void save()}>Crear proyecto</PrimaryButton></>}>
      <div className="grid gap-5 md:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <div className="space-y-3.5">
          <Field label="Nombre">
            <input className={cn(input, "text-[15px] font-semibold")} autoFocus value={f.name} onChange={(e) => set({ name: e.target.value })}
              onKeyDown={(e) => e.key === "Enter" && void save()} placeholder={`p. ej. ${kind.example[0]}`} />
          </Field>
          <Field label="¿Qué quieres lograr?">
            <textarea rows={2} className={cn(input, "resize-y")} value={f.goal} onChange={(e) => set({ goal: e.target.value })} placeholder={kind.example[1]} />
          </Field>
          <div>
            <Field label="Icono"><span /></Field>
            <div className="flex flex-wrap items-center gap-1">
              {kind.icons.map((i) => (
                <button key={i || "none"} type="button" aria-label={i ? `Icono ${i}` : "Sin icono"} aria-pressed={f.icon === i} onClick={() => set({ icon: i })}
                  className={cn("grid h-8 w-8 place-items-center rounded-lg border text-[16px]", f.icon === i ? "border-accent bg-accent-soft" : "border-transparent hover:bg-hover")}>
                  {i || <span className="h-2.5 w-2.5 rounded-full" style={{ background: f.colour }} />}
                </button>
              ))}
              <input className={cn(inputBase, "w-14 px-1 text-center")} aria-label="Otro icono" placeholder="Otro" value={kind.icons.includes(f.icon) ? "" : f.icon} onChange={(e) => set({ icon: e.target.value })} />
            </div>
          </div>
          <div>
            <Field label="Color"><span /></Field>
            <ColourRow colours={meta?.palette ?? []} value={f.colour} onChange={(colour) => set({ colour })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={kind.id === "evento" ? "Día del evento" : "Entrega"}><input type="date" className={input} value={f.deadline} onChange={(e) => set({ deadline: e.target.value })} /></Field>
            <Field label="Ciclos de trabajo">
              <select className={input} value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
                <option value={0}>Sin ciclos</option>
                <option value={1}>De 1 semana</option>
                <option value={2}>De 2 semanas</option>
                <option value={4}>De 4 semanas</option>
              </select>
            </Field>
          </div>
          <details className="rounded-lg border border-line px-3 py-2">
            <summary className="cursor-pointer text-[12.5px] text-dim">Columnas y más opciones</summary>
            <div className="mt-3 space-y-3">
              <FlowSettings cols={cols} done={done} software={f.kind === SOFTWARE} onCols={setCols} onDone={setDone} />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Estado">
                  <select className={input} value={f.status} onChange={(e) => set({ status: e.target.value })}>
                    {meta?.statuses.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </Field>
                <Field label="Área">
                  <select className={input} value={f.area} onChange={(e) => set({ area: e.target.value })}>
                    <option value="">Sin área</option>
                    {areas.map((a) => <option key={a.id} value={a.id}>{a.icon} {a.name}</option>)}
                  </select>
                </Field>
                <Field label="Inicio"><input type="date" className={input} value={f.start} onChange={(e) => set({ start: e.target.value })} /></Field>
              </div>
              <label className="flex items-center gap-2 text-[12.5px] text-dim">
                <input type="checkbox" className="accent-[var(--nv-accent)]" checked={f.in_calendar} onChange={(e) => set({ in_calendar: e.target.checked })} />
                Mostrar sus tareas con fecha en el calendario general
              </label>
              <label className="flex items-center gap-2 text-[12.5px] text-dim">
                <input type="checkbox" className="accent-[var(--nv-accent)]" checked={f.kind === SOFTWARE} onChange={(e) => set({ kind: e.target.checked ? SOFTWARE : "" })} />
                Proyecto de software: épicas, historias, puntos y errores con gravedad
              </label>
            </div>
          </details>
        </div>

        <div className="min-w-0 space-y-3">
          <section aria-label="Así va a quedar" className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className="flex items-center gap-3 px-4 py-3.5" style={{ background: `linear-gradient(120deg, ${tint(f.colour, 34)}, ${tint(f.colour, 8)})` }}>
              <span className="grid h-11 w-11 flex-none place-items-center rounded-xl border border-line bg-card text-[22px]">
                {f.icon || <span className="h-3 w-3 rounded-full" style={{ background: f.colour }} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[16px] font-semibold text-text">{f.name.trim() || "Nuevo proyecto"}</div>
                <div className="truncate text-[12px] text-text/80">{f.goal.trim() || kind.hint}</div>
              </div>
              <div className="flex-none text-right text-[11.5px] leading-snug text-text/80">
                {daysLeft !== null && <div>{daysLeft < 0 ? "La fecha ya pasó" : daysLeft === 0 ? "Es hoy" : daysLeft === 1 ? "Falta 1 día" : `Faltan ${daysLeft} días`}</div>}
                {weeks > 0 && <div>Ciclos de {plural(weeks, "semana", "semanas")}</div>}
              </div>
            </div>
            <div className="flex gap-2 overflow-x-auto p-3">
              {flow.columns.map((c, n) => {
                const here = n === 0 ? tasks.map((t, i) => ({ ...t, due: dates[i]! })).filter((_, i) => !isGroup(kind, i)) : [];
                return (
                  <div key={`${n} ${c}`} className="min-w-[96px] flex-1">
                    <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-dim">
                      <span className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: c === flow.done_column ? "var(--color-mint)" : f.colour }} />
                      <span className="truncate" title={c}>{c}</span>
                      {here.length > 0 && <span className="ml-auto font-normal text-faint">{here.length}</span>}
                    </div>
                    <div className="space-y-1.5">
                      {here.slice(0, SHOWN).map((t) => (
                        <div key={t.title} className="rounded-md border border-line bg-card px-2 py-1.5 text-[11.5px] leading-snug text-text">
                          {t.title}
                          <div className="mt-1 flex flex-wrap gap-x-1.5 text-[10.5px] text-dim">
                            {t.type && world.types.includes(t.type) && <span>{typeIcon(t.type, meta, { types })} {typeName(t.type, f)}</span>}
                            {t.due && <span>📅 {shortDate(t.due)}</span>}
                          </div>
                        </div>
                      ))}
                      {here.length > SHOWN && <div className="px-1 text-[11px] text-dim">y {here.length - SHOWN} más</div>}
                      {!here.length && <div className="h-14 rounded-md border border-dashed border-line" />}
                    </div>
                  </div>
                );
              })}
            </div>
            {tasks.some((_, i) => isGroup(kind, i)) && (
              <p className="border-t border-line px-3 py-2 text-[11.5px] text-dim">
                {tasks.filter((_, i) => isGroup(kind, i)).map((t) => `La ${group.one} «${t.title}» reúne estas tareas.`).join(" ")}
              </p>
            )}
          </section>

          {kind.tasks.length > 0 && (
            <div className="space-y-2">
              <Brings icon={<ListChecks size={14} />} label={`Empezar con ${kind.tasks.length} tareas de ejemplo`} checked={bring.tasks} onChange={(on) => setBring({ ...bring, tasks: on })}>
                {f.deadline ? "Cada una con su fecha, contando hacia atrás desde la entrega." : "Pon la fecha de entrega y cada una recibe la suya."}
              </Brings>
              <Brings icon={<Sparkles size={14} />} label="Tipos y campos para este trabajo" checked={bring.own} onChange={(on) => setBring({ ...bring, own: on })}>
                <span className="flex flex-wrap gap-1.5">
                  {kind.types.map((t) => <span key={t.name} className="rounded-md px-1.5 py-0.5 font-medium" style={{ background: tint(t.colour, 16), color: ink(t.colour) }}>{t.icon} {t.name}</span>)}
                  {kind.fields.map((x) => <span key={x.name} title={x.options.join(", ") || undefined} className="rounded-md border border-line px-1.5 py-0.5">{x.name}</span>)}
                </span>
              </Brings>
              <Brings icon={<Zap size={14} />} label="Reglas automáticas" checked={bring.rules} onChange={(on) => setBring({ ...bring, rules: on })}>
                <ul className="list-disc space-y-0.5 pl-4">{rules.map((r, i) => <li key={i}>{ruleText(r, group.one)}.</li>)}</ul>
              </Brings>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
