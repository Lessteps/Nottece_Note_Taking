import { CalendarDays, CalendarRange, ChevronDown, List, Loader2, Plus, Settings2, Sparkles, Sun, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import { KIND_FILTERS, MONTHS_ES } from "../../lib/calendar";
import { autoScheduleDailyGoals } from "../../lib/calendarAutoSchedule";
import { addDays, parseIso, weekStart } from "../../lib/habits";
import { localDateFromIso } from "../../lib/skillGymV3";
import { todayIso } from "../../lib/tasks";
import { useApp } from "../../store/app";
import { mentorPlans } from "../../store/mentor";
import { useCalendar, type CalView } from "../../store/calendar";
import { useModuleVisible } from "../ModuleHost";
import { ModuleSidebar } from "../ModuleSidebar";
import { openMenu } from "../ui";
import { AgendaView } from "./AgendaView";
import { EventEditor } from "./EventEditor";
import { IntegratedBlockModal } from "./IntegratedBlockModal";
import { MiniMonth } from "./MiniMonth";
import { MonthView } from "./MonthView";
import { RoutinesDialog } from "./RoutinesDialog";
import { TimeGrid, weekDays, ZOOM_CONFIG } from "./TimeGrid";

function title(view: CalView, day: string): string {
  const d = parseIso(day);
  if (view === "dia") return `${d.getDate()} de ${MONTHS_ES[d.getMonth()]} de ${d.getFullYear()}`;
  if (view === "semana") {
    const a = parseIso(weekStart(day));
    const b = parseIso(addDays(weekStart(day), 6));
    const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
    if (a.getMonth() === b.getMonth()) return `${cap(MONTHS_ES[a.getMonth()]!)} de ${a.getFullYear()}`;
    if (a.getFullYear() === b.getFullYear())
      return `${cap(MONTHS_ES[a.getMonth()]!.slice(0, 3))} – ${MONTHS_ES[b.getMonth()]!.slice(0, 3)} de ${b.getFullYear()}`;
    return `${cap(MONTHS_ES[a.getMonth()]!.slice(0, 3))} de ${a.getFullYear()} – ${MONTHS_ES[b.getMonth()]!.slice(0, 3)} de ${b.getFullYear()}`;
  }
  if (view === "mes") return `${MONTHS_ES[d.getMonth()]!.charAt(0).toUpperCase()}${MONTHS_ES[d.getMonth()]!.slice(1)} de ${d.getFullYear()}`;
  return "Agenda";
}

export function CalendarModule() {
  const visible = useModuleVisible();
  const view = useCalendar((s) => s.view);
  const day = useCalendar((s) => s.day);
  const setView = useCalendar((s) => s.setView);
  const setDay = useCalendar((s) => s.setDay);
  const step = useCalendar((s) => s.step);
  const load = useCalendar((s) => s.load);
  const filters = useCalendar((s) => s.filters);
  const setFilter = useCalendar((s) => s.setFilter);
  const openCreate = useCalendar((s) => s.openCreate);
  const setRoutinesOpen = useCalendar((s) => s.setRoutinesOpen);
  const editorOpen = useCalendar((s) => s.editor !== null);
  const zoom = useCalendar((s) => s.zoom);
  const setZoom = useCalendar((s) => s.setZoom);
  const zoomIn = useCalendar((s) => s.zoomIn);
  const zoomOut = useCalendar((s) => s.zoomOut);
  const days = useCalendar((s) => s.days);
  const toast = useApp((s) => s.toast);
  const [autoBusy, setAutoBusy] = useState(false);
  const autoBusyRef = useRef(false);
  const financeAvailable = useApp((s) => s.info?.finance_available);
  const exerciseAvailable = useApp((s) => s.info?.exercise_available);
  const projectsAvailable = useApp((s) => s.info?.projects_available);
  const goalsAvailable = useApp((s) => s.info?.goals_available);
  const habitsAvailable = useApp((s) => s.info?.habits_available);
  const mentorAvailable = useApp((s) => s.info?.mentor_available);
  const tasksAvailable = useApp((s) => s.info?.tasks_available);

  const handleAutoPlanDailyGoals = async () => {
    autoBusyRef.current = true;
    setAutoBusy(true);
    const targetDate = view === "dia" ? day : todayIso();
    try {
      const [todayGoalsRes, gymRes] = await Promise.all([
        goalsAvailable === false ? { rows: [] } : api.goalsToday(targetDate),
        api.skillGymEventsRead?.().catch(() => ({ events: [] })),
      ]);
      const todayRows = todayGoalsRes.rows ?? [];

      // Auto-detect Skill Gym deterministic completion today
      const gymPassedToday = (gymRes?.events ?? []).some(
        (ev) =>
          localDateFromIso(ev.at) === targetDate &&
          ((ev.type === "attempt_recorded" && Boolean(ev.payload?.deterministicPassed)) ||
            ev.type === "review_completed"),
      );
      let autoChecked = 0;
      if (gymPassedToday) {
        for (const row of todayRows) {
          if (
            !row.done &&
            /skill gym|gimnasio de habilidades/i.test(row.item.name)
          ) {
            await api.goalSetDone(row.goal.id, row.item.id, targetDate, true);
            row.done = true;
            autoChecked += 1;
          }
        }
      }

      const blocks = autoScheduleDailyGoals({
        date: targetDate,
        dailyGoals: todayRows,
        existingItems: days[targetDate] ?? [],
      });

      for (const b of blocks) {
        await api.goalItemUpdate(b.goalId, b.itemId, {
          due_time: b.start,
          duration_min: b.duration_min,
        });
      }

      // If no daily goals exist yet, generate separate per-area blocks directly from the active Mentor Plan
      let createdAreaBlocks = 0;
      if (todayRows.length === 0) {
        const plans = await mentorPlans().catch(() => []);
        const activePlanRow = plans.find((p) => !p.archived);
        if (activePlanRow) {
          const res = await api.mentorPlanGet(activePlanRow.id);
          const plan = ("plan" in res && res.plan ? res.plan : res) as import("../../lib/types").MentorPlan;
          const areaPalette = ["#8e24aa", "#039be5", "#33b679", "#f4511e", "#f6bf26"];
          const syntheticRows: import("../../lib/types").GoalsTodayRow[] = [
            ...(plan.subplans ?? []).map((sp, i) => ({
              goal: { id: plan.id, name: plan.name || "Full-Stack", icon: "📘", colour: areaPalette[i % areaPalette.length]!, area: sp.area },
              item: {
                id: `area_${sp.id}`,
                name: sp.area,
                priority: 3,
                due: targetDate,
                due_time: "",
                repeating: true,
                measurable: false,
                target: null,
                unit: "",
                duration_min: 60,
              } as import("../../lib/types").GoalsTodayRow["item"],
              done: false,
              value: null,
              late: false,
              streak: 0,
            })),
            {
              goal: { id: plan.id, name: "Práctica", icon: "🗺️", colour: "#33b679", area: "Práctica" },
              item: { id: "practice_daily", name: "Práctica diaria · Mapa de Proyectos", priority: 2, due: targetDate, due_time: "", repeating: true, measurable: false, target: null, unit: "", duration_min: 60 } as import("../../lib/types").GoalsTodayRow["item"],
              done: false, value: null, late: false, streak: 0,
            },
            {
              goal: { id: plan.id, name: "Skill Gym", icon: "🏋️", colour: "#f4511e", area: "Skill Gym" },
              item: { id: "gym_daily", name: "Gimnasio de Habilidades (Skill Gym)", priority: 2, due: targetDate, due_time: "", repeating: true, measurable: false, target: null, unit: "", duration_min: 45 } as import("../../lib/types").GoalsTodayRow["item"],
              done: gymPassedToday, value: null, late: false, streak: 0,
            },
          ];
          const areaBlocks = autoScheduleDailyGoals({
            date: targetDate,
            dailyGoals: syntheticRows,
            existingItems: days[targetDate] ?? [],
          });
          for (const ab of areaBlocks) {
            await api.calSave({
              mode: "create",
              kind: "event",
              orig: {},
              title: ab.title,
              date: ab.date,
              start: ab.start,
              duration: ab.duration_min,
              repeat: "",
              until: null,
              location: "Biblioteca",
              description: "Bloque de estudio por área generado automáticamente desde tu plan de Mentor.",
              subject: "",
              reminder_min: 10,
              colour: ab.colour,
            });
            createdAreaBlocks += 1;
          }
        }
      }

      await load();
      const totalScheduled = blocks.length + createdAreaBlocks;
      if (totalScheduled > 0 || autoChecked > 0) {
        toast(
          "info",
          `✓ ${totalScheduled} bloque(s) por área/submeta asignado(s) en el Calendario${autoChecked ? ` · ${autoChecked} autocompletada(s)` : ""}.`,
        );
      } else {
        toast("info", "Todas tus metas diarias de hoy ya tienen horario o están completadas.");
      }
    } catch (err) {
      toast("error", err instanceof Error ? err.message : "No se pudo auto-planificar las metas.");
    } finally {
      autoBusyRef.current = false;
      setAutoBusy(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    void load();
    const refreshIfIdle = () => {
      const cal = useCalendar.getState();
      if (
        document.visibilityState === "visible" &&
        !cal.editor &&
        !cal.routinesOpen &&
        !cal.integratedBlockOcc &&
        !autoBusyRef.current
      ) {
        void load();
      }
    };
    window.addEventListener("focus", refreshIfIdle);
    document.addEventListener("visibilitychange", refreshIfIdle);
    const timer = window.setInterval(refreshIfIdle, 4000);
    return () => {
      window.removeEventListener("focus", refreshIfIdle);
      document.removeEventListener("visibilitychange", refreshIfIdle);
      window.clearInterval(timer);
    };
  }, [load, visible, financeAvailable, exerciseAvailable, projectsAvailable, goalsAvailable, habitsAvailable, mentorAvailable, tasksAvailable]);

  const create = (kind: "event" | "task") => {
    const start = Math.min(23 * 60, (new Date().getHours() + 1) * 60);
    const target = view === "semana" && !weekDays(day).includes(todayIso()) ? weekDays(day)[0]! : view === "dia" ? day : todayIso();
    openCreate(target, start, start + 60, kind);
  };

  // Google Calendar keys: T today, J/N next, K/P previous, D/W/M/A views, C create.
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  onKeyRef.current = (e: KeyboardEvent) => {
    const cal = useCalendar.getState();
    if (editorOpen || cal.integratedBlockOcc !== null || cal.routinesOpen || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as Element | null;
    if (t?.closest?.("input, textarea, select, [contenteditable=true], .cm-editor")) return;
    const k = e.key.toLowerCase();
    if (k === "t") setDay(todayIso());
    else if (k === "j" || k === "n") step(1);
    else if (k === "k" || k === "p") step(-1);
    else if (k === "d") setView("dia");
    else if (k === "w") setView("semana");
    else if (k === "m") setView("mes");
    else if (k === "a") setView("agenda");
    else if (k === "c") create("event");
    else return;
    e.preventDefault();
  };

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible]);

  const navBtn = "grid h-8 w-8 place-items-center rounded-full text-[18px] text-dim hover:bg-hover hover:text-text";

  return (
    <div className="flex min-w-0 flex-1">
      <ModuleSidebar
        title="Calendario"
        active={view}
        onSelect={(id) => setView(id as CalView)}
        items={[
          { id: "dia", label: "Día", icon: <Sun /> },
          { id: "semana", label: "Semana", icon: <CalendarRange /> },
          { id: "mes", label: "Mes", icon: <CalendarDays /> },
          { id: "agenda", label: "Agenda", icon: <List /> },
        ]}
        footer={
          <div className="border-t border-line p-2">
            <button type="button" onClick={() => setRoutinesOpen(true)}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-line px-3 py-1.5 text-[12.5px] text-dim hover:bg-hover hover:text-text">
              <Settings2 size={14} /> Configurar rutinas
            </button>
          </div>
        }
      >
        <div className="space-y-4 pb-4 pt-3">
          <MiniMonth value={day} onPick={setDay} />
          <div className="px-4">
            <div className="mb-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">Filtrar por tipo</div>
            {KIND_FILTERS.map(([kind, label, colour]) => (
              <label key={kind} className="flex items-center gap-2 py-0.5 text-[12.5px] text-dim">
                <input type="checkbox" checked={filters[kind] !== false} onChange={(e) => setFilter(kind, e.target.checked)}
                  style={{ accentColor: colour }} />
                {label}
              </label>
            ))}
          </div>
        </div>
      </ModuleSidebar>
      <main className="flex min-w-0 flex-1 flex-col bg-surface">
        <div className="flex h-14 flex-none items-center gap-2 border-b border-line px-4">
          <button type="button"
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              openMenu({ clientX: r.left, clientY: r.bottom + 4, preventDefault: () => undefined }, [
                { label: "Evento", onSelect: () => create("event") },
                ...(tasksAvailable === false ? [] : [{ label: "Tarea", onSelect: () => create("task") }]),
              ]);
            }}
            className="mr-2 flex items-center gap-2 rounded-2xl bg-card px-4 py-2 text-[13px] font-semibold text-text shadow-md hover:bg-hover">
            <Plus size={18} /> Crear <ChevronDown size={13} className="text-faint" />
          </button>
          <button type="button" onClick={() => setDay(todayIso())}
            className="rounded-full border border-line-strong px-4 py-1.5 text-[13px] font-medium text-text hover:bg-hover">
            Hoy
          </button>
          <button
            type="button"
            data-testid="calendar-auto-plan-goals-btn"
            disabled={autoBusy}
            onClick={() => void handleAutoPlanDailyGoals()}
            className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/15 px-3.5 py-1.5 text-[12px] font-semibold text-accent-text hover:bg-accent/25 disabled:opacity-50"
            title="Asigna automáticamente tus metas diarias pendientes (Mentor, Práctica, Skill Gym) en huecos libres de biblioteca"
          >
            {autoBusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            Auto-planificar metas
          </button>
          <button type="button" aria-label="Anterior" onClick={() => step(-1)} className={navBtn}>‹</button>
          <button type="button" aria-label="Siguiente" onClick={() => step(1)} className={navBtn}>›</button>
          <h1 className="ml-2 text-[19px] text-text">{title(view, day)}</h1>

          {(view === "semana" || view === "dia") && (
            <div className="ml-auto flex items-center gap-1 rounded-xl border border-line bg-card/60 p-1">
              <button
                type="button"
                title="Alejar (menos resolución)"
                disabled={zoom === 60}
                onClick={zoomOut}
                className="grid h-7 w-7 place-items-center rounded-lg text-dim hover:bg-hover hover:text-text disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <ZoomOut size={15} />
              </button>
              <button
                type="button"
                title="Cambiar intervalo de tiempo"
                onClick={(e) => {
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  openMenu(
                    { clientX: r.left, clientY: r.bottom + 4, preventDefault: () => undefined },
                    [
                      { label: "60 min (Normal)", onSelect: () => setZoom(60) },
                      { label: "45 min", onSelect: () => setZoom(45) },
                      { label: "30 min", onSelect: () => setZoom(30) },
                      { label: "15 min", onSelect: () => setZoom(15) },
                      { label: "10 min", onSelect: () => setZoom(10) },
                      { label: "5 min (Detalle máx.)", onSelect: () => setZoom(5) },
                    ],
                  );
                }}
                className="flex items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-[11.5px] text-text hover:bg-hover transition-colors"
              >
                <span>{ZOOM_CONFIG[zoom]?.label ?? `${zoom} min`}</span>
                <ChevronDown size={12} className="text-faint" />
              </button>
              <button
                type="button"
                title="Acercar (mayor resolución)"
                disabled={zoom === 5}
                onClick={zoomIn}
                className="grid h-7 w-7 place-items-center rounded-lg text-dim hover:bg-hover hover:text-text disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <ZoomIn size={15} />
              </button>
            </div>
          )}
        </div>
        {view === "dia" ? <TimeGrid days={[day]} />
          : view === "semana" ? <TimeGrid days={weekDays(day)} />
            : view === "mes" ? <MonthView />
              : <AgendaView />}
      </main>
      <EventEditor />
      {mentorAvailable !== false && <IntegratedBlockModal />}
      <RoutinesDialog />
    </div>
  );
}
