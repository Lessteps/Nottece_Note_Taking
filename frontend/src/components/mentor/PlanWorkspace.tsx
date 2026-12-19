// Mentor — el espacio de UN plan: carga sus datos una sola vez y los reparte entre la barra lateral (los ítems del modo en curso) y el panel.
// La barra NO guarda estado propio: escribe las mismas claves de `navState` que ya leían `PlanView`, la Agenda y `PlanRun`
// (`mentor.planTab.<id>`, `mentor.planSection.<id>`, `mentor.agendaView.<id>`, `mentor.agendaArea.<id>`, `mentor.runTab.<id>`), así que los enlaces profundos siguen valiendo.

import { Dumbbell, FolderKanban, Layers, NotebookText, Sparkles } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { clampToPlan } from "../../lib/planSchedule";
import { dayBases, deliverablesDefined } from "../../lib/planTopicsByArea";
import { useLearningSystem } from "../../store/learningSystem";
import { useMentor } from "../../store/mentor";
import { usePersistedNav } from "../../store/navState";
import { focusColour, liveDoneOf, scheduleOf } from "./agendaKit";
import type { SidebarItem } from "../ModuleSidebar";
import { useReviewItems } from "./AreaWork";
import { MentorSidebar } from "./MentorSidebar";
import {
  activePlaneacionId, ejecucionLinks, modeSubject, openPlanTopic, pageAreaId, PAGE_ADD_AREA, PLAN_NAV_PREFIX, RUN_NAV_PREFIX, RUN_TAB_GENERAL, RUN_TAB_RECORDS, runAreaTab, runHints, runTabKey, runAreaInteractiveTab, runAreaInformativeTab, runTabOfTopic, selectEjecucion, selectPlaneacion, TOPIC_HIGHLIGHT_KEY, useMentorMode,
} from "./mentorNav";
import { ejecucionItems, planeacionItems } from "./mentorNavItems";
import { PlanSidebarSearchInput, PlanSidebarSearchResults, searchPlan, type PlanSearchAreaHit, type PlanSearchTopicHit } from "./PlanSidebarSearch";
import { DEFAULT_SECTION } from "./planSectionIds";
import { agendaAreaKey, planSectionKey, planTabKey, usePlanData } from "./planShared";
import { useNavState } from "../../store/navState";

const AtomicMentorHome = lazy(() => import("./AtomicMentorHome").then((m) => ({ default: m.AtomicMentorHome })));
const SkillGymView = lazy(() => import("./SkillGymView").then((m) => ({ default: m.SkillGymView })));
const PlanRun = lazy(() => import("./PlanRun").then((m) => ({ default: m.PlanRun })));
const PlanView = lazy(() => import("./PlanView").then((m) => ({ default: m.PlanView })));
const AddToPlanDialog = lazy(() => import("./AddToPlanDialog").then((m) => ({ default: m.AddToPlanDialog })));

const VIEW_LOADING = <div className="grid flex-1 place-items-center bg-surface text-[13px] text-faint">Cargando…</div>;

export function PlanWorkspace({ planId }: { planId: string }) {
  const [addAreaOpen, setAddAreaOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const learningSystem = useLearningSystem((s) => s.system);
  const setLearningSystem = useLearningSystem((s) => s.setSystem);
  const [atomicNavId, setAtomicNavId] = usePersistedNav<string>(`mentor.atomicNav.${planId}`, "atomic:all");

  // Keep PlanRun's active tab synced when restoring a persisted Atomic companion tab (Daily Practice / Projects / Registers)
  useEffect(() => {
    if (learningSystem !== "atomic") return;
    if (atomicNavId === "atomic:daily-practice") useNavState.getState().set(runTabKey(planId), "practicas-diarias");
    else if (atomicNavId === "atomic:projects") useNavState.getState().set(runTabKey(planId), "proyectos");
    else if (atomicNavId === "atomic:registers") useNavState.getState().set(runTabKey(planId), RUN_TAB_RECORDS);
  }, [learningSystem, atomicNavId, planId]);
  const source = usePlanData(planId);
  const plan = source.data?.plan ?? null;
  const [mode, setMode] = useMentorMode(modeSubject(useMentor((s) => s.plans.find((p) => p.id === planId)), plan), planId);
  const tab = usePersistedNav<string>(planTabKey(planId), "plan")[0];
  const section = usePersistedNav<string>(planSectionKey(planId), DEFAULT_SECTION)[0];
  const agendaArea = usePersistedNav<string>(agendaAreaKey(planId), "")[0];
  const runTab = usePersistedNav<string>(runTabKey(planId), RUN_TAB_GENERAL)[0];

  // los entregables quedan «por definir» hasta que se ejecuta el plan: la decisión pendiente solo se enseña cuando ya hay entregables definidos
  const pending = plan && deliverablesDefined(plan) ? (plan.openQuestions ?? []).filter((q) => q.id === "deliverables").length : 0;
  // Pistas de la Ejecución (avance y repasos de hoy) y «Bases» si hoy hay fundamentos: solo en ese modo, con los datos ya cargados del plan
  // (`data.derived`), el reparto en caché por objeto de plan (el mismo que usa `PlanRun`) y los repasos (una sola lectura compartida con `PlanRun`).
  const running = mode === "ejecucion";
  const reviews = useReviewItems(running);
  const derived = source.data?.derived;
  const today = source.data?.today;
  const runOpts = useMemo(() => {
    if (!plan) return undefined;
    const state = new Map<string, string>();
    for (const s of derived?.subplans ?? []) for (const t of s.topics) state.set(t.folder, t.state);
    const hints = runHints(plan, (t) => state.get(t.folder) === "completo" || !!t.completedAt, running ? reviews.data?.items ?? [] : []);
    let basesToday = false;
    if (today && running) {
      const live = new Map<string, { state: string }>();
      for (const sp of derived?.subplans ?? []) for (const t of sp.topics) live.set(t.folder, t);
      const day = scheduleOf(plan, today, liveDoneOf(plan, live)).schedule.byDate.get(clampToPlan(today, plan));
      basesToday = !!day && dayBases(plan, day).length > 0;
    }
    return { hints, basesToday };
  }, [plan, running, derived, today, reviews.data]);
  const isAtomic = learningSystem === "atomic";
  const atomicSidebarItems = useMemo<SidebarItem[]>(() => {
    if (!plan) return [];
    const list: SidebarItem[] = [
      { id: "atomic:all", label: "All Areas (Main Path)", icon: <Sparkles />, hint: `${plan.subplans.length} areas` },
    ];
    for (const sp of plan.subplans) {
      const basesIds = new Set<string>(["bases"]);
      for (const g of sp.groups ?? []) if (g.kind === "bases") basesIds.add(g.id);
      const areaTopics = sp.topics.filter((t) => !t.group || !basesIds.has(t.group));
      const orderedGroups = [...(sp.groups ?? [])]
        .filter((g) => g.kind !== "bases")
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const groupTitleById = new Map<string, string>();
      for (const g of orderedGroups) groupTitleById.set(g.id, g.title);
      const countsByGroup = new Map<string, number>();
      const groupOrder: string[] = [];
      for (const g of orderedGroups) groupOrder.push(g.id);
      for (const t of areaTopics) {
        const gid = t.group || "general";
        if (!groupOrder.includes(gid)) groupOrder.push(gid);
        countsByGroup.set(gid, (countsByGroup.get(gid) ?? 0) + 1);
      }
      const activeGroups = groupOrder.filter((gid) => (countsByGroup.get(gid) ?? 0) > 0);
      const color = focusColour(sp.areaId || sp.id) ?? "currentColor";
      const subItems: SidebarItem[] | undefined =
        activeGroups.length > 1
          ? [
              {
                id: `atomic:area:${sp.id}`,
                label: `${sp.area} (Main Path)`,
                icon: <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: color }} />,
                hint: `${areaTopics.length} topics`,
              },
              ...activeGroups.map((gid) => ({
                id: `atomic:track:${sp.id}:${gid}`,
                label: groupTitleById.get(gid) || sp.area,
                icon: <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full opacity-65" style={{ background: color }} />,
                hint: `${countsByGroup.get(gid) ?? 0} topics`,
              })),
            ]
          : undefined;

      list.push({
        id: `atomic:area:${sp.id}`,
        label: sp.area,
        icon: <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />,
        hint: `${areaTopics.length} topics`,
        ...(subItems ? { expandable: true, subItems } : {}),
      });
    }
    const hasBases = plan.subplans.some((sp) => sp.topics.some((t) => t.group === "bases"));
    if (hasBases) {
      const basesCount = plan.subplans.reduce((acc, sp) => acc + sp.topics.filter((t) => t.group === "bases").length, 0);
      list.push({ id: "atomic:bases", label: "Bases", icon: <Layers />, hint: `${basesCount} topics` });
    }
    list.push(
      { id: "atomic:daily-practice", label: "Mapa de Proyectos", icon: <Dumbbell />, sectionLabel: "PRACTICE & LOGS" },
      { id: "atomic:skill-gym", label: "Gimnasio de Habilidades", icon: <Sparkles /> },
      { id: "atomic:projects", label: "Projects", icon: <FolderKanban /> },
      { id: "atomic:registers", label: "Registers", icon: <NotebookText /> },
    );
    return list;
  }, [plan]);

  const items = useMemo(
    () =>
      !plan
        ? []
        : isAtomic
          ? atomicSidebarItems
          : mode === "planeacion"
            ? planeacionItems(plan, pending, runOpts?.hints)
            : ejecucionItems(plan, runOpts),
    [plan, mode, pending, runOpts, isAtomic, atomicSidebarItems],
  );
  const active = !plan
    ? ""
    : isAtomic
      ? atomicNavId
      : mode === "planeacion"
        ? activePlaneacionId(tab, section, agendaArea, plan.subplans.map((x) => x.id), !!plan.programmingPractice)
        : `${RUN_NAV_PREFIX}${(ejecucionLinks(plan, runOpts).some((l) => l.tab === runTab) || plan.subplans.some((s) => runTab === runAreaInteractiveTab(s.id) || runTab === runAreaInformativeTab(s.id))) ? runTab : RUN_TAB_GENERAL}`;
  const onSelect = (id: string): void => {
    if (isAtomic) {
      setAtomicNavId(id);
      if (id === "atomic:daily-practice") useNavState.getState().set(runTabKey(planId), "practicas-diarias");
      else if (id === "atomic:projects") useNavState.getState().set(runTabKey(planId), "proyectos");
      else if (id === "atomic:registers") useNavState.getState().set(runTabKey(planId), RUN_TAB_RECORDS);
      return;
    }
    if (id === `${PLAN_NAV_PREFIX}${PAGE_ADD_AREA}`) {
      setAddAreaOpen(true);
      return;
    }
    if (id.startsWith(PLAN_NAV_PREFIX)) selectPlaneacion(planId, id);
    else selectEjecucion(planId, id);
  };

  const searchResults = useMemo(
    () => (plan && searchQuery.trim() ? searchPlan(plan, searchQuery, derived) : null),
    [plan, searchQuery, derived],
  );
  const handleSearchArea = (hit: PlanSearchAreaHit): void => {
    setSearchQuery("");
    if (mode === "planeacion") {
      selectPlaneacion(planId, `${PLAN_NAV_PREFIX}${pageAreaId(hit.subplanId)}`);
    } else {
      selectEjecucion(planId, `${RUN_NAV_PREFIX}${runAreaTab(hit.subplanId)}`);
    }
  };
  const handleSearchTopic = (hit: PlanSearchTopicHit): void => {
    setSearchQuery("");
    if (mode === "planeacion") {
      void openPlanTopic(planId, hit.folder, hit.subplanId);
    } else {
      useNavState.getState().set(TOPIC_HIGHLIGHT_KEY, hit.folder);
      selectEjecucion(planId, `${RUN_NAV_PREFIX}${runTabOfTopic({ subplanId: hit.subplanId, bases: hit.isBase })}`);
    }
  };
  const handleSearchEnter = (): void => {
    if (!searchResults) return;
    if (searchResults.areas.length > 0) handleSearchArea(searchResults.areas[0]!);
    else if (searchResults.topics.length > 0) handleSearchTopic(searchResults.topics[0]!);
  };

  return (
    <>
      <MentorSidebar
        items={items}
        active={active}
        onSelect={onSelect}
        mode={mode}
        onMode={setMode}
        hideModeSwitch={isAtomic}
        currentPlanId={planId}
        topSlot={plan ? <PlanSidebarSearchInput query={searchQuery} onChange={setSearchQuery} onEnter={handleSearchEnter} /> : undefined}
        navOverride={
          searchResults ? (
            <PlanSidebarSearchResults
              query={searchQuery}
              results={searchResults}
              onSelectArea={handleSearchArea}
              onSelectTopic={handleSearchTopic}
            />
          ) : undefined
        }
      />
      <main className="@container flex min-w-0 flex-1 flex-col bg-surface" aria-label={`Mentor: ${learningSystem === "atomic" ? "Atomic Learning" : mode === "planeacion" ? "Planeación" : "Ejecución"}`}>
        <div className="flex flex-none items-center justify-between gap-3 border-b border-line bg-card/70 px-4 py-2" data-testid="learning-system-bar">
          <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">
            Learning System
          </span>
          <div role="radiogroup" aria-label="Learning system" className="inline-flex rounded-lg border border-line bg-panel p-0.5">
            <button
              type="button"
              role="radio"
              aria-checked={learningSystem === "note_canvas"}
              data-testid="learning-system-note-canvas"
              onClick={() => setLearningSystem("note_canvas")}
              className={`rounded-md px-3 py-1 text-[12px] font-semibold transition-colors ${
                learningSystem === "note_canvas" ? "bg-accent text-white" : "text-dim hover:text-text"
              }`}
            >
              Note / Canvas
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={learningSystem === "atomic"}
              data-testid="learning-system-atomic"
              onClick={() => setLearningSystem("atomic")}
              className={`rounded-md px-3 py-1 text-[12px] font-semibold transition-colors ${
                learningSystem === "atomic" ? "bg-accent text-white" : "text-dim hover:text-text"
              }`}
            >
              Atomic Learning
            </button>
          </div>
        </div>
        {learningSystem === "atomic" ? (
          atomicNavId === "atomic:skill-gym" ? (
            <div className="min-h-0 flex-1 overflow-y-auto" data-testid="atomic-skill-gym-container">
              <Suspense fallback={VIEW_LOADING}>
                <SkillGymView space={plan?.preconditions?.subjects?.[0] || "Programación"} />
              </Suspense>
            </div>
          ) : (atomicNavId === "atomic:daily-practice" || atomicNavId === "atomic:projects" || atomicNavId === "atomic:registers") &&
          source.data &&
          plan ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5" data-testid="atomic-companion-view">
              <Suspense fallback={VIEW_LOADING}>
                <PlanRun data={source.data} plan={plan} />
              </Suspense>
            </div>
          ) : (
            <Suspense fallback={VIEW_LOADING}>
              <AtomicMentorHome
                space={plan?.preconditions?.subjects?.[0] || "Programación"}
                plan={plan}
                navSelection={atomicNavId}
                onSelectNav={setAtomicNavId}
              />
            </Suspense>
          )
        ) : (
          <Suspense fallback={VIEW_LOADING}>
            <PlanView planId={planId} source={source} />
          </Suspense>
        )}
      </main>
      {plan && addAreaOpen && (
        <Suspense fallback={null}>
          <AddToPlanDialog
            plan={plan}
            open={addAreaOpen}
            initialMode="area"
            lockMode
            onClose={() => setAddAreaOpen(false)}
            onAdded={(updatedPlan) => {
              source.setData((d) => (d ? { ...d, plan: updatedPlan } : d));
              useMentor.setState((st) => ({ planVersion: st.planVersion + 1 }));
              void source.reload();
            }}
          />
        </Suspense>
      )}
    </>
  );
}
