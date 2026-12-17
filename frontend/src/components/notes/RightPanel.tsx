import { usePracticeHistory } from "../../store/practiceHistory";
import { PracticeHistoryPanel } from "../practice/PracticeHistoryPanel";
// El panel derecho, uno solo para toda la app.
//
// La tira de lanzadores está SIEMPRE en el borde derecho; junto a ella (a su izquierda)
// se abre la cara que elijas: el asistente, las páginas del navegador, el esquema de la
// nota, el repaso o el esquema muscular. Solo hay una cara a la vez (ver lib/panelFaces).

import { memo } from "react";
import { useApp } from "../../store/app";
import { ErrorBoundary } from "../common/ErrorBoundary";
import { useAssistant } from "../../store/assistant";
import { useWebPages } from "../../store/webPages";
import { MuscleSchemaPanel } from "./MuscleSchemaPanel";
import { PanelLaunchers } from "./PanelLaunchers";
import { Inspector } from "./Inspector";
import { AssistantPanel } from "./AssistantPanel";
import { WebRail } from "../web/WebRail";
import { ReviewPanel, useReviewPanel } from "../study/ReviewPanel";
import { SourcesPanel, useSourcesPanel } from "../english/SourcesPanel";
import { RecordingsPanel, useRecordingsPanel } from "../english/RecordingsPanel";
import { CodePanel } from "../programming/CodePanel";
import { useCodePanel } from "../../store/codePanel";
import { useSkillsPanel } from "../../store/skillsPanel";
import { SkillsPanel } from "../skills/SkillsPanel";
import { useRegenTasksPanel } from "../../store/regenTasksPanel";
import { useMentor } from "../../store/mentor";
import { useNavState } from "../../store/navState";
import { resolveRoute, useMentorMode } from "../mentor/mentorNav";
import { ExternalTasks } from "../mentor/ExternalTasks";
import { X } from "lucide-react";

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
  } else if (sourcesOpen && module === "notas") {
    faceKey = "sources";
    face = <SourcesPanel />;
  } else if (recordingsOpen && module === "notas") {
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
      {face && <ErrorBoundary key={faceKey} what="El panel derecho">{face}</ErrorBoundary>}
      <PanelLaunchers module={module} planning={planning} />
    </div>
  );
});
