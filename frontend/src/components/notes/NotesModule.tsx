import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { isModuleAvailable, useApp } from "../../store/app";
import { EditorArea } from "./EditorArea";
import { EnglishAudioDialog } from "./EnglishAudio";
import { PropertiesDialog } from "./PropertiesDialog";
import { useCanvas } from "../../store/canvas";
import { CanvasView } from "../canvas/CanvasView";
import { ConceptMapDialog } from "../canvas/ConceptMapDialog";
import { StudyFoldersDialog } from "../study/StudyFoldersDialog";
import { StudySpaceDialog } from "../study/StudySpaceDialog";
import { PracticeProjectDialog } from "../practice/PracticeProjectDialog";

// It travels in the package of the Notes module.
const Explorer = lazy(() => import("./Explorer").then((m) => ({ default: m.Explorer })));

const WIDTH_KEY = "nv.explorer.width";

export function NotesModule() {
  const installed = useApp((s) => s.info !== null && isModuleAvailable("notas", s.info)); // its file may not exist: wait to know
  const explorerOpen = useApp((s) => s.explorerOpen);
  const canvasPath = useCanvas((s) => s.path);
  const openCanvas = useCanvas((s) => s.open);
  const closeCanvas = useCanvas((s) => s.close);
  // The view follows the active tab: a canvas tab loads its board, and moving to
  // any other tab leaves the canvas.
  const activeCanvas = useApp((s) => {
    const t = s.openTabs.find((x) => x.tabId === s.activeTabId);
    return t?.kind === "canvas" ? t.path : null;
  });
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH_KEY)) || 290);
  const widthRef = useRef(width);
  widthRef.current = width;
  const cleanupDrag = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (activeCanvas === canvasPath) return;
    if (activeCanvas) void openCanvas(activeCanvas, () => useApp.getState().activeTabId === `canvas:${activeCanvas}`);
    else if (canvasPath) void closeCanvas();
  }, [activeCanvas, canvasPath, openCanvas, closeCanvas]);

  useEffect(() => () => {
    cleanupDrag.current?.();
  }, []);

  const startResize = (e: React.MouseEvent) => {
    const startX = e.clientX;
    const startW = widthRef.current;
    document.body.style.cursor = "col-resize";
    const move = (ev: MouseEvent) => {
      const next = Math.min(520, Math.max(220, startW + ev.clientX - startX));
      widthRef.current = next;
      setWidth(next);
    };
    const up = () => {
      localStorage.setItem(WIDTH_KEY, String(widthRef.current));
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      cleanupDrag.current = null;
    };
    cleanupDrag.current?.();
    cleanupDrag.current = up;
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  return (
    <div className="flex min-w-0 flex-1">
      {installed && (explorerOpen ? (
        <>
          <Suspense fallback={<div className="flex-none border-r border-line bg-panel" style={{ width }} />}><Explorer width={width} /></Suspense>
          <div
            className="-ml-[3px] w-[5px] flex-none cursor-col-resize hover:bg-accent/40"
            onMouseDown={startResize}
          />
        </>
      ) : (
        <aside
          aria-label="Explorador colapsado"
          className="flex w-10 flex-none flex-col items-center border-r border-line bg-panel py-3 select-none"
        >
          <button
            type="button"
            onClick={() => useApp.getState().toggleExplorer()}
            title="Mostrar explorador (Ctrl+Shift+\)"
            aria-label="Mostrar explorador"
            className="grid h-7 w-7 place-items-center rounded-md text-faint transition-colors hover:bg-hover hover:text-text cursor-pointer"
          >
            <ChevronRight size={14} />
          </button>
        </aside>
      ))}
      {canvasPath ? <CanvasView /> : <EditorArea />}
      {/* El panel derecho vive en el armazón: es el mismo en todas las
          funcionalidades. */}
      <PropertiesDialog />
      <ConceptMapDialog />
      <StudyFoldersDialog />
      <StudySpaceDialog />
      <PracticeProjectDialog />
      <EnglishAudioDialog />
    </div>
  );
}
