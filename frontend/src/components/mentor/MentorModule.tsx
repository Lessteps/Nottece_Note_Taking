// Mentor: un espacio centrado en UN plan. La barra lateral lleva, arriba, los ítems del modo en curso (Planeación o Ejecución) y, al pie, el
// interruptor de modo y el selector de plan (ver `MentorSidebar.tsx`); el panel enseña el plan elegido (`PlanWorkspace.tsx`). La conversación con
// el Mentor NO es un panel: ocurre en el panel del asistente (columna derecha), que en esta pestaña
// se pone en contexto Mentor (ver `components/mentor/MentorAssistant.tsx`).
//
// Los antiguos paneles «Plan» (resumen), «Cierre del día», «Metas», «Proyectos» y «Notas y estudio» ya no están en la barra, pero siguen existiendo
// como rutas ocultas (`mentor.view`): se llega a ellos desde botones de otras vistas y se vuelve con «Volver a mi plan».
// Todos los paneles de datos son de SOLO previsualización: las metas, los proyectos y las notas se editan únicamente en sus módulos.
// Lo único que escribe el Mentor es lo que el estudiante confirma: aceptar el plan o «Crear meta» de un borrador.

import { ArrowLeft } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useApp } from "../../store/app";
import { usePersistedNav } from "../../store/navState";
import { useMentor } from "../../store/mentor";
import { AREAS_NAV_PREFIX, AREAS_PATH_KEY, areasSidebarItems, AreasOverview, selectAreasItem, useSpaces } from "./AreasOverview";
import { parsePath } from "../../lib/mentorAreasOverview";
import { MentorSidebar } from "./MentorSidebar";
import { PLAN_PREFIX, resolveRoute, useMentorMode, type AuxView } from "./mentorNav";

const PracticeProjectDialog = lazy(() => import("../practice/PracticeProjectDialog").then((m) => ({ default: m.PracticeProjectDialog })));
const MentorDayClose = lazy(() => import("./MentorDayClose").then((m) => ({ default: m.MentorDayClose })));
const MentorGoals = lazy(() => import("./MentorGoals").then((m) => ({ default: m.MentorGoals })));
const MentorPlan = lazy(() => import("./MentorPlan").then((m) => ({ default: m.MentorPlan })));
const PlanBuilder = lazy(() => import("./PlanBuilder").then((m) => ({ default: m.PlanBuilder })));
const MentorProjects = lazy(() => import("./MentorProjects").then((m) => ({ default: m.MentorProjects })));
const MentorStudy = lazy(() => import("./MentorStudy").then((m) => ({ default: m.MentorStudy })));
const MentorToday = lazy(() => import("./MentorToday").then((m) => ({ default: m.MentorToday })));
const PlanWorkspace = lazy(() => import("./PlanWorkspace").then((m) => ({ default: m.PlanWorkspace })));

const LOADING = <div className="grid flex-1 place-items-center bg-surface text-[13px] text-faint">Cargando…</div>;

const AUX_LABEL: Record<AuxView, string> = { hoy: "Hoy", cierre: "Cierre del día", metas: "Metas", proyectos: "Proyectos", notas: "Notas y estudio" };

export function MentorModule() {
  const goalsAvailable = useApp((s) => s.info?.goals_available !== false);
  const projectsAvailable = useApp((s) => s.info?.projects_available !== false);
  const [stored, setView] = usePersistedNav("mentor.view", "");
  const plans = useMentor((s) => s.plans);
  const plansLoaded = useMentor((s) => s.plansLoaded);
  const loadPlans = useMentor((s) => s.loadPlans);
  const planVersion = useMentor((s) => s.planVersion);
  const builds = useMentor((s) => s.builds);
  const loadBuilds = useMentor((s) => s.loadBuilds);
  const [buildsLoaded, setBuildsLoaded] = useState(false);
  useEffect(() => {
    void loadPlans();
    void loadBuilds().then(() => setBuildsLoaded(true));
  }, [loadPlans, loadBuilds, planVersion]);
  const route = resolveRoute({ stored, plans, plansLoaded, builds, buildsLoaded });
  const resolvedPlanId = route.kind === "plan" ? route.planId : undefined;
  useEffect(() => {
    if (!plansLoaded || !resolvedPlanId) return;
    const view = `${PLAN_PREFIX}${resolvedPlanId}`;
    // Keep the displayed plan selected when a refresh changes the default ordering.
    if (stored !== view) setView(view);
  }, [plansLoaded, resolvedPlanId, stored, setView]);
  const [mode, setMode] = useMentorMode(route.kind === "plan" ? plans.find((p) => p.id === route.planId) : undefined, route.kind === "plan" ? route.planId : undefined);
  // el plan al que vuelven «Volver a mi plan» y el interruptor de modo desde fuera de un plan: el que está en curso, o el primero
  const home = plansLoaded ? plans.find((p) => p.status === "activo") ?? plans[0] : undefined;
  const homeView = home ? `${PLAN_PREFIX}${home.id}` : "plan";
  // «Áreas»: una sola lectura de las materias, compartida por la barra lateral (una tarjeta por materia) y la pantalla
  const inAreas = route.kind === "areas";
  const spaces = useSpaces(inAreas);
  const areasPath = usePersistedNav(AREAS_PATH_KEY, "")[0];
  const areasActive = `${AREAS_NAV_PREFIX}${parsePath(areasPath).space}`;

  if (route.kind === "plan") {
    return (
      <div className="flex min-w-0 flex-1">
        <Suspense fallback={LOADING}>
          <PlanWorkspace key={route.planId} planId={route.planId} />
        </Suspense>
        <Suspense fallback={null}>
          <PracticeProjectDialog />
        </Suspense>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-1">
      <MentorSidebar
        items={inAreas ? areasSidebarItems(spaces) : []}
        active={inAreas ? areasActive : ""}
        onSelect={inAreas ? selectAreasItem : setView}
        mode={mode}
        onMode={(m) => {
          setMode(m);
          if (route.kind !== "build" && route.kind !== "areas") setView(homeView);
        }}
        areasActive={route.kind === "areas"}
        {...(route.kind === "build" ? { currentBuildId: route.buildId } : {})}
      />
      <main className="@container flex min-w-0 flex-1 flex-col bg-surface" aria-label={`Mentor: ${route.kind === "aux" ? route.view : route.kind}`}>
        {route.kind === "aux" && (
          <>
            <div className="flex-none border-b border-line px-5 py-2">
              <button type="button" onClick={() => setView(homeView)} className="inline-flex min-h-9 items-center gap-1.5 text-[14px] text-accent-text underline-offset-2 hover:underline" data-testid="today-back" title={AUX_LABEL[route.view]}>
                <ArrowLeft size={15} aria-hidden /> Volver a mi plan
              </button>
            </div>
            <Suspense fallback={LOADING}>
              {route.view === "hoy" ? <MentorToday /> : route.view === "cierre" ? <MentorDayClose /> : route.view === "metas" ? (goalsAvailable ? <MentorGoals /> : <p className="p-5 text-dim">Instala Metas para ver tus metas en Mentor.</p>) : route.view === "proyectos" ? (projectsAvailable ? <MentorProjects /> : <p className="p-5 text-dim">Instala Proyectos para ver el tablero en Mentor.</p>) : <MentorStudy />}
            </Suspense>
          </>
        )}
        {route.kind === "areas" && <AreasOverview spaces={spaces} />}
        {route.kind === "build" && <Suspense fallback={LOADING}><PlanBuilder key={route.buildId} buildId={route.buildId} /></Suspense>}
        {route.kind === "overview" && <Suspense fallback={LOADING}><MentorPlan key={route.creating ? "nuevo" : "resumen"} creating={route.creating} /></Suspense>}
      </main>
      <Suspense fallback={null}>
        <PracticeProjectDialog />
      </Suspense>
    </div>
  );
}
