// Mentor — Ejecución: la SESIÓN de estudio de un área. Un Pomodoro (foco y descanso) y el registro de horas del área: lo que se hizo hoy (solo tiempo REAL registrado, nunca lo previsto), la semana, y cada bloque guardado (con «Detener y guardar», o a mano). El reloj es global (`store/pomodoro.ts`): no se pierde al
// cambiar de pestaña. `PomodoroTicker` va montado una vez en la vista de ejecución y guarda el foco cuando termina aunque no se esté mirando.

import { Pause, Play, SkipForward, Square, Timer, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/bridge";
import { useModuleVisible } from "../ModuleHost";
import { BREAK_CHOICES, clock, FOCUS_CHOICES, focusDoneMinutes, inferWork, phaseOver, remainingMs, type AssignedTopic } from "../../lib/pomodoro";
import { localDay, minutesBetween, minutesOn, minutesText, type Assessment, type TimeEntry, type WorkKind, WORK_LABEL } from "../../lib/timeLog";
import { WorkPicker } from "./WorkPicker";
import { usePomodoro } from "../../store/pomodoro";
import { useApp } from "../../store/app";
import { GhostButton, PrimaryButton } from "../common/forms";
import { cn } from "../ui";
import { AssignPanel } from "./AssignPanel";
import { LoggedTime } from "./LoggedTime";
import { ProgressBar } from "./parts";

type TimeLogSnap = { entries: TimeEntry[]; assessments: Assessment[] };
let timeLogCache: { planId: string; version: number; getFn: typeof api.mentorTimeLogGet; snap: TimeLogSnap } | null = null;
let timeLogInflight: { key: string; promise: Promise<TimeLogSnap> } | null = null;

function fetchTimeLog(planId: string, version: number): Promise<TimeLogSnap> {
  const getFn = api.mentorTimeLogGet;
  if (timeLogCache && timeLogCache.planId === planId && timeLogCache.version === version && timeLogCache.getFn === getFn) {
    return Promise.resolve(timeLogCache.snap);
  }
  const key = `${planId}:${version}`;
  if (timeLogInflight && timeLogInflight.key === key && timeLogCache?.getFn === getFn) return timeLogInflight.promise;
  const promise = getFn(planId)
    .then((r): TimeLogSnap => {
      const snap: TimeLogSnap = {
        entries: Array.isArray(r?.entries) ? r.entries : [],
        assessments: Array.isArray(r?.assessments) ? r.assessments : [],
      };
      timeLogCache = { planId, version, getFn, snap };
      return snap;
    })
    .catch((): TimeLogSnap => ({ entries: [], assessments: [] }))
    .finally(() => {
      if (timeLogInflight?.key === key) timeLogInflight = null;
    });
  timeLogInflight = { key, promise };
  return promise;
}

/** Las entradas del registro de horas del plan; compartidas y cacheadas por (planId, logVersion) entre PlanRun, RunArea y AreaSession. */
export function useTimeLog(planId: string) {
  const version = usePomodoro((s) => s.logVersion);
  const hit = timeLogCache && timeLogCache.planId === planId && timeLogCache.version === version && timeLogCache.getFn === api.mentorTimeLogGet ? timeLogCache.snap : null;
  const [entries, setEntries] = useState<TimeEntry[]>(() => hit?.entries ?? []);
  const [assessments, setAssessments] = useState<Assessment[]>(() => hit?.assessments ?? []);
  useEffect(() => {
    let alive = true;
    void fetchTimeLog(planId, version).then((snap) => {
      if (!alive) return;
      setEntries(snap.entries);
      setAssessments(snap.assessments);
    });
    return () => {
      alive = false;
    };
  }, [planId, version]);
  return { entries, setEntries, assessments };
}

const beep = (): void => {
  try {
    const Ctx = (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    try {
      const osc = ctx.createOscillator();
      osc.connect(ctx.destination);
      osc.frequency.value = 880;
      osc.onended = () => {
        void ctx.close().catch(() => {});
      };
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } catch (err) {
      void ctx.close().catch(() => {});
      throw err;
    }
  } catch {
    /* sin sonido: el aviso visual basta */
  }
};

/** Guarda un bloque de foco en el registro y avisa a los paneles. */
export async function logFocus(planId: string, areaKey: string, minutes: number, note = "", kind: "pomodoro" | "manual" = "pomodoro", extra: { work?: WorkKind | null; topics?: ReadonlyArray<{ folder: string }> } = {}): Promise<void> {
  if (minutes < 1) return;
  const folders = (extra.topics ?? []).filter((t) => !t.folder.startsWith("manual:")).map((t) => t.folder);
  await api.mentorTimeLogAdd({ id: planId, areaKey, date: localDay(), minutes, kind, ...(note ? { note } : {}), ...(extra.work ? { work: extra.work } : {}), ...(folders.length ? { topics: folders } : {}) });
  usePomodoro.getState().bump();
}

/** La nota del bloque con los temas que se le asignaron: «[4.2 HTTP, 4.3 REST]». */
export const topicsNote = (topics: ReadonlyArray<{ title: string }>): string => (topics.length ? `[${topics.map((t) => t.title).join(", ")}]` : "");

/** Vigila el reloj: al acabar un foco guarda el bloque entero y pasa al descanso; al acabar el descanso vuelve a reposo. UNA sola vez en toda la app (`App.tsx`). */
export function PomodoroTicker() {
  const toast = useApp((s) => s.toast);
  const phase = usePomodoro((s) => s.p.phase);
  const running = usePomodoro((s) => s.p.running);
  useEffect(() => {
    if (phase === "idle" || !running) return;
    const t = setInterval(() => {
      const st = usePomodoro.getState();
      if (!phaseOver(st.p, Date.now())) return;
      const was = st.p.phase;
      const note = topicsNote(st.p.assignedTopics);
      const r = st.next();
      beep();
      if (was === "focus") {
        void logFocus(r.planId, r.areaKey, r.minutes, note, "pomodoro", { work: r.work, topics: r.topics })
          .then(() => toast("info", `Foco terminado: ${r.minutes} min guardados. Toca descansar.`))
          .catch((e: Error) => toast("error", `No se pudo guardar el bloque: ${e.message}`));
      } else toast("info", "Descanso terminado. ¿Otro bloque de foco?");
    }, 500);
    return () => clearInterval(t);
  }, [phase, running, toast]);
  return null;
}

const chipBtn = (on: boolean): string => cn("min-h-8 rounded-md border px-2.5 text-[13px]", on ? "border-accent bg-accent-soft text-accent-text" : "border-line text-dim hover:bg-hover");

export function AreaSession({ planId, areaKey, areaName, date, colour, currentTopic, suggestions, todayTopics, defaultWork }: { /** tipo de trabajo que se preselecciona al empezar desde aquí (si no, se deduce de lo asignado) */ defaultWork?: WorkKind; planId: string; areaKey: string; areaName: string; date: string; /** ya no se usa: el tiempo previsto no se presenta como estudiado */ plannedMinutes?: number; colour: string; /** el tema de hoy que toca ahora, bajo el título */ currentTopic?: string; /** proyectos u otras piezas que se asignan al bloque con un clic */ suggestions?: AssignedTopic[]; /** los temas de hoy del área, para asignarlos todos */ todayTopics?: AssignedTopic[] }) {
  const toast = useApp((s) => s.toast);
  const p = usePomodoro((s) => s.p);
  const { start, pause, resume, next, setDurations, setMode } = usePomodoro.getState();
  const { entries } = useTimeLog(planId);
  const [customMin, setCustomMin] = useState(String(p.focusMin));
  const [tab, setTab] = useState<"foco" | "horas">("foco");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [min, setMin] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const visible = useModuleVisible();
  const mine = p.phase !== "idle" && p.planId === planId && p.areaKey === areaKey;
  const other = p.phase !== "idle" && !mine;
  useEffect(() => {
    if (!visible || p.phase === "idle" || !p.running) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [visible, p.phase, p.running]);

  const left = mine ? remainingMs(p, now) : p.focusMin * 60_000;
  const total = (p.phase === "break" ? p.breakMin : p.focusMin) * 60_000;
  const pct = mine && total ? Math.round(((total - left) / total) * 100) : 0;
  const { today, week, todays } = useMemo(() => {
    const todayMin = minutesOn(entries, date, areaKey);
    const d = new Date(`${date}T12:00:00`);
    const monday = new Date(d);
    monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    const weekMin = minutesBetween(entries, localDay(monday), localDay(sunday), areaKey);
    const list = entries.filter((e) => e.date === date && e.areaKey === areaKey).sort((a, b) => b.at.localeCompare(a.at));
    return { today: todayMin, week: weekMin, todays: list };
  }, [entries, date, areaKey]);

  const stop = useCallback(async () => {
    const mins = focusDoneMinutes(usePomodoro.getState().p, Date.now());
    const assignedNote = topicsNote(usePomodoro.getState().p.assignedTopics);
    const r = next(true);
    if (mins < 1) {
      toast("info", "Detenido: no llegó a 1 minuto, no se guardó nada.");
      return;
    }
    try {
      await logFocus(r.planId, r.areaKey, mins, assignedNote, "pomodoro", { work: r.work, topics: r.topics });
      toast("info", `${mins} min guardados en el registro de ${areaName}.`);
    } catch (e) {
      toast("error", (e as Error).message);
    }
  }, [next, toast, areaName]);
  const addManual = async (): Promise<void> => {
    const n = Math.round(Number(min));
    if (!Number.isFinite(n) || n < 1 || n > 720) {
      toast("error", "Pon entre 1 y 720 minutos.");
      return;
    }
    setBusy(true);
    try {
      await logFocus(planId, areaKey, n, note.trim(), "manual");
      setMin("");
      setNote("");
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  /** Una sesión hecha SIN Pomodoro también se registra con el formulario (qué aprendí, dudas, errores…) y suma sus horas. */
  const registerSession = (): void => {
    const n = Math.round(Number(min));
    if (!Number.isFinite(n) || n < 1 || n > 720) {
      toast("error", "Pon los minutos de la sesión (entre 1 y 720) para registrarla.");
      return;
    }
    const at = Date.now();
    usePomodoro.getState().requestAssessment({ planId, areaKey, minutes: n, topics: usePomodoro.getState().p.assignedTopics, finishedAt: at, startedAt: at - n * 60_000, mode: "manual", work: usePomodoro.getState().p.work ?? inferWork(usePomodoro.getState().p.assignedTopics) ?? defaultWork ?? null });
    setMin("");
    setNote("");
  };
  const remove = async (id: string): Promise<void> => {
    try {
      await api.mentorTimeLogDelete(planId, id);
      usePomodoro.getState().bump();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  const phaseLabel = mine
    ? p.phase === "focus"
      ? p.mode === "stopwatch" ? (p.running ? "Cronómetro" : "Cronómetro en pausa") : p.running ? "Foco" : "Foco en pausa"
      : p.running ? "Descanso" : "Descanso en pausa"
    : p.mode === "stopwatch" ? "Cronómetro" : "Pomodoro";
  const summary = p.mode === "stopwatch" ? "Cronómetro libre: corre hasta que lo detengas" : `${p.focusMin} min de foco · ${p.breakMin} min de descanso`;
  const input = "min-h-10 w-full rounded-lg border border-line bg-surface px-3 text-[14px] text-text outline-none focus:border-accent";

  return (
    <section aria-label={`Sesión de ${areaName}`} data-testid="area-session" className="overflow-hidden rounded-2xl border border-line bg-card">
      <header className="flex items-center gap-3 px-5 pt-5">
        <span aria-hidden className="grid h-10 w-10 flex-none place-items-center rounded-xl" style={{ background: `${colour}22`, color: colour }}><Timer size={19} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[17px] font-bold leading-tight">Sesión de {areaName}</h3>
          {currentTopic && <p className="truncate text-[13.5px] text-dim" data-testid="session-current">{currentTopic}</p>}
        </div>
        {mine && p.running && <span className="flex-none rounded-full border px-2.5 py-0.5 text-[12.5px] font-semibold" style={{ color: colour, borderColor: `${colour}66` }} data-testid="session-live">En curso</span>}
      </header>

      <div role="tablist" aria-label="Qué ver de la sesión" className="mx-5 mt-4 grid grid-cols-2 gap-1 rounded-xl bg-surface p-1 text-[14px]">
        {([["foco", "Foco"], ["horas", `Horas · ${minutesText(today)}`]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            data-testid={`session-tab-${id}`}
            className={cn("min-h-9 rounded-lg px-3 font-medium transition-colors", tab === id ? "bg-accent-soft text-accent-text ring-1 ring-accent/40" : "text-dim hover:text-text")}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "foco" ? (
        <div className="space-y-6 px-5 pb-5 pt-6" data-testid="pomodoro">
          {/* El reloj */}
          <div className="text-center">
            <p className="text-[13px] font-medium text-dim" data-testid="pomodoro-phase">{phaseLabel}</p>
            <p className="my-1.5 font-mono text-[56px] font-bold leading-none tabular-nums" data-testid="pomodoro-clock" aria-live="off">{clock(left)}</p>
            {p.mode === "timer" && <div className="mx-auto mt-3 max-w-[16rem]"><ProgressBar pct={pct} label="Avance de la fase" /></div>}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {!mine && (
              <PrimaryButton large disabled={other || !!p.pendingAssessment} onClick={() => start(planId, areaKey, p.work ?? inferWork(p.assignedTopics) ?? defaultWork ?? null)} className="w-full" data-testid="pomodoro-start">
                <Play size={16} aria-hidden /> {p.mode === "stopwatch" ? "Iniciar cronómetro" : "Empezar foco"}
              </PrimaryButton>
            )}
            {mine && p.running && <GhostButton large onClick={() => pause()} data-testid="pomodoro-pause"><Pause size={16} aria-hidden /> Pausar</GhostButton>}
            {mine && !p.running && <PrimaryButton large onClick={() => resume()} data-testid="pomodoro-resume"><Play size={16} aria-hidden /> Reanudar</PrimaryButton>}
            {mine && p.phase === "focus" && <GhostButton large onClick={() => void stop()} data-testid="pomodoro-stop"><Square size={16} aria-hidden /> Detener y guardar</GhostButton>}
            {mine && p.phase === "break" && <GhostButton large onClick={() => next(true)} data-testid="pomodoro-skip"><SkipForward size={16} aria-hidden /> Saltar descanso</GhostButton>}
          </div>
          {p.pendingAssessment && <p className="text-center text-[13.5px] font-medium text-warn">Completa el registro de la sesión anterior para empezar otro bloque.</p>}
          {other && <p className="text-center text-[13.5px] text-warn" data-testid="pomodoro-busy">Ya hay un Pomodoro en marcha en otra área; termínalo o detenlo primero.</p>}

          {/* Ajustes: una línea; el detalle solo si se pide */}
          {p.phase === "idle" && (
            <div>
              <div className="flex items-center justify-between gap-3 text-[13.5px]">
                <span className="text-dim" data-testid="session-summary">{summary}</span>
                <button type="button" onClick={() => setSettingsOpen((v) => !v)} aria-expanded={settingsOpen} className="flex-none text-accent-text hover:underline" data-testid="session-settings-toggle">{settingsOpen ? "Listo" : "Ajustar"}</button>
              </div>
              {settingsOpen && (
                <div className="mt-3 space-y-3 rounded-xl bg-surface p-3.5 text-[13.5px]" data-testid="session-settings">
                  <div className="flex items-center gap-3">
                    <span className="w-16 flex-none text-dim">Tipo</span>
                    <div className="inline-flex rounded-lg border border-line p-0.5">
                      {([["timer", "Temporizador"], ["stopwatch", "Cronómetro"]] as const).map(([m, label]) => (
                        <button key={m} type="button" aria-pressed={p.mode === m} onClick={() => setMode(m)} className={cn("min-h-8 rounded-md px-3 font-medium", p.mode === m ? "bg-accent text-white" : "text-dim hover:text-text")}>{label}</button>
                      ))}
                    </div>
                  </div>
                  {p.mode === "timer" && (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="w-16 flex-none text-dim">Foco</span>
                        {FOCUS_CHOICES.map((f) => (
                          <button key={f} type="button" aria-pressed={p.focusMin === f} onClick={() => { setDurations(f, p.breakMin); setCustomMin(String(f)); }} className={chipBtn(p.focusMin === f)}>{f}m</button>
                        ))}
                        <input
                          type="number"
                          min={1}
                          max={360}
                          value={customMin}
                          aria-label="Minutos de foco personalizados"
                          onChange={(e) => {
                            setCustomMin(e.target.value);
                            const val = parseInt(e.target.value, 10);
                            if (val > 0) setDurations(val, p.breakMin);
                          }}
                          className="min-h-8 w-14 rounded-md border border-line bg-card px-1.5 text-center font-mono text-[13px] text-text"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="w-16 flex-none text-dim">Descanso</span>
                        {BREAK_CHOICES.map((b) => (
                          <button key={b} type="button" aria-pressed={p.breakMin === b} onClick={() => setDurations(p.focusMin, b)} className={chipBtn(p.breakMin === b)}>{b}m</button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Qué tipo de trabajo es: Teoría / Práctica / Proyecto / Repaso */}
          {(p.phase === "idle" || mine) && <WorkPicker value={p.work ?? (p.phase === "idle" ? inferWork(p.assignedTopics) ?? defaultWork ?? null : null)} onChange={(w) => usePomodoro.getState().setWork(w)} disabled={p.phase !== "idle"} />}

          {/* Qué se trabaja en el bloque */}
          <div className="border-t border-line pt-5">
            <AssignPanel suggestions={suggestions} todayTopics={todayTopics} />
          </div>
        </div>
      ) : (
        <div className="space-y-6 px-5 pb-5 pt-6" data-testid="timelog">
          <div>
            <p className="text-[13px] text-dim">Hoy en {areaName}</p>
            <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2" data-testid="timelog-today">
              <strong className="text-[28px] font-bold leading-tight">{minutesText(today)}</strong>
            </p>
            <LoggedTime entries={entries} areaKey={areaKey} from={date} to={date} className="mt-1.5 text-[13px] text-dim" />
            <p className="mt-2.5 text-[13.5px] text-dim" data-testid="timelog-week">Esta semana: <strong className="text-text">{minutesText(week)}</strong></p>
          </div>

          {todays.length > 0 && (
            <div>
              <h4 className="mb-2 text-[13px] font-semibold text-text">Bloques de hoy</h4>
              <ul className="space-y-1.5" aria-label="Bloques de hoy">
                {todays.map((e) => (
                  <li key={e.id} className="flex items-center gap-2.5 rounded-lg bg-surface px-3 py-2 text-[13.5px]" data-testid="timelog-entry">
                    <span className="font-semibold tabular-nums">{minutesText(e.minutes)}</span>
                    <span className="text-faint">{e.kind === "pomodoro" ? "Pomodoro" : "A mano"}{e.work ? ` · ${WORK_LABEL[e.work]}` : ""}</span>
                    <span className="min-w-0 flex-1 truncate text-dim">{e.note ?? ""}</span>
                    <button type="button" onClick={() => void remove(e.id)} aria-label={`Quitar el bloque de ${minutesText(e.minutes)}`} className="grid h-8 w-8 flex-none place-items-center rounded-md text-faint hover:bg-hover hover:text-danger"><Trash2 size={14} aria-hidden /></button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <form className="space-y-3 border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); void addManual(); }}>
            <h4 className="text-[13px] font-semibold text-text">Añadir tiempo a mano</h4>
            <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3">
              <label className="text-[12.5px] text-dim">
                Minutos
                <input type="number" min={1} max={720} value={min} onChange={(e) => setMin(e.target.value)} className={cn(input, "mt-1")} data-testid="timelog-minutes" />
              </label>
              <label className="text-[12.5px] text-dim">
                Nota (opcional)
                <input type="text" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className={cn(input, "mt-1")} data-testid="timelog-note" />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <GhostButton large disabled={busy} onClick={() => void addManual()} data-testid="timelog-add">Añadir bloque</GhostButton>
              <GhostButton large onClick={registerSession} title="Registra una sesión que hiciste sin Pomodoro: suma sus horas y abre el formulario de la sesión" data-testid="timelog-register">Registrar sesión</GhostButton>
            </div>
            <p className="text-[12.5px] text-faint">«Registrar sesión» abre el formulario completo (qué aprendiste, dudas, errores) y suma las horas.</p>
          </form>
        </div>
      )}
    </section>
  );
}
