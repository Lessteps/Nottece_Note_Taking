// Vista General: Full Notion Dark Dashboard matching Stitch prototype
// Single integrated left navigation, 100% main viewport layout without duplicate sidebars.
// Features: Focus Engine, 5 Stat Cards, Agenda/Timeline + Habits side-by-side,
// Push-Pull-Legs Workout with weekly progress & muscle stimulation, Nutrition & Macros,
// Finance with category distribution & savings goals, Interactive Projects & dynamic bar chart,
// Tasks with clean card filters & quick-add, Weekly Analytics, and Search/Food modals.

import {
  Apple,
  CalendarDays,
  Check,
  ChevronRight,
  CircleCheck,
  Dumbbell,
  FileText,
  Flag,
  Kanban,

  PiggyBank,
  Plus,
  RotateCw,
  Search,
  SquareCheck,
  Wallet,
} from "lucide-react";
import { Fragment, lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { onDataChange } from "../../lib/dataChanged";
import { api } from "../../lib/bridge";
import { MONTHS_ES, WEEKDAYS_ES } from "../../lib/calendar";
import { addDays, weekStart } from "../../lib/habits";
import { formatMoney } from "../../lib/money";
import { todayIso } from "../../lib/tasks";
import type { FinGoal, FinPace, HabitRangeDay, HabitStats, HomeOverview, Occurrence } from "../../lib/types";
import type { NutriDayLog, NutriDaySummary, NutriMealType } from "../../lib/nutritionTypes";
import { useApp } from "../../store/app";
import { useGoals } from "../../store/goals";
import { SmoothSparkline } from "../common/charts";
import { useModuleVisible } from "../ModuleHost";
import { newNoteIn } from "../notes/noteActions";
import { cn } from "../ui";
import { VaultSearchModal } from "./VaultSearchModal";
import { useVaultDialog } from "../VaultDialog";
import { useVaultEmojis } from "../../lib/vaultEmoji";

const HomeWorkout = lazy(() => import("../exercise/HomeWorkout"));
const HomeFinance = lazy(() => import("../finance/HomeFinance"));
const HomeNutrition = lazy(() => import("../nutrition/HomeNutrition"));
const HomeProjectCards = lazy(() => import("../projects/HomeProjects").then((module) => ({ default: module.HomeProjectCards })));
const HomeProjectDetail = lazy(() => import("../projects/HomeProjects").then((module) => ({ default: module.HomeProjectDetail })));

type FilterMode = "todos" | "habits" | "code" | "notes";
type TaskFilter = "all" | "todo" | "in_progress" | "done";

export function HomeModule() {
  const visible = useModuleVisible();
  const toast = useApp((s) => s.toast);
  const info = useApp((s) => s.info);
  const nutritionAvailable = info?.nutrition_available !== false;
  const projectsAvailable = info?.projects_available !== false;
  const goalsAvailable = info?.goals_available !== false;
  const habitsAvailable = info?.habits_available !== false;
  const tasksAvailable = info?.tasks_available !== false;
  const notesAvailable = info?.notes_available !== false;
  const setModule = useApp((s) => s.setModule);
  const getEmoji = useVaultEmojis((s) => s.getEmoji);
  const currentVaultEmoji = getEmoji(info?.vault_path || info?.vault_name);

  const [data, setData] = useState<HomeOverview | null>(null);
  const [stats, setStats] = useState<HabitStats | null>(null);
  const [rangeDays, setRangeDays] = useState<HabitRangeDay[] | null>(null);
  const [calendarOccurrences, setCalendarOccurrences] = useState<Occurrence[]>([]);
  const [nutriSummary, setNutriSummary] = useState<NutriDaySummary | null>(null);
  const [nutriDayLog, setNutriDayLog] = useState<NutriDayLog | null>(null);
  const [finGoalsList, setFinGoalsList] = useState<Array<FinGoal & { pace: FinPace }>>([]);
  const [selectedMetaId, setSelectedMetaId] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterMode>("todos");

  // Modals state
  const [searchOpen, setSearchOpen] = useState(false);
  const [foodModalOpen, setFoodModalOpen] = useState(false);
  const [foodMealName, setFoodMealName] = useState<NutriMealType>("desayuno");

  // Tasks filter & state
  const [taskFilter, setTaskFilter] = useState<TaskFilter>("all");
  const [newTaskInput, setNewTaskInput] = useState("");

  // Section collapse state (all open by default)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    agenda: true,
    habits: true,
    ejercicio: true,
    alimentacion: true,
    finanzas: true,
    metas: true,
    tareas: true,
  });

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const toggleSection = (sectionKey: string) => {
    setOpenSections((prev) => ({ ...prev, [sectionKey]: !prev[sectionKey] }));
  };

  const exercise = info?.exercise_available === false ? null : data?.exercise ?? null;
  const finance = info?.finance_available === false ? null : data?.finance ?? null;
  const allOpen = Object.entries(openSections).some(([key, open]) => open &&
    (key !== "habits" || habitsAvailable) && (key !== "ejercicio" || exercise !== null) && (key !== "finanzas" || finance !== null) && (key !== "alimentacion" || nutritionAvailable) && (key !== "tareas" || tasksAvailable));

  const toggleAllSections = () => {
    const next = !allOpen;
    setOpenSections({
      agenda: next,
      habits: next,
      ejercicio: next,
      alimentacion: next,
      finanzas: next,
      metas: next,
      tareas: next,
    });
  };

  const scrollToSection = (sectionId: string) => {
    const rawKey = sectionId.replace("-section", "");
    const key = rawKey === "agenda" ? "agenda" : rawKey as keyof typeof openSections;
    if (key in openSections && !openSections[key]) {
      setOpenSections((prev) => ({ ...prev, [key]: true }));
    }
    const container = scrollContainerRef.current;
    const target = document.getElementById(sectionId);
    if (container && target) {
      const topPos = target.offsetTop - container.offsetTop - 15;
      container.scrollTo({ top: Math.max(0, topPos), behavior: "smooth" });
    }
  };

  // Keyboard shortcut Ctrl+K / Cmd+K to open search
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible]);

  const load = useCallback(async () => {
    try {
      const overview = await api.homeOverview();
      setData(overview);

      const curToday = overview.today || todayIso();
      const monday = weekStart(curToday);
      const sunday = addDays(monday, 6);

      if (habitsAvailable) {
        void api.habitsStats(curToday).then(setStats).catch(() => undefined);
        void api.habitsRange(monday, sunday).then(setRangeDays).catch(() => undefined);
      }
      void api.calRange(curToday, curToday).then((res) => {
        setCalendarOccurrences(res[curToday] ?? []);
      }).catch(() => undefined);
      if (nutritionAvailable) {
        void api.nutriDaySummary(curToday).then(setNutriSummary).catch(() => undefined);
        void api.nutriDay(curToday).then(setNutriDayLog).catch(() => undefined);
      }
      if (overview.finance) void api.finGoals().then((res) => {
        setFinGoalsList(res.goals ?? []);
      }).catch(() => undefined);
      else setFinGoalsList([]);
    } catch (e) {
      toast("error", (e as Error).message);
    }
  }, [toast, nutritionAvailable, habitsAvailable]);

  useEffect(() => {
    if (!nutritionAvailable) {
      setNutriSummary(null);
      setNutriDayLog(null);
      setFoodModalOpen(false);
    }
  }, [nutritionAvailable]);

  useEffect(() => {
    if (visible) void load();
  }, [visible, load, info?.exercise_available, info?.finance_available, projectsAvailable, goalsAvailable]);
  useEffect(() => onDataChange(() => {
    if (visible) void load();
  }), [visible, load]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  const optimistic = (patch: (d: HomeOverview) => HomeOverview) => {
    setData((d) => (d ? patch(structuredClone(d)) : d));
  };

  const openGoal = (gid: string) => {
    setModule("metas");
    void useGoals.getState().open(gid);
  };

  if (!data) {
    return (
      <div className="grid flex-1 place-items-center bg-surface text-[13px] text-dim">
        Cargando Vista General…
      </div>
    );
  }

  const today = data.today || todayIso();
  const d = new Date(`${today}T12:00:00`);
  const dayIdx = (d.getDay() + 6) % 7;
  const weekdayName = WEEKDAYS_ES[dayIdx] ?? "sábado";
  const weekdayCap = weekdayName.charAt(0).toUpperCase() + weekdayName.slice(1);
  const dateLong = `${weekdayCap}, ${d.getDate()} de ${MONTHS_ES[d.getMonth()]} de ${d.getFullYear()}`;

  // Metrics
  const hDone = data.habits.filter((h) => h.done).length;
  const hTotal = data.habits.length;
  const habitPct = hTotal > 0 ? Math.round((hDone / hTotal) * 100) : 0;

  const eDone = exercise?.rows.filter((r) => r.entry.done).length ?? 0;
  const eTotal = exercise?.rows.length ?? 0;

  const statCards = [habitsAvailable, exercise, finance, projectsAvailable, tasksAvailable].filter(Boolean).length;
  const lateTasks = data.tasks.overdue.length;
  const dueTasks = data.tasks.today.length;

  const sprintIssues = data.projects.issues.length;
  const projectRows = projectsAvailable ? data.projects.active : [];
  const activeProjects = projectRows.length;

  const monthBalance = finance?.month.balance ?? 0;
  const finDiffPct =
    finance && finance.prev.gasto > 0
      ? ((finance.month.gasto - finance.prev.gasto) / finance.prev.gasto) * 100
      : 0;

  const streak = habitsAvailable && stats?.streak && stats.streak > 0 ? stats.streak : 0;

  const exCategory = exercise?.rows[0]?.how_to?.toLowerCase().includes("agarre")
    ? "fuerza de agarre"
    : "rutina física";
  const reviewsCount =
    data.tasks.today.filter((t) => t.subject?.toLowerCase().includes("revis") || t.name.toLowerCase().includes("revis"))
      .length;

  /** What the greeting counts: only what is installed. */
  const dayParts = [
    habitsAvailable && <><strong className="font-semibold text-accent">{hTotal} hábitos</strong> programados</>,
    exercise && <><strong className="font-semibold text-amber-400">{eTotal} ejercicios</strong> de {exCategory}</>,
    tasksAvailable && <><strong className="font-semibold text-text">{reviewsCount} revisiones</strong> de arquitectura pendientes</>,
  ].filter(Boolean);

  // Filtered task items from NoteVault
  const allRealTasks = [
    ...data.tasks.overdue.map((t) => ({ ...t, isOverdue: true })),
    ...data.tasks.today.map((t) => ({ ...t, isOverdue: false })),
  ];

  const visibleTasks = allRealTasks.filter((t) => {
    if (taskFilter === "todo") return !t.done;
    if (taskFilter === "in_progress") return !t.done && (t.status || "").toLowerCase().includes("prog");
    if (taskFilter === "done") return t.done;
    return true;
  });

  return (
    <div
      ref={scrollContainerRef}
      id="mainScrollContainer"
      className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-bg text-text selection:bg-neutral-700 selection:text-text"
    >
      {/* ── Top Notion Breadcrumb Bar (Sticky Arriba) ───────────────── */}
      <header className="sticky top-0 z-20 flex shrink-0 items-center justify-between border-b border-line bg-surface/95 px-6 py-2.5 backdrop-blur-xs">
        <div className="flex items-center space-x-3 text-sm">
          <div className="flex items-center space-x-2 font-medium text-text">
            <span className="h-2 w-2 rounded-full bg-accent shadow-[0_0_8px_var(--nv-accent-soft)]" />
            <span className="font-semibold text-text">Vista General</span>
          </div>
          <span className="text-faint">/</span>
          <button
            type="button"
            onClick={() => useVaultDialog.getState().set(true)}
            title="Cambiar de vault"
            className="flex items-center gap-1.5 font-mono text-xs text-dim hover:text-text hover:underline transition truncate cursor-pointer"
          >
            <span>{currentVaultEmoji}</span>
            <span className="truncate">{info?.vault_name || "Vault knowledge-base"}</span>
          </button>
        </div>

        <div className="flex items-center space-x-2.5">
          {/* Quick Search Button */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex items-center space-x-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-text transition hover:border-accent/50 hover:text-text"
          >
            <Search size={13} className="text-accent" />
            <span>Buscar</span>
            <span className="ml-1 rounded border border-line bg-surface px-1 font-mono text-[10px] text-dim">
              ⌘K
            </span>
          </button>

          {/* Date Badge */}
          <div className="hidden sm:flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-xs text-text">
            <CalendarDays size={13} className="text-accent" />
            <span>{dateLong}</span>
          </div>

          {/* New Note Button */}
          {notesAvailable && <button
            type="button"
            onClick={() => void newNoteIn("")}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-accent-strong active:scale-95"
          >
            <Plus size={14} strokeWidth={2.5} />
            <span>Nueva Nota</span>
          </button>}
        </div>
      </header>

      {/* ── Main Container ───────────────────────────────────────────── */}
      <div className="mx-auto w-full max-w-[1440px] space-y-6 p-6">
        {/* ── 1. BANNER HERO DE FOCUS ENGINE NOTION DARK ──────────────── */}
        <section
          id="welcome-section"
          className={cn(
            "relative overflow-hidden rounded-xl border border-line bg-card p-5 shadow-sm transition-all",
            filter !== "todos" && "border-accent/40"
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="rounded border border-accent/30 bg-accent-soft px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-accent uppercase">
                NOTEVAULT FOCUS ENGINE
              </span>
              {streak > 0 && (
                <span className="flex items-center gap-1 text-xs font-semibold text-amber-400 font-mono">
                  🔥 {streak} Días de Racha activa
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleAllSections}
                className="cursor-pointer rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-dim hover:text-text transition-all"
              >
                {allOpen ? "Colapsar todo" : "Expandir todo"}
              </button>
              <div className="flex items-center rounded-lg border border-line bg-surface p-0.5 text-xs">
                {(
                  [
                    ["todos", "Todos"],
                    ["habits", "Hábitos"],
                    ["code", "Código"],
                    ["notes", "Notas"],
                  ] as const
                ).filter(([tab]) => tab !== "habits" || habitsAvailable).map(([tab, label]) => {
                  const active = filter === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setFilter(tab)}
                      className={cn(
                        "cursor-pointer rounded-md px-3 py-1 font-medium transition-all",
                        active
                          ? "border border-accent/40 bg-accent-soft text-accent-text shadow-xs"
                          : "text-dim hover:text-text"
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <h2 className="mt-3 text-lg font-bold tracking-tight text-text md:text-xl">
            ¡Bienvenido de nuevo! Mantén el enfoque y conquista tus metas hoy 🚀
          </h2>
          <p className="mt-1 text-sm text-dim">
            {dayParts.map((part, i) => (
              <Fragment key={i}>{i === 0 ? "Tienes " : i === dayParts.length - 1 ? " y " : ", "}{part}</Fragment>
            ))}
            {dayParts.length > 0 && "."}
          </p>
        </section>

        {/* ── 2. Stat Cards Row (5 Cards) ─────────────────────────────── */}
        <div className={cn("grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3", statCards === 5 ? "lg:grid-cols-5" :
          statCards === 4 ? "lg:grid-cols-4" : undefined)}>
          {/* Card 1: Hábitos */}
          {habitsAvailable && <div
            onClick={() => scrollToSection("habits-section")}
            className="relative flex min-h-[135px] cursor-pointer flex-col justify-between overflow-hidden rounded-xl border border-line bg-card p-4 transition-all hover:border-neutral-500"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-wider text-accent uppercase font-mono">HÁBITOS DE HOY</span>
              <span className="rounded-full border border-accent/30 bg-accent-soft px-2 py-0.5 font-mono text-[10px] font-semibold text-accent-text">
                {habitPct}%
              </span>
            </div>
            <div className="my-1.5 flex items-baseline">
              <span className="text-2xl font-bold tracking-tight text-text font-mono">
                {hDone}/{hTotal}
              </span>
              <span className="ml-1.5 text-xs font-medium text-dim">pendientes</span>
            </div>
            {rangeDays && rangeDays.length > 1 && (
              <SmoothSparkline colour="var(--nv-accent)" values={rangeDays.map((d) => d.done.length)} height={32} />
            )}
          </div>}

          {/* Card 2: Ejercicio */}
          {exercise && <div
            onClick={() => scrollToSection("ejercicio-section")}
            className="relative flex min-h-[135px] cursor-pointer flex-col justify-between overflow-hidden rounded-xl border border-line bg-card p-4 transition-all hover:border-neutral-500"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-wider text-amber-400 uppercase font-mono">EJERCICIO</span>
              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                Fuerza
              </span>
            </div>
            <div className="my-1.5 flex items-baseline">
              <span className="text-2xl font-bold tracking-tight text-text font-mono">
                {eDone}/{eTotal}
              </span>
              <span className="ml-1.5 text-xs font-medium text-amber-400/90">{weekdayCap}</span>
            </div>
          </div>}

          {/* Card 3: Proyectos */}
          {projectsAvailable && <div
            onClick={() => scrollToSection("proyectos-section")}
            className="relative flex min-h-[135px] cursor-pointer flex-col justify-between overflow-hidden rounded-xl border border-line bg-card p-4 transition-all hover:border-neutral-500"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-wider text-purple-400 uppercase font-mono">PROYECTOS</span>
              <span className="rounded-full border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-purple-300">
                {activeProjects} Activos
              </span>
            </div>
            <div className="my-1.5 flex items-baseline">
              <span className="text-2xl font-bold tracking-tight text-text font-mono">{sprintIssues}</span>
              <span className="ml-1.5 text-xs font-medium text-dim">Tareas para hoy</span>
            </div>
          </div>}

          {/* Card 4: Tareas */}
          {tasksAvailable && <div
            onClick={() => scrollToSection("tareas-section")}
            className="relative flex min-h-[135px] cursor-pointer flex-col justify-between overflow-hidden rounded-xl border border-line bg-card p-4 transition-all hover:border-neutral-500"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-wider text-accent uppercase font-mono">TAREAS PARA HOY</span>
              <span
                className={cn(
                  "rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold",
                  lateTasks > 0
                    ? "border-red-500/40 bg-red-500/10 text-red-300"
                    : "border-accent/30 bg-accent-soft text-accent-text"
                )}
              >
                {lateTasks > 0 ? `${lateTasks} atrasadas` : "Al día"}
              </span>
            </div>
            <div className="my-1.5 flex items-baseline">
              <span className="text-2xl font-bold tracking-tight text-text font-mono">{dueTasks}</span>
              <span className="ml-1.5 text-xs font-medium text-dim">Atrasadas: {lateTasks}</span>
            </div>
          </div>}

          {/* Card 5: Finanzas */}
          {finance && <div
            onClick={() => scrollToSection("finanzas-section")}
            className="relative flex min-h-[135px] cursor-pointer flex-col justify-between overflow-hidden rounded-xl border border-line bg-card p-4 transition-all hover:border-neutral-500"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-wider text-emerald-400 uppercase font-mono">FINANZAS</span>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                {finDiffPct >= 0 ? `+${finDiffPct.toFixed(1)}%` : `${finDiffPct.toFixed(1)}%`}
              </span>
            </div>
            <div className="my-1.5 flex flex-wrap items-baseline gap-x-1.5">
              <span className="whitespace-nowrap text-xl font-bold tracking-tight text-text font-mono">
                {formatMoney(Math.abs(monthBalance))}
              </span>
              <span className="text-xs font-medium text-dim">Ahorro/Mes</span>
            </div>
          </div>}
        </div>

        {/* ── 3. FILA SUPERIOR: AGENDA DIARIA + HÁBITOS DE HOY (Lado a Lado 50%/50%) ── */}
        <div className={cn("grid grid-cols-1 gap-6 items-start", habitsAvailable && "lg:grid-cols-2")}>
          {/* COL 1 (50% ancho): Agenda Diaria en Línea de Tiempo (image-dcffaa.png) */}
          <div
            id="agenda-section"
            className="w-full bg-card border border-line rounded-xl overflow-hidden hover:border-neutral-500 transition-all duration-200 shadow-sm self-start"
          >
            <div>
              {/* Header colapsable con flechita */}
              <div
                data-testid="toggle-agenda"
                onClick={() => toggleSection("agenda")}
                className="p-5 flex items-center justify-between cursor-pointer hover:bg-surface transition select-none"
              >
                <div className="flex items-center space-x-2.5">
                  <ChevronRight
                    size={16}
                    className={cn(
                      "text-accent transition-transform duration-200",
                      openSections.agenda && "rotate-90"
                    )}
                  />
                  <span className="w-2 h-2 rounded-full bg-accent shadow-[0_0_8px_var(--nv-accent-soft)]" />
                  <span className="text-xs uppercase font-mono tracking-wider text-text font-semibold">
                    Agenda Diaria • Rutina
                  </span>
                </div>
                <div className="flex items-center space-x-2">
                  {!openSections.agenda && (
                    <span className="text-[10px] font-mono text-dim">
                      {calendarOccurrences.length} {calendarOccurrences.length === 1 ? "actividad" : "actividades"}
                    </span>
                  )}
                  <span className="text-[10px] font-mono bg-surface text-dim border border-line-strong px-2 py-0.5 rounded">
                    Timeline
                  </span>
                </div>
              </div>

              {/* Contenido desplegable Agenda con datos reales de Calendario */}
              {openSections.agenda && (
                <div className="border-t border-line flex flex-col justify-between">
                  <div className="p-5 space-y-2.5 text-xs relative pl-1">
                    {calendarOccurrences.length === 0 ? (
                      <div className="py-8 text-center text-xs text-faint space-y-2">
                        <CalendarDays size={24} className="mx-auto text-dim opacity-40" />
                        <p>No hay eventos ni actividades programadas para hoy en tu Calendario.</p>
                      </div>
                    ) : (
                      calendarOccurrences.map((occ) => {
                        const icon =
                          occ.kind === "routine"
                            ? "🔁"
                            : occ.kind === "exercise"
                            ? "🏋️"
                            : occ.kind === "habit"
                            ? "💧"
                            : occ.kind === "task"
                            ? "☑️"
                            : occ.kind === "event"
                            ? "🗓️"
                            : occ.kind === "issue"
                            ? "🎯"
                            : "⚡";
                        const toggle = async () => {
                          if (!occ.checkable) return;
                          const next = !occ.done;
                          setCalendarOccurrences((prev) =>
                            prev.map((it) => (it.id === occ.id ? { ...it, done: next } : it))
                          );
                          try {
                            await api.calSetDone(today, occ.id, next);
                          } catch (e) {
                            toast("error", (e as Error).message);
                          }
                        };

                        return (
                          <div key={`${occ.id}-${occ.date}`} className="flex items-center space-x-3">
                            <span className="text-[11px] font-mono text-dim w-10 text-right shrink-0">
                              {occ.start || "--:--"}
                            </span>
                            <div className="w-7 h-7 rounded-full bg-accent-soft border border-accent/40 text-accent flex items-center justify-center shrink-0 text-xs select-none">
                              {icon}
                            </div>
                            <div
                              onClick={occ.checkable ? toggle : undefined}
                              className={cn(
                                "flex-1 p-2.5 rounded-lg bg-surface border border-line flex items-center justify-between transition",
                                occ.checkable && "cursor-pointer hover:border-neutral-500",
                                occ.done && "opacity-60"
                              )}
                            >
                              <div className="min-w-0 flex-1 truncate pr-2">
                                <span className={cn("font-medium text-text", occ.done && "line-through text-faint")}>
                                  {occ.title}
                                </span>
                                {occ.duration_min && (
                                  <span className="ml-2 font-mono text-[10px] text-faint">
                                    {occ.duration_min} min
                                  </span>
                                )}
                              </div>
                              {occ.checkable && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void toggle();
                                  }}
                                  aria-label={occ.title}
                                  className={cn(
                                    "flex h-4 w-4 flex-none items-center justify-center rounded border transition-colors cursor-pointer",
                                    occ.done
                                      ? "border-accent bg-accent text-white"
                                      : "border-line-strong hover:border-accent"
                                  )}
                                >
                                  {occ.done && <Check size={11} strokeWidth={3} />}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="p-4 border-t border-line flex items-center justify-between text-xs text-dim bg-surface">
                    <span className="font-mono text-[11px]">
                      {calendarOccurrences.length}{" "}
                      {calendarOccurrences.length === 1 ? "actividad en línea de tiempo" : "actividades en línea de tiempo"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setModule("calendario")}
                      className="text-accent hover:underline text-xs cursor-pointer"
                    >
                      + Añadir actividad
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* COL 2 (50% ancho): Pestaña de Hábitos al lado de la Agenda (image-038e55.png) */}
          {habitsAvailable && <div
            id="habits-section"
            className="w-full bg-card border border-line rounded-xl overflow-hidden hover:border-neutral-500 transition-all duration-200 shadow-sm self-start"
          >
            <div>
              {/* Header colapsable con flechita */}
              <div
                data-testid="toggle-habits"
                onClick={() => toggleSection("habits")}
                className="p-5 flex items-center justify-between cursor-pointer hover:bg-surface transition select-none"
              >
                <div className="flex items-center space-x-2.5">
                  <ChevronRight
                    size={16}
                    className={cn(
                      "text-accent transition-transform duration-200",
                      openSections.habits && "rotate-90"
                    )}
                  />
                  <h2 className="text-base font-bold text-text tracking-tight">Hábitos de hoy</h2>
                </div>
                <div className="flex items-center space-x-2.5">
                  {!openSections.habits && (
                    <span className="text-[11px] font-mono text-dim">
                      {hDone}/{hTotal} · {habitPct}%
                    </span>
                  )}
                </div>
              </div>

              {/* Contenido desplegable Hábitos */}
              {openSections.habits && (
                <div className="border-t border-line flex flex-col justify-between space-y-4">
                  <div className="p-5 space-y-4">
                    {/* Card Banner Superior: Today's Habits */}
                    <div className="p-4 rounded-xl bg-gradient-to-r from-surface via-card to-elevated border border-accent/30 flex items-center justify-between shadow-md">
                      <div className="space-y-1">
                        <span className="text-[11px] uppercase tracking-wider font-semibold text-accent-text font-mono">
                          Progreso de hoy
                        </span>
                        <div className="text-2xl font-bold tracking-tight text-text font-mono">
                          {hDone}/{hTotal} completados
                        </div>
                        {hDone > 0 && <p className="text-xs text-accent-text">¡Sigue así, vas muy bien!</p>}
                      </div>

                      {/* Indicador circular % */}
                      <div className="w-14 h-14 rounded-full border-4 border-line-strong bg-accent-soft flex items-center justify-center shrink-0">
                        <span className="text-xs font-bold text-accent-text font-mono">{habitPct}%</span>
                      </div>
                    </div>

                    <div className="pt-1">
                      <span className="text-xs uppercase font-mono tracking-wider text-dim font-semibold block mb-2">
                        Tus hábitos
                      </span>
                    </div>

                    {/* Real NoteVault Habit cards */}
                    <div className="space-y-2.5">
                      {data.habits.length === 0 ? (
                        <div className="py-8 text-center text-xs text-faint space-y-2">
                          <CircleCheck size={24} className="mx-auto text-dim opacity-40" />
                          <p>No hay hábitos configurados para hoy.</p>
                        </div>
                      ) : (
                        data.habits.map((h) => {
                          const toggle = () => {
                            const next = !h.done;
                            optimistic((x) => {
                              const item = x.habits.find((i) => i.id === h.id);
                              if (item) item.done = next;
                              return x;
                            });
                            void act(() => api.habitsSetDone(today, h.id, next));
                          };

                          return (
                            <div
                              key={h.id}
                              onClick={toggle}
                              className="p-3 rounded-xl bg-surface border border-line hover:border-neutral-500 transition flex items-center justify-between cursor-pointer"
                            >
                              <div className="flex items-center space-x-3">
                                <div className="w-9 h-9 rounded-full bg-accent-soft border border-accent/30 text-accent flex items-center justify-center text-base shrink-0 select-none">
                                  {h.icon || "💧"}
                                </div>
                                <div>
                                  <h3 className={cn("text-xs font-semibold text-text", h.done && "line-through text-faint")}>
                                    {h.name}
                                  </h3>
                                  <div className="flex items-center space-x-1 text-[11px] text-dim mt-0.5 font-mono">
                                    <RotateCw size={12} className="text-faint" />
                                    <span>Diario</span>
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center space-x-2">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggle();
                                  }}
                                  aria-label={h.name}
                                  className={cn(
                                    "w-6 h-6 rounded-full border-2 flex items-center justify-center transition cursor-pointer",
                                    h.done
                                      ? "border-accent bg-accent text-white"
                                      : "border-line-strong hover:border-accent"
                                  )}
                                >
                                  {h.done && <Check size={13} strokeWidth={3} />}
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className="p-4 border-t border-line flex justify-between items-center bg-surface">
                    <span className="text-xs text-dim font-mono">{habitPct}% completado</span>
                    <button
                      type="button"
                      onClick={() => setModule("habits")}
                      className="w-8 h-8 rounded-full bg-accent hover:bg-accent-strong text-white font-bold flex items-center justify-center shadow-lg transition cursor-pointer"
                    >
                      <Plus size={16} strokeWidth={2.5} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>}
        </div>

        {exercise && (
          <Suspense fallback={null}>
            <HomeWorkout
              exercise={exercise} open={openSections.ejercicio ?? false} toggle={() => toggleSection("ejercicio")}
              openModule={() => setModule("ejercicio")} dayIdx={dayIdx} today={today} eDone={eDone}
              exCategory={exCategory} act={act} optimistic={optimistic}
            />
          </Suspense>
        )}

        {nutritionAvailable && (
          <Suspense fallback={null}>
            <HomeNutrition nutriSummary={nutriSummary} nutriDayLog={nutriDayLog} today={today}
              open={openSections.alimentacion ?? false} toggle={() => toggleSection("alimentacion")}
              foodModalOpen={foodModalOpen} foodMealName={foodMealName} closeMeal={() => setFoodModalOpen(false)}
              openMeal={(meal) => { setFoodMealName(meal); setFoodModalOpen(true); }} load={load} />
          </Suspense>
        )}

        {finance && (
          <Suspense fallback={null}>
            <HomeFinance finance={finance} finGoalsList={finGoalsList} open={openSections.finanzas ?? false}
              toggle={() => toggleSection("finanzas")} openModule={() => setModule("finanzas")} />
          </Suspense>
        )}

        {/* ── 7. MÓDULO DE METAS & PROYECTOS INTERACTIVO ──────────────── */}
        {(goalsAvailable || projectsAvailable) && <section
          id={goalsAvailable ? "metas-section" : undefined}
          className="bg-card border border-line rounded-xl overflow-hidden transition shadow-sm"
        >
          {/* Cabecera colapsable */}
          <div
            onClick={() => toggleSection("metas")}
            className="p-5 flex items-center justify-between cursor-pointer hover:bg-surface transition select-none"
          >
            <div className="flex items-center space-x-3">
              <ChevronRight
                size={16}
                className={cn(
                  "text-accent transition-transform duration-200",
                  openSections.metas && "rotate-90"
                )}
              />
              <div className="w-8 h-8 rounded-lg bg-accent-soft border border-accent/40 flex items-center justify-center text-accent">
                <Flag size={16} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-text tracking-tight">{!goalsAvailable ? "Proyectos y progreso" : projectsAvailable ? "Metas de Proyectos & Progreso Interactivo" : "Metas y progreso"}</h2>
                  <span className="text-[10px] font-mono bg-accent-soft text-accent-text border border-accent/40 px-2 py-0.5 rounded-full">
                    Progreso de Objetivos • {[projectsAvailable && `${activeProjects} Proyectos`, goalsAvailable && `${data.goals.list.length} Metas`].filter(Boolean).join(" • ")}
                  </span>
                </div>
                <p className="text-xs text-dim">{!goalsAvailable ? "Proyectos activos de tu bóveda" : projectsAvailable ? "Proyectos y objetivos activos conectados a tus módulos de Proyectos y Metas" : "Objetivos activos de tu bóveda"}</p>
              </div>
            </div>

            <span className="text-[11px] font-mono text-dim bg-surface border border-line px-2.5 py-1 rounded">
              Interactivo
            </span>
          </div>

          {/* Contenido Desplegable */}
          {openSections.metas && (
            <div className="p-5 pt-0 space-y-4 border-t border-line">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4">
                {/* Lista de Proyectos y Metas (6 cols) */}
                <div className="lg:col-span-6 space-y-2.5" id={projectsAvailable ? "proyectos-section" : undefined}>
                  {projectsAvailable && <div className="flex items-center justify-between text-xs font-mono text-dim px-1">
                    <span>PROYECTOS ACTIVOS ({activeProjects})</span>
                    <button
                      type="button"
                      onClick={() => setModule("proyectos")}
                      className="text-accent hover:underline cursor-pointer"
                    >
                      Ir a Proyectos →
                    </button>
                  </div>}

                  {activeProjects === 0 && data.goals.list.length === 0 ? (
                    <div className="py-8 text-center text-xs text-faint space-y-2 border border-dashed border-line rounded-xl">
                      {projectsAvailable ? <Kanban size={24} className="mx-auto text-dim opacity-40" /> : <Flag size={24} className="mx-auto text-dim opacity-40" />}
                      <p>{!goalsAvailable ? "No tienes proyectos registrados en la bóveda." : projectsAvailable ? "No tienes proyectos ni metas registradas en la vault." : "No tienes metas registradas en la bóveda."}</p>
                      <div className="flex justify-center gap-2 pt-1">
                        {projectsAvailable && <button
                          type="button"
                          onClick={() => setModule("proyectos")}
                          className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-strong transition cursor-pointer"
                        >
                          Nuevo Proyecto
                        </button>}
                        {goalsAvailable && <button
                          type="button"
                          onClick={() => setModule("metas")}
                          className="px-3 py-1.5 rounded-lg border border-line bg-surface text-text text-xs font-semibold hover:bg-hover transition cursor-pointer"
                        >
                          Nueva Meta
                        </button>}
                      </div>
                    </div>
                  ) : (
                    <>
                      {projectsAvailable && (
                        <Suspense fallback={null}>
                          <HomeProjectCards projects={projectRows} selected={selectedMetaId} select={setSelectedMetaId} />
                        </Suspense>
                      )}

                      {data.goals.list.length > 0 && (
                        <div className="pt-2 space-y-2">
                          <div className="flex items-center justify-between text-xs font-mono text-dim px-1">
                            <span>METAS &amp; OBJETIVOS ({data.goals.list.length})</span>
                            <button
                              type="button"
                              onClick={() => setModule("metas")}
                              className="text-accent hover:underline cursor-pointer"
                            >
                              Ir a Metas →
                            </button>
                          </div>
                          {data.goals.list.map((g) => {
                            const isSelected = selectedMetaId === g.id;
                            const pct = Math.round(g.progress * 100);
                            return (
                              <div
                                key={g.id}
                                onClick={() => setSelectedMetaId(g.id)}
                                className={cn(
                                  "p-3 rounded-xl bg-surface border cursor-pointer transition flex items-center justify-between",
                                  isSelected
                                    ? "border-accent/70 bg-accent-soft shadow-xs"
                                    : "border-line hover:border-accent/50"
                                )}
                              >
                                <div className="flex items-center space-x-3">
                                  <div className="w-8 h-8 rounded-lg bg-elevated border border-accent/40 text-accent flex items-center justify-center text-xs">
                                    {g.icon || "🎯"}
                                  </div>
                                  <div>
                                    <h4 className="text-xs font-semibold text-text">{g.name}</h4>
                                    <p className="text-[10px] text-dim font-mono">Meta de la vault</p>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <span className="text-xs font-bold text-accent font-mono">{pct}%</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Detalle y Gráfica del Elemento Seleccionado (6 cols) */}
                {(() => {
                  const selectedGoal = data.goals.list.find((g) => g.id === selectedMetaId);
                  const activeProj = selectedGoal ? undefined : projectRows.find((p) => p.id === selectedMetaId) ?? projectRows[0];
                  const activeGoal = !activeProj ? selectedGoal ?? data.goals.list[0] : null;

                  if (activeProj) {
                    return (
                      <Suspense fallback={null}>
                        <HomeProjectDetail activeProj={activeProj} issues={data.projects.issues} />
                      </Suspense>
                    );
                  }

                  if (activeGoal) {
                    const pct = Math.round(activeGoal.progress * 100);
                    const goalItems = data.goals.items.filter((i) => i.goal.id === activeGoal.id);

                    return (
                      <div className="lg:col-span-6 p-4 rounded-xl bg-surface border border-line flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between pb-2 border-b border-line">
                            <div>
                              <span className="text-[10px] font-mono uppercase text-accent tracking-wider">
                                Meta Seleccionada
                              </span>
                              <h4 className="text-sm font-bold text-text">{activeGoal.name}</h4>
                            </div>
                            <span className="text-base font-bold font-mono text-accent">{pct}%</span>
                          </div>

                          <div className="mt-4 space-y-2">
                            <span className="text-xs font-mono text-dim block">
                              Acciones / Hitos: {goalItems.length}
                            </span>
                            {goalItems.length > 0 ? (
                              <div className="space-y-1.5">
                                {goalItems.map((gi) => (
                                  <div key={gi.item.id} className="p-2 rounded-lg bg-card border border-line flex items-center justify-between text-xs">
                                    <span className={cn("text-text truncate", gi.done && "line-through text-faint")}>
                                      {gi.item.name}
                                    </span>
                                    <span className={cn("font-mono text-[10px] shrink-0 ml-2", gi.done ? "text-emerald-400" : "text-faint")}>
                                      {gi.done ? "✓ Cumplido" : "Pendiente"}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="text-xs text-faint italic py-2">Sin acciones específicas registradas aún.</p>
                            )}
                          </div>
                        </div>

                        <div className="pt-3 mt-4 border-t border-line flex justify-between items-center text-xs">
                          <span className="text-faint font-mono text-[10px]">Progreso: {pct}%</span>
                          <button
                            type="button"
                            onClick={() => openGoal(activeGoal.id)}
                            className="text-accent hover:underline text-xs font-semibold cursor-pointer"
                          >
                            Abrir en Metas →
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="lg:col-span-6 p-4 rounded-xl bg-surface border border-line flex items-center justify-center text-xs text-faint">
                      {goalsAvailable ? "Selecciona un proyecto o meta para ver sus detalles." : "Selecciona un proyecto para ver sus detalles."}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </section>}

        {/* ── 8. MÓDULO DE TAREAS ───────────────────── */}
        {tasksAvailable && <section
          id="tareas-section"
          className="bg-card border border-line rounded-xl overflow-hidden transition shadow-sm"
        >
          {/* Cabecera colapsable */}
          <div
            onClick={() => toggleSection("tareas")}
            className="p-5 flex items-center justify-between cursor-pointer hover:bg-surface transition select-none"
          >
            <div className="flex items-center space-x-3">
              <ChevronRight
                size={16}
                className={cn(
                  "text-accent transition-transform duration-200",
                  openSections.tareas && "rotate-90"
                )}
              />
              <div className="w-8 h-8 rounded-lg bg-accent-soft border border-accent/40 flex items-center justify-center text-accent">
                <SquareCheck size={16} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-text tracking-tight">Tareas Pendientes</h2>
                  <span className="text-[10px] font-mono bg-accent-soft text-accent-text border border-accent/40 px-2 py-0.5 rounded-full">
                    {visibleTasks.length} activas
                  </span>
                </div>
                <p className="text-xs text-dim">Organización diaria, estados de tareas y seguimiento</p>
              </div>
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setModule("tareas");
                }}
                className="text-[10px] font-mono text-faint hover:text-text border border-line-strong px-2 py-1 rounded transition cursor-pointer"
              >
                Abrir módulo Tareas →
              </button>
            </div>
          </div>

          {/* Contenido Desplegable */}
          {openSections.tareas && (
            <div className="p-5 pt-0 space-y-4 border-t border-line">
              {/* Barra de Filtros (All, To Do, In Progress, Done) */}
              <div className="flex items-center space-x-2 pt-4">
                {(
                  [
                    ["all", "Todas"],
                    ["todo", "Por hacer"],
                    ["in_progress", "En curso"],
                    ["done", "Completadas"],
                  ] as const
                ).map(([fKey, label]) => (
                  <button
                    key={fKey}
                    type="button"
                    onClick={() => setTaskFilter(fKey)}
                    className={cn(
                      "px-3.5 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer",
                      taskFilter === fKey
                        ? "bg-accent text-white font-bold shadow-xs"
                        : "bg-surface hover:bg-surface border border-line text-dim hover:text-text"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Lista de Tareas Reales de NoteVault */}
              <div className="space-y-2.5">
                {visibleTasks.length === 0 ? (
                  <div className="py-6 text-center text-xs text-faint border border-dashed border-line rounded-xl">
                    No hay tareas en esta categoría para hoy.
                  </div>
                ) : (
                  visibleTasks.map((t) => {
                    const isDone = t.done;
                    const toggle = async () => {
                      const next = !isDone;
                      optimistic((x) => {
                        const item = [...x.tasks.today, ...x.tasks.overdue].find((i) => i.id === t.id);
                        if (item) {
                          item.done = next;
                          item.status = next ? "Completado" : "Por hacer";
                        }
                        return x;
                      });
                      void act(() => api.tasksUpdate(t.id, { status: next ? "Completado" : "Por hacer" }));
                    };

                    return (
                      <div
                        key={t.id}
                        className="p-3.5 rounded-xl bg-surface border border-line hover:border-neutral-500 transition flex items-center justify-between"
                      >
                        <div className="flex items-center space-x-3">
                          <input
                            type="checkbox"
                            checked={t.done}
                            onChange={toggle}
                            className="w-5 h-5 rounded border border-neutral-600 bg-transparent text-accent cursor-pointer"
                          />
                          <div>
                            <h4 className={cn("text-xs font-semibold", t.done ? "line-through text-faint" : "text-text")}>
                              {t.name}
                            </h4>
                            <div className="flex items-center space-x-2 text-[10px] text-dim font-mono mt-0.5">
                              <span>{t.isOverdue ? "Atrasada" : (t.due || "Hoy")}</span>
                              {t.subject && (
                                <>
                                  <span>•</span>
                                  <span className="text-accent">{t.subject}</span>
                                </>
                              )}
                              <span>•</span>
                              <span className={cn(t.done ? "text-emerald-400" : "text-accent")}>
                                {t.done ? "Completada" : t.status || "Pendiente"}
                              </span>
                            </div>
                          </div>
                        </div>
                        <span className={cn("w-2 h-2 rounded-full", t.done ? "bg-emerald-400" : "bg-accent")} />
                      </div>
                    );
                  })
                )}
              </div>

              {/* Input Rápido para Añadir Tarea Real */}
              <div className="pt-2 flex items-center gap-2">
                <input
                  type="text"
                  value={newTaskInput}
                  onChange={(e) => setNewTaskInput(e.target.value)}
                  onKeyDown={async (e) => {
                    if (e.key === "Enter" && newTaskInput.trim()) {
                      const text = newTaskInput.trim();
                      setNewTaskInput("");
                      try {
                        await api.tasksCreate({
                          name: text,
                          due: today,
                          status: "pendiente",
                        });
                        toast("info", "Tarea creada con éxito");
                        await load();
                      } catch (err) {
                        toast("error", (err as Error).message);
                      }
                    }
                  }}
                  placeholder="+ Añadir nueva tarea y presionar Enter..."
                  className="flex-1 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-xs text-text placeholder-neutral-500 focus:border-accent focus:outline-none transition"
                />
                {newTaskInput.trim() && (
                  <button
                    type="button"
                    onClick={async () => {
                      const text = newTaskInput.trim();
                      setNewTaskInput("");
                      try {
                        await api.tasksCreate({
                          name: text,
                          due: today,
                          status: "pendiente",
                        });
                        toast("info", "Tarea creada con éxito");
                        await load();
                      } catch (err) {
                        toast("error", (err as Error).message);
                      }
                    }}
                    className="rounded-xl bg-accent px-4 py-2.5 text-xs font-bold text-white hover:bg-accent-strong transition cursor-pointer"
                  >
                    Añadir
                  </button>
                )}
              </div>
            </div>
          )}
        </section>}

        {/* ── Quick Access Row ────────────────────────────────────────── */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5">
          <span className="mr-2 font-mono text-[11px] text-dim tracking-wider uppercase">
            Acceso rápido
          </span>
          {(
            [
              { key: "calendario", label: "Calendario", icon: <CalendarDays size={13} />, action: () => setModule("calendario") },
              { key: "habits", label: "Hábitos", icon: <CircleCheck size={13} />, action: () => setModule("habits") },
              { key: "ejercicio", label: "Ejercicio", icon: <Dumbbell size={13} />, action: () => setModule("ejercicio") },
              { key: "alimentacion", label: "Alimentación", icon: <Apple size={13} />, action: () => setModule("alimentacion") },
              { key: "tareas", label: "Tareas", icon: <SquareCheck size={13} />, action: () => setModule("tareas") },
              { key: "proyectos", label: "Proyectos", icon: <Kanban size={13} />, action: () => setModule("proyectos") },
              { key: "metas", label: "Metas", icon: <Flag size={13} />, action: () => setModule("metas") },
              { key: "finanzas", label: "Finanzas", icon: <Wallet size={13} />, action: () => setModule("finanzas") },
              { key: "ahorros", label: "Ahorros", icon: <PiggyBank size={13} className="text-amber-400" />, action: () => scrollToSection("finanzas-section") },
              { key: "notas", label: "Notas", icon: <FileText size={13} />, action: () => setModule("notas") },
            ]
          ).filter(({ key }) => (key !== "ejercicio" || exercise !== null) &&
            ((key !== "finanzas" && key !== "ahorros") || finance !== null) &&
            (key !== "alimentacion" || nutritionAvailable) && (key !== "proyectos" || projectsAvailable) && (key !== "metas" || goalsAvailable) && (key !== "habits" || habitsAvailable) && (key !== "tareas" || tasksAvailable) && (key !== "notas" || notesAvailable)).map(({ key, label, icon, action }) => (
            <button
              key={key}
              type="button"
              onClick={action}
              className="flex cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-xs text-text transition-colors hover:border-accent/50 hover:text-text"
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ── Modales Integrados ────────────────────────────────────────── */}
      <VaultSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        data={data}
        onScrollToSection={scrollToSection}
        onOpenFoodModal={nutritionAvailable ? (meal) => {
          const validMeal: NutriMealType =
            meal === "desayuno" || meal === "almuerzo" || meal === "merienda" || meal === "cena" || meal === "snacks"
              ? meal
              : "desayuno";
          setFoodMealName(validMeal);
          setFoodModalOpen(true);
        } : undefined}
      />


    </div>
  );
}
