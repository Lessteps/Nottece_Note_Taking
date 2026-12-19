import { usePracticeHistory } from "../../store/practiceHistory";
// El panel derecho, uno solo para toda la app.
//
// La tira de lanzadores está SIEMPRE en el borde derecho; junto a ella (a su izquierda)
// se abre la cara que elijas: el asistente, las páginas del navegador, el esquema de la
// nota, el repaso o el esquema muscular. Solo hay una cara a la vez (ver lib/panelFaces).

import { lazy, memo, Suspense } from "react";
import { useApp } from "../../store/app";
import { ErrorBoundary } from "../common/ErrorBoundary";
import { useAssistant } from "../../store/assistant";
import { useWebPages } from "../../store/webPages";
import { PanelLaunchers } from "./PanelLaunchers";
import { useCodePanel } from "../../store/codePanel";
import { useSkillsPanel } from "../../store/skillsPanel";
import { useRegenTasksPanel } from "../../store/regenTasksPanel";
import { useRecordingsPanel, useReviewPanel, useSourcesPanel } from "../../store/panelToggles";
import { useMentor } from "../../store/mentor";
import { useNavState } from "../../store/navState";
import { resolveRoute, useMentorMode } from "../mentor/mentorNav";
import { X } from "lucide-react";

const PracticeHistoryPanel = lazy(() => import("../practice/PracticeHistoryPanel").then((m) => ({ default: m.PracticeHistoryPanel })));
const ExternalTasks = lazy(() => import("../mentor/ExternalTasks").then((m) => ({ default: m.ExternalTasks })));
const SkillsPanel = lazy(() => import("../skills/SkillsPanel").then((m) => ({ default: m.SkillsPanel })));
const AssistantPanel = lazy(() => import("./AssistantPanel").then((m) => ({ default: m.AssistantPanel })));
const WebRail = lazy(() => import("../web/WebRail").then((m) => ({ default: m.WebRail })));
const ReviewPanel = lazy(() => import("../study/ReviewPanel").then((m) => ({ default: m.ReviewPanel })));
const SourcesPanel = lazy(() => import("../english/SourcesPanel").then((m) => ({ default: m.SourcesPanel })));
const RecordingsPanel = lazy(() => import("../english/RecordingsPanel").then((m) => ({ default: m.RecordingsPanel })));
const CodePanel = lazy(() => import("../programming/CodePanel").then((m) => ({ default: m.CodePanel })));
const MuscleSchemaPanel = lazy(() => import("./MuscleSchemaPanel").then((m) => ({ default: m.MuscleSchemaPanel })));
const Inspector = lazy(() => import("./Inspector").then((m) => ({ default: m.Inspector })));

function useIsMentorPlanning(isMentor: boolean): boolean {
  const plans = useMentor((s) => (isMentor ? s.plans : null));
  const plansLoaded = useMentor((s) => (isMentor ? s.plansLoaded : false));
  const builds = useMentor((s) => (isMentor ? s.builds : null));
  const view = useNavState((s) => (isMentor ? String(s.values["mentor.view"] ?? "") : ""));
  const route = isMentor && plans && builds
    ? resolveRoute({ stored: view, plans, plansLoaded, builds, buildsLoaded: false })
    : null;
  const plan = route?.kind === "plan" && plans ? plans.find((p) => p.id === route.planId) : undefined;
  const [mode] = useMentorMode(plan, route?.kind === "plan" ? route.planId : undefined);
  return isMentor && mode === "planeacion";
}

export const RightPanel = memo(function RightPanel({ module }: { module: string }) {
  const practiceHistoryOpen = usePracticeHistory((s) => s.open);
  const practiceContext = usePracticeHistory((s) => s.context);
  const assistantOpen = useAssistant((s) => s.open);
  const pagesOpen = useWebPages((s) => s.open);
  const reviewOpen = useReviewPanel((s) => s.open);
  const sourcesOpen = useSourcesPanel((s) => s.open);
  const recordingsOpen = useRecordingsPanel((s) => s.open);
  const playerAvailable = useApp((s) => s.info?.player_available !== false);
  const codeOpen = useCodePanel((s) => s.open);
  const skillsOpen = useSkillsPanel((s) => s.open);
  const muscleOpen = useApp((s) => s.muscleOpen);
  const inspectorOpen = useApp((s) => s.inspectorOpen);
  const active = useApp((s) => s.active);
  const tasksOpen = useRegenTasksPanel((s) => s.open);
  const planning = useIsMentorPlanning(module === "mentor");

  // Clave estable por cara activa (sin incluir `module` en caras globales como Assistant/Skills/WebRail):
  // cambiar entre pestañas ya no destruye y remonta el panel derecho.
  let faceKey = "";
  let face: React.ReactNode = null;
  if (practiceHistoryOpen && module === "notas" && practiceContext && practiceContext.owner === active) {
    faceKey = "practice-history";
    face = <PracticeHistoryPanel path={practiceContext.path} />;
  } else if (tasksOpen && planning) {
    faceKey = "tasks";
    face = <aside className="flex h-full w-[min(460px,80vw)] flex-none flex-col border-l border-line bg-panel" aria-label="Tareas de regeneración" data-testid="regen-tasks-panel"><header className="flex items-center justify-between border-b border-line p-3"><h2 className="font-semibold">Tareas de regeneración</h2><button type="button" aria-label="Cerrar tareas de regeneración" onClick={() => useRegenTasksPanel.getState().setOpen(false)}><X size={16} /></button></header><div className="min-h-0 flex-1 overflow-y-auto p-3"><ExternalTasks panel /></div></aside>;
  } else if (skillsOpen) {
    faceKey = "skills";
    face = <SkillsPanel />;
  } else if (assistantOpen) {
    faceKey = "assistant";
    face = <AssistantPanel />;
  } else if (pagesOpen) {
    faceKey = "pages";
    face = <WebRail />;
  } else if (reviewOpen && module === "notas") {
    faceKey = "review";
    face = <ReviewPanel />;
  } else if (playerAvailable && sourcesOpen && module === "notas") {
    faceKey = "sources";
    face = <SourcesPanel />;
  } else if (playerAvailable && recordingsOpen && module === "notas") {
    faceKey = "recordings";
    face = <RecordingsPanel />;
  } else if (codeOpen && module === "notas") {
    faceKey = "code";
    face = <CodePanel />;
  } else if (muscleOpen && module === "ejercicio") {
    faceKey = "muscle";
    face = <MuscleSchemaPanel />;
  } else if (inspectorOpen && active) {
    faceKey = "inspector";
    face = <Inspector />;
  }

  return (
    <div className="flex min-h-0 flex-none">
      {face && (
        <ErrorBoundary key={faceKey} what="El panel derecho">
          <Suspense fallback={null}>{face}</Suspense>
        </ErrorBoundary>
      )}
      <PanelLaunchers module={module} planning={planning} />
    </div>
  );
});
