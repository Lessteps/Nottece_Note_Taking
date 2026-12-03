// Pomodoro fuera del Mentor: desde la barra superior se puede EMPEZAR un bloque de estudio (temporizador o cronómetro) en cualquier momento, elegir
// el área del plan activo (o una sesión libre) y asignarle los temas que se van a trabajar. Lo que se estudia queda en el registro de horas del plan.

import { Play, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/bridge";
import { BREAK_CHOICES, FOCUS_CHOICES, assignedAreaKey, inferWork } from "../lib/pomodoro";
import { useApp } from "../store/app";
import { useMentor } from "../store/mentor";
import { usePomodoro } from "../store/pomodoro";
import { AssignPanel } from "./mentor/AssignPanel";
import { WorkPicker } from "./mentor/WorkPicker";
import { cn } from "./ui";

/** La clave del área de las sesiones sin área. */
export const FREE_AREA = "libre";
export const BASES_AREA = "bases";

interface PlanTopic { folder: string; title: string; week: number; area: string }
interface PlanAreaOpt { key: string; name: string; topics: PlanTopic[] }
interface ActivePlan { id: string; name: string; areas: PlanAreaOpt[] }

let cachedActivePlan: { id: string; version: number; getFn: typeof api.mentorPlanGet; plan: ActivePlan } | null = null;
export function clearActivePlanCache(): void {
  cachedActivePlan = null;
}

/** El plan activo (el primero en curso) con sus áreas y los temas por hacer de cada una. */
export function useActivePlan(enabled: boolean): { plan: ActivePlan | null; loading: boolean } {
  const planVersion = useMentor((s) => s.planVersion);
  const [state, setState] = useState<{ plan: ActivePlan | null; loading: boolean }>(() => ({
    plan: cachedActivePlan && cachedActivePlan.version === planVersion && cachedActivePlan.getFn === api.mentorPlanGet ? cachedActivePlan.plan : null,
    loading: false,
  }));
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const hit = cachedActivePlan && cachedActivePlan.version === planVersion && cachedActivePlan.getFn === api.mentorPlanGet ? cachedActivePlan : null;
    if (!hit) setState((s) => ({ ...s, loading: true }));
    void (async () => {
      try {
        const rows = await api.mentorPlanList();
        const row = rows.find((r) => r.status === "activo" && !r.archived) ?? rows.find((r) => !r.archived);
        if (!row) {
          cachedActivePlan = null;
          return alive && setState({ plan: null, loading: false });
        }
        if (hit && hit.id === row.id) {
          if (alive) setState({ plan: hit.plan, loading: false });
          return;
        }
        const got = await api.mentorPlanGet(row.id);
        if (!alive) return;
        if (got.loading || !got.plan) return setState({ plan: null, loading: false });
        const areas: PlanAreaOpt[] = got.plan.subplans.map((s) => ({
          key: s.areaId ?? s.id,
          name: s.area,
          topics: s.topics.filter((t) => t.route !== "skipped" && !t.completedAt).map((t) => ({ folder: t.folder, title: t.title, week: t.targetWeek, area: s.area })).sort((a, b) => a.week - b.week),
        }));
        const nextPlan: ActivePlan = { id: row.id, name: row.name, areas };
        cachedActivePlan = { id: row.id, version: planVersion, getFn: api.mentorPlanGet, plan: nextPlan };
        setState({ plan: nextPlan, loading: false });
      } catch {
        if (alive) setState({ plan: null, loading: false });
      }
    })();
    return () => {
      alive = false;
    };
  }, [enabled, planVersion]);
  return state;
}

const chip = (on: boolean): string => cn("min-h-8 rounded-md border px-3 text-[13px]", on ? "border-accent bg-accent-soft text-accent-text" : "border-line text-dim hover:bg-hover");

export function PomodoroSetup() {
  const toast = useApp((s) => s.toast);
  const p = usePomodoro((s) => s.p);
  const { setMode, setDurations, assignTopic, start } = usePomodoro.getState();
  const { plan, loading } = useActivePlan(true);
  const [areaKey, setAreaKey] = useState("");
  const [query, setQuery] = useState("");

  const area = plan?.areas.find((a) => a.key === areaKey);
  const assignedSet = useMemo(() => new Set(p.assignedTopics.map((x) => x.folder)), [p.assignedTopics]);
  const options = useMemo(() => {
    if (!plan) return [];
    const pool = area ? area.topics : plan.areas.flatMap((a) => a.topics);
    const q = query.trim().toLowerCase();
    const list = q ? pool.filter((t) => t.title.toLowerCase().includes(q) || t.area.toLowerCase().includes(q)) : pool;
    return list.filter((t) => !assignedSet.has(t.folder)).slice(0, 6);
  }, [plan, area, query, assignedSet]);

  const begin = (): void => {
    if (!plan) return;
    if (p.pendingAssessment) {
      toast("info", "Completa primero el registro de la sesión anterior.");
      return;
    }
    start(plan.id, areaKey || assignedAreaKey(p.assignedTopics) || FREE_AREA, p.work ?? inferWork(p.assignedTopics));
  };

  return (
    <div className="space-y-4" data-testid="pomodoro-setup">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1 text-[13px]">
        {(["timer", "stopwatch"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={p.mode === m} onClick={() => setMode(m)} className={cn("min-h-9 rounded-lg font-medium", p.mode === m ? "bg-accent-soft text-accent-text ring-1 ring-accent/40" : "text-dim hover:text-text")}>
            {m === "timer" ? "Temporizador" : "Cronómetro"}
          </button>
        ))}
      </div>

      {p.mode === "timer" && (
        <div className="space-y-2 text-[13px] text-dim">
          <div className="flex items-center gap-2"><span className="w-16 flex-none">Foco</span>{FOCUS_CHOICES.map((f) => <button key={f} type="button" aria-pressed={p.focusMin === f} onClick={() => setDurations(f, p.breakMin)} className={chip(p.focusMin === f)}>{f}m</button>)}</div>
          <div className="flex items-center gap-2"><span className="w-16 flex-none">Descanso</span>{BREAK_CHOICES.map((b) => <button key={b} type="button" aria-pressed={p.breakMin === b} onClick={() => setDurations(p.focusMin, b)} className={chip(p.breakMin === b)}>{b}m</button>)}</div>
        </div>
      )}

      {loading && <p className="text-[13px] text-dim">Buscando tu plan…</p>}
      {!loading && !plan && <p className="rounded-lg border border-dashed border-line p-3 text-[13px] text-dim" data-testid="pomodoro-noplan">No hay un plan activo en el Mentor: crea uno para registrar las horas y asignar temas.</p>}

      {plan && (
        <>
          <label className="block text-[13px] text-dim">
            Área o ruta
            <select value={areaKey} onChange={(e) => setAreaKey(e.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-line bg-surface px-2.5 text-[14px] text-text" data-testid="pomodoro-area">
              <option value="">Sesión libre (cualquier tema)</option>
              {plan.areas.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}
              <option value={BASES_AREA}>Bases</option>
            </select>
          </label>

          <WorkPicker value={p.work ?? inferWork(p.assignedTopics)} onChange={(w) => usePomodoro.getState().setWork(w)} />

          <div className="border-t border-line pt-4">
            <AssignPanel defaultOpen>
              <div>
                <p className="mb-1.5 text-[12.5px] font-medium text-dim">Temas del plan</p>
                <label className="relative block">
                  <span className="sr-only">Buscar un tema del plan</span>
                  <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-3 text-faint" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Busca un tema…" className="block min-h-10 w-full rounded-lg border border-line bg-card pl-9 pr-3 text-[14px] text-text outline-none focus:border-accent" data-testid="pomodoro-search" />
                </label>
                {options.length > 0 && (
                  <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto" aria-label="Temas por hacer" data-testid="pomodoro-options">
                    {options.map((t) => (
                      <li key={t.folder}>
                        <button type="button" onClick={() => assignTopic({ folder: t.folder, title: t.title, kind: "topic" })} className="flex w-full items-center gap-2 rounded-lg border border-line bg-card px-3 py-2 text-left text-[13.5px] hover:border-accent" data-testid="pomodoro-option">
                          <span className="min-w-0 flex-1 truncate text-text">{t.title}</span>
                          <span className="flex-none text-[12px] text-faint">{t.area}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </AssignPanel>
          </div>

          <button type="button" onClick={begin} disabled={!!p.pendingAssessment} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 text-[14px] font-semibold text-white hover:opacity-90 disabled:opacity-50" data-testid="pomodoro-begin">
            <Play size={15} aria-hidden /> {p.mode === "stopwatch" ? "Iniciar cronómetro" : "Empezar foco"}
          </button>
        </>
      )}
    </div>
  );
}
