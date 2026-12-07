import { BookOpen, Check, X, Dumbbell, Flag, Lock, Network, Star, ZoomIn, ZoomOut, Maximize2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BoardRow } from "./PlanBoard";
import { openTopic, openTopicCanvas, openTopicNote } from "./openTopic";
import { cn } from "../ui";
import { useModuleVisible } from "../ModuleHost";
import { useRouteReview } from "../../store/routeReview";

const LANE_HEIGHT = 300;
const NODE_WIDTH = 180;
const NODE_HEIGHT = 156;
const OVERSCAN_PX = 420;
const UNMEASURED_DIRECT_LIMIT = 80;

/** Un recorrido visual que utiliza los mismos temas y estados de la ruta del Mentor. */
export function InteractiveRoute({ area, rows, onInformative, routes, returnLabel = "Ruta informativa" }: { area: string; rows: readonly BoardRow[]; onInformative: () => void; returnLabel?: string; routes?: { area: string; rows: readonly BoardRow[]; startDay?: number; nodeDays?: (number | undefined)[] }[] }) {
  const current = useMemo(
    () => rows.find((r) => r.found !== false && !r.done && !r.unlockOn) ?? rows.find((r) => !r.done && !r.unlockOn) ?? rows.find((r) => !r.done) ?? rows[rows.length - 1],
    [rows],
  );
  const [selectedPath, setSelectedPath] = useState(current?.folder ?? "");
  const paths = useMemo(() => routes ?? [{ area, rows }], [routes, area, rows]);
  const allRows = useMemo(() => paths.flatMap((path) => path.rows), [paths]);
  const rowIndexByFolder = useMemo(() => {
    const map = new Map<string, { row: BoardRow; index: number }>();
    for (let i = 0; i < allRows.length; i++) {
      const r = allRows[i]!;
      if (!map.has(r.folder)) map.set(r.folder, { row: r, index: i });
    }
    return map;
  }, [allRows]);
  const selectedHit = selectedPath ? rowIndexByFolder.get(selectedPath) : undefined;
  const selected = selectedHit?.row ?? current;
  const rail = useRef<HTMLDivElement>(null);
  const spaceHeld = useRef(false);
  const dragging = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [viewport, setViewport] = useState<{ left: number; top: number; width: number; height: number }>({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  });
  const visible = useModuleVisible();
  const reviewMode = useRouteReview((s) => s.enabled);

  // La geometría muestra cuándo comienza cada camino según la agenda; no crea dependencias.
  const layout = useMemo(() => {
    const offsets: number[] = [];
    const branches: { fromX: number; fromY: number; toX: number; toY: number }[] = [];
    const trackCurrents: Array<string | undefined> = [];
    const doneCounts: number[] = [];
    let currentCoords: { x: number; y: number } | null = null;

    for (let index = 0; index < paths.length; index++) {
      const path = paths[index]!;
      const trackCurrent = path.rows.find((item) => item.found !== false && !item.done && !item.unlockOn) ?? path.rows.find((item) => !item.done && !item.unlockOn) ?? path.rows.find((item) => !item.done);
      trackCurrents.push(trackCurrent?.folder);
      doneCounts.push(path.rows.filter((r) => r.done).length);
      if (index < 2 || path.startDay === undefined) {
        offsets.push(0);
      } else {
        let parent = -1, nodeIndex = -1, bestDay = -1;
        for (let lane = index - 1; lane < index; lane++) {
          paths[lane]?.nodeDays?.forEach((day, node) => {
            if (day !== undefined && day <= path.startDay! && day >= bestDay) { parent = lane; nodeIndex = node; bestDay = day; }
          });
        }
        if (parent < 0) {
          offsets.push(0);
        } else {
          const fromX = 48 + (offsets[parent] ?? 0) + nodeIndex * NODE_WIDTH + NODE_WIDTH / 2;
          const toX = fromX + NODE_WIDTH;
          offsets.push(toX - 48 - NODE_WIDTH / 2);
          branches.push({ fromX, fromY: 40 + parent * LANE_HEIGHT + 102, toX, toY: 40 + index * LANE_HEIGHT + 102 });
        }
      }
      if (!currentCoords && current) {
        const idx = path.rows.findIndex((r) => r.folder === current.folder);
        if (idx >= 0) {
          currentCoords = {
            x: 48 + (offsets[index] ?? 0) + idx * NODE_WIDTH,
            y: 40 + index * LANE_HEIGHT,
          };
        }
      }
    }

    const canvasWidth = Math.max(700, ...paths.map((path, i) => (offsets[i] ?? 0) + path.rows.length * NODE_WIDTH + 160));
    const canvasHeight = Math.max(400, paths.length * LANE_HEIGHT + 80);
    return { offsets, branches, trackCurrents, doneCounts, currentCoords, canvasWidth, canvasHeight };
  }, [paths, current]);

  const syncViewport = useCallback(() => {
    const box = rail.current;
    if (!box) return;
    setViewport((prev) => {
      const next = { left: box.scrollLeft, top: box.scrollTop, width: box.clientWidth, height: box.clientHeight };
      if (prev.left === next.left && prev.top === next.top && prev.width === next.width && prev.height === next.height) {
        return prev;
      }
      return next;
    });
  }, []);

  const scheduleViewportSync = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      syncViewport();
    });
  }, [syncViewport]);

  useEffect(() => () => {
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
  }, []);

  useEffect(() => {
    const box = rail.current;
    if (!box) return;
    syncViewport();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => scheduleViewportSync());
    ro.observe(box);
    return () => ro.disconnect();
  }, [syncViewport, scheduleViewportSync, area]);

  useEffect(() => {
    window.nv?.setInteractiveRouteActive?.(visible);
    if (!visible) return;
    const unsubscribe = window.nv?.onInteractiveRouteZoom?.((action) => {
      setZoom((z) => action === "in" ? Math.min(2.5, +(z + .25).toFixed(2)) : Math.max(.25, +(z - .25).toFixed(2)));
    });
    return () => { unsubscribe?.(); window.nv?.setInteractiveRouteActive?.(false); };
  }, [visible]);

  useEffect(() => {
    const box = rail.current;
    const coords = layout.currentCoords;
    if (box && coords && typeof box.scrollTo === "function") {
      box.scrollTo({ left: Math.max(0, coords.x * zoom - box.clientWidth / 3), top: Math.max(0, coords.y * zoom - 40), behavior: "auto" });
      syncViewport();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area]);

  const completed = useMemo(() => rows.filter((r) => r.done).length, [rows]);

  useEffect(() => {
    if (!visible) {
      spaceHeld.current = false;
      setIsPanning(false);
      dragging.current = null;
      return;
    }
    const down = (event: KeyboardEvent) => { if (event.code === "Space" && !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable))) { spaceHeld.current = true; event.preventDefault(); } };
    const up = (event: KeyboardEvent) => { if (event.code === "Space") { spaceHeld.current = false; setIsPanning(false); dragging.current = null; } };
    const blur = () => { spaceHeld.current = false; setIsPanning(false); dragging.current = null; };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, [visible]);
  useEffect(() => {
    const onZoomKey = (event: KeyboardEvent) => {
      if (!visible || !event.ctrlKey || event.altKey || event.metaKey || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
      if (event.key === "+" || event.key === "=" || event.code === "NumpadAdd") {
        event.preventDefault();
        setZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)));
      } else if (event.key === "-" || event.key === "−" || event.code === "NumpadSubtract") {
        event.preventDefault();
        setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)));
      }
    };
    window.addEventListener("keydown", onZoomKey);
    return () => window.removeEventListener("keydown", onZoomKey);
  }, [visible]);
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        setZoom((z) => Math.min(2.5, Math.max(0.25, +(z + delta).toFixed(2))));
      }
    };
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, []);

  const startPan = (event: React.PointerEvent<HTMLDivElement>) => {
    const isButton = (event.target as HTMLElement).closest("button");
    if (isButton && !spaceHeld.current) return;
    if (event.button !== 0 && event.button !== 1) return;
    const box = rail.current;
    if (!box) return;
    dragging.current = { x: event.clientX, y: event.clientY, left: box.scrollLeft, top: box.scrollTop };
    setIsPanning(true);
    try {
      box.setPointerCapture?.(event.pointerId);
    } catch {
      // ignore
    }
  };
  const pan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragging.current && rail.current) {
      rail.current.scrollLeft = dragging.current.left - (event.clientX - dragging.current.x);
      rail.current.scrollTop = dragging.current.top - (event.clientY - dragging.current.y);
      scheduleViewportSync();
    }
  };
  const endPan = (event?: React.PointerEvent<HTMLDivElement>) => {
    if (event && rail.current) {
      try {
        if (rail.current.hasPointerCapture?.(event.pointerId)) {
          rail.current.releasePointerCapture?.(event.pointerId);
        }
      } catch {
        // ignore
      }
    }
    dragging.current = null;
    setIsPanning(false);
  };

  // Ventana visible en coordenadas del lienzo sin escalar: evita montar cientos de nodos y texturas GPU gigantes (>16 384 px → crash D3D11).
  const hasViewport = viewport.width > 0 && viewport.height > 0;
  const virtualize = hasViewport || allRows.length > UNMEASURED_DIRECT_LIMIT;
  const viewLeft = hasViewport ? (viewport.left - OVERSCAN_PX) / zoom : Math.max(0, (layout.currentCoords?.x ?? 0) - 900);
  const viewRight = hasViewport ? (viewport.left + viewport.width + OVERSCAN_PX) / zoom : viewLeft + 2400;
  const viewTop = hasViewport ? (viewport.top - LANE_HEIGHT) / zoom : 0;
  const viewBottom = hasViewport ? (viewport.top + viewport.height + LANE_HEIGHT) / zoom : 1400;

  // El <svg> de ramas siempre tiene tamaño acotado al viewport (nunca 50 000 px de ancho).
  const svgWorldLeft = virtualize ? Math.max(0, Math.floor(viewLeft)) : 0;
  const svgWorldTop = virtualize ? Math.max(0, Math.floor(viewTop)) : 0;
  const svgWorldW = virtualize
    ? Math.max(1, Math.min(layout.canvasWidth + 128 - svgWorldLeft, Math.ceil(viewRight - svgWorldLeft)))
    : layout.canvasWidth + 128;
  const svgWorldH = virtualize
    ? Math.max(1, Math.min(layout.canvasHeight - svgWorldTop, Math.ceil(viewBottom - svgWorldTop)))
    : layout.canvasHeight;
  const visibleBranches = layout.branches.filter(
    (b) =>
      Math.max(b.fromX, b.toX) >= svgWorldLeft - 120 &&
      Math.min(b.fromX, b.toX) <= svgWorldLeft + svgWorldW + 120 &&
      Math.max(b.fromY, b.toY) >= svgWorldTop - 40 &&
      Math.min(b.fromY, b.toY) <= svgWorldTop + svgWorldH + 40,
  );
  const selectedIndex = selected ? (rowIndexByFolder.get(selected.folder)?.index ?? -1) : -1;
  const { missingCount, theoryOnlyCount } = useMemo(() => {
    let missing = 0;
    let theoryOnly = 0;
    for (const r of allRows) {
      if (r.found === false) missing++;
      else if (r.hasTheory === true && r.hasPractice === false) theoryOnly++;
    }
    return { missingCount: missing, theoryOnlyCount: theoryOnly };
  }, [allRows]);

  const selectedMissing = selected?.found === false;
  const selectedTheoryOnly = !!selected && selected.found !== false && selected.hasTheory === true && selected.hasPractice === false;
  const selectedPracticeOnly = !!selected && selected.found !== false && selected.hasTheory === false && selected.hasPractice === true;
  const selectedLocked = !!selected?.unlockOn;
  const canOpenTheory = !!selected && (reviewMode || (!selectedLocked && !selectedMissing && !selectedPracticeOnly));
  const canOpenCanvas = !!selected && (reviewMode || (!selectedLocked && !selectedMissing));
  const canOpenPractice = !!selected && (reviewMode || (!selectedLocked && !selectedMissing && !selectedTheoryOnly));

  return (
    <section className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-panel" data-testid="interactive-route">
      <header className="relative z-20 flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-card px-3 py-2">
        <div className="min-w-[130px] flex-1">
          <h2 className="font-bold text-text">Sincronía · {area}</h2>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-dim">
            <span>{completed} de {rows.length} temas completados · Arrastra para moverte</span>
            {(missingCount > 0 || theoryOnlyCount > 0) && (
              <span className="inline-flex flex-wrap items-center gap-1.5" data-testid="route-health-summary">
                {missingCount > 0 && <span className="rounded-full bg-danger/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-danger">{missingCount} sin crear</span>}
                {theoryOnlyCount > 0 && <span className="rounded-full bg-warn/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-warn">{theoryOnlyCount} solo teoría</span>}
              </span>
            )}
          </p>
        </div>
        <button type="button" onClick={onInformative} className="rounded-lg border border-line px-3 py-2 text-sm text-text">{returnLabel}</button>
        <button type="button" onClick={() => setZoom(z => Math.max(.25, +(z - .25).toFixed(2)))} aria-label="Alejar" className="p-2"><ZoomOut size={18}/></button>
        <button type="button" onClick={() => setZoom(1)} aria-label="Restablecer zoom" className="p-2"><Maximize2 size={18}/></button>
        <button type="button" onClick={() => setZoom(z => Math.min(2.5, +(z + .25).toFixed(2)))} aria-label="Acercar" className="p-2"><ZoomIn size={18}/></button>
      </header>
      {allRows.length === 0 ? <p className="p-28 text-dim">Esta área todavía no tiene temas en su ruta.</p> : <>
        <div ref={rail} tabIndex={0} role="region" aria-label={`Lienzo del recorrido de ${area}. Arrastra para desplazarte`} onScroll={scheduleViewportSync} onPointerDown={startPan} onPointerMove={pan} onPointerUp={endPan} onPointerCancel={endPan} className={cn("relative min-h-0 flex-1 overflow-auto bg-panel focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent", isPanning ? "cursor-grabbing select-none" : "cursor-grab")} data-testid="route-rail">
          <div className="relative" style={{ width: (layout.canvasWidth + 128) * zoom, height: layout.canvasHeight * zoom }}>
            {visibleBranches.length > 0 && (
              <svg
                aria-hidden="true"
                className="pointer-events-none absolute"
                style={{ left: svgWorldLeft * zoom, top: svgWorldTop * zoom }}
                width={Math.max(1, Math.round(svgWorldW * zoom))}
                height={Math.max(1, Math.round(svgWorldH * zoom))}
                viewBox={`${svgWorldLeft} ${svgWorldTop} ${svgWorldW} ${svgWorldH}`}
              >
                {visibleBranches.map((branch, index) => (
                  <path key={index} d={`M ${branch.fromX} ${branch.fromY} C ${branch.fromX + 100} ${branch.fromY}, ${branch.toX - 100} ${branch.toY}, ${branch.toX} ${branch.toY}`} fill="none" stroke="var(--nv-accent)" strokeWidth="6" strokeOpacity=".7" />
                ))}
              </svg>
            )}
            {paths.map((path, sectionIndex) => {
              const laneTop = 40 + sectionIndex * LANE_HEIGHT;
              if (virtualize && (laneTop + LANE_HEIGHT < viewTop || laneTop > viewBottom)) return null;
              const laneLeft = 48 + (layout.offsets[sectionIndex] ?? 0);
              const trackCurrentFolder = layout.trackCurrents[sectionIndex];
              const startIdx = virtualize ? Math.max(0, Math.floor((viewLeft - laneLeft) / NODE_WIDTH)) : 0;
              const endIdx = virtualize ? Math.min(path.rows.length - 1, Math.ceil((viewRight - laneLeft) / NODE_WIDTH)) : path.rows.length - 1;
              if (virtualize && endIdx < startIdx) return null;
              const slice = path.rows.slice(startIdx, endIdx + 1);
              return (
                <section key={`${path.area}-${sectionIndex}`} aria-label={`Ruta de ${path.area}`}>
                  <h4
                    className="absolute inline-flex whitespace-nowrap rounded-full border border-accent/30 bg-accent-soft px-4 py-2 text-sm font-bold text-accent-text"
                    style={{
                      left: Math.max(laneLeft, virtualize ? Math.min(laneLeft + Math.max(0, path.rows.length - 1) * NODE_WIDTH, viewLeft + OVERSCAN_PX / zoom) : laneLeft) * zoom,
                      top: laneTop * zoom,
                      transform: zoom === 1 ? undefined : `scale(${zoom})`,
                      transformOrigin: "top left",
                    }}
                  >
                    <span className="mr-2 font-mono text-xs opacity-70">{String(sectionIndex + 1).padStart(2, "0")}</span>
                    {path.area} · {layout.doneCounts[sectionIndex]}/{path.rows.length}
                  </h4>
                  <ol aria-label={`Temas de ${path.area} en orden`}>
                    {slice.map((row, localIdx) => {
                      const index = startIdx + localIdx;
                      const active = row.folder === selected?.folder;
                      const isCurrent = row.folder === trackCurrentFolder;
                      const locked = !!row.unlockOn;
                      const isMissing = row.found === false;
                      const isTheoryOnly = !isMissing && row.hasTheory === true && row.hasPractice === false;
                      const isPracticeOnly = !isMissing && row.hasTheory === false && row.hasPractice === true;
                      const contentState = isMissing ? "missing" : isTheoryOnly ? "theory-only" : isPracticeOnly ? "practice-only" : "ready";
                      const label = isMissing
                        ? "No creado todavía"
                        : isTheoryOnly && !row.done
                          ? "Solo teoría"
                          : row.done
                            ? "Completado"
                            : locked
                              ? (reviewMode ? "Revisión" : "Bloqueado")
                              : isCurrent
                                ? "Continuar"
                                : "Pendiente";
                      const subLabel = isMissing
                        ? "Sin archivos en la bóveda"
                        : isTheoryOnly && !row.done
                          ? "Falta práctica"
                          : isPracticeOnly && !row.done
                            ? "Sin nota de teoría"
                            : row.done
                              ? "Completado"
                              : `${Math.max(0, Math.min(100, row.pct ?? 0))}% de avance`;
                      const nodeLeft = laneLeft + index * NODE_WIDTH;
                      const nodeTop = laneTop + 56;
                      return (
                        <li
                          key={row.folder}
                          className="absolute flex flex-col items-center text-center"
                          style={{
                            left: nodeLeft * zoom,
                            top: nodeTop * zoom,
                            width: NODE_WIDTH,
                            height: NODE_HEIGHT,
                            transform: zoom === 1 ? undefined : `scale(${zoom})`,
                            transformOrigin: "top left",
                          }}
                          data-testid="route-node"
                          data-state={row.done ? "done" : locked ? "locked" : isCurrent ? "current" : "pending"}
                          data-content={contentState}
                        >
                          {index < path.rows.length - 1 && <span aria-hidden className={cn("absolute left-1/2 top-[54px] h-1 w-full rounded-full", row.done ? "bg-accent" : "bg-line-strong")} />}
                          <span className={cn("relative z-10 mb-2 min-h-5 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide", isMissing ? "text-danger" : isTheoryOnly && !row.done ? "bg-warn/15 text-warn" : isCurrent && !row.done ? "bg-accent-soft text-accent-text" : "text-faint")}>{row.title.match(/^2\.1\.3(?:\s|$)/) && !isMissing ? "Aviso · " : ""}{label}</span>
                          <button type="button" aria-pressed={active} aria-current={isCurrent ? "step" : undefined} aria-label={`${index + 1} de ${path.rows.length}: ${row.title}. ${label}${row.pct ? `, ${row.pct}% de avance` : ""}`} onClick={() => setSelectedPath(row.folder)} className={cn("relative z-10 grid h-16 w-16 place-items-center rounded-full border-4 shadow-sm transition-transform hover:-translate-y-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent", isMissing ? "border-danger/60 bg-panel text-danger" : isTheoryOnly && !row.done ? "border-warn/60 bg-panel text-warn" : row.done ? "border-mint/50 bg-mint text-bg" : isCurrent && !locked ? "border-accent/45 bg-accent text-white" : "border-line-strong bg-panel text-faint", active && "ring-4 ring-accent/30")}>{isMissing ? <X size={26} aria-hidden /> : isTheoryOnly && !row.done ? <BookOpen size={24} aria-hidden /> : row.done ? <Check size={26} strokeWidth={3} aria-hidden /> : locked && !reviewMode ? <Lock size={22} aria-hidden /> : <Star size={25} fill="currentColor" aria-hidden />}</button>
                          <span className="mt-3 px-2 text-[12.5px] font-semibold leading-snug text-text">{row.title}{row.revisionAddedAt && <span className="ml-1 rounded bg-mint/10 px-1 text-[10px] text-mint">Nuevo</span>}</span>
                          <span className={cn("mt-1 font-mono text-[10px]", isMissing ? "text-danger/80" : isTheoryOnly && !row.done ? "text-warn" : "text-faint")}>{subLabel}</span>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              );
            })}
          </div>
        </div>
        {selected && <section className="relative z-20 flex max-h-[35%] shrink-0 flex-wrap items-center gap-2 overflow-y-auto border-t border-line bg-card px-3 py-2" aria-live="polite" data-testid="route-selected">
          <span className="hidden h-10 w-10 flex-none sm:grid place-items-center rounded-2xl bg-accent-soft text-accent-text"><Flag size={22} aria-hidden /></span>
          <div className="min-w-0 flex-1 basis-40">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-faint">
              Estación {selectedIndex + 1} de {allRows.length}
              {selected.outdated && !selectedMissing && <span className="ml-2 rounded bg-warn/15 px-1.5 py-0.5 text-warn">Práctica desactualizada</span>}
            </p>
            <h3 className="mt-1 break-words text-[17px] font-bold text-text">{selected.title}</h3>
            <p className="mt-1 text-[13px] text-dim">
              {selectedMissing
                ? "Todavía no tiene archivos en la bóveda (ni nota de teoría ni práctica). Créalo desde Planeación → Temas por área."
                : selectedTheoryOnly
                  ? "Ya tiene nota de teoría en la bóveda: puedes leerla ahora. Falta generar su archivo .practica para practicar."
                  : selectedPracticeOnly
                    ? "Tiene archivo de práctica, pero todavía falta la nota de teoría (.md)."
                    : selected.unlockOn
                      ? (reviewMode ? `Modo editor: acceso de revisión; sigue bloqueado hasta completar ${selected.unlockOn}.` : `Disponible cuando se complete la ruta anterior (${selected.unlockOn}).`)
                      : selected.done
                        ? "Tema completado. Puedes repasarlo cuando quieras."
                        : `${Math.max(0, Math.min(100, selected.pct ?? 0))}% de avance en este tema.`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!canOpenTheory} title={selectedPracticeOnly ? "Falta crear la nota de teoría (.md) de este tema" : undefined} onClick={() => void openTopicNote(selected.folder)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-line-strong px-4 text-[13px] font-semibold text-text hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"><BookOpen size={16} aria-hidden /> Ver teoría</button>
            <button type="button" disabled={!canOpenCanvas} title={selectedMissing ? "Todavía no tiene archivos en la bóveda" : "Abrir el mapa conceptual (.canvas) de este tema"} onClick={() => void openTopicCanvas(selected.folder)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-line-strong px-4 text-[13px] font-semibold text-text hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"><Network size={16} aria-hidden /> Ver canvas explicativo</button>
            <button type="button" disabled={!canOpenPractice} title={selectedTheoryOnly ? "Falta crear el archivo de práctica (.practica) de este tema" : undefined} onClick={() => void openTopic(selected.folder)} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-accent px-4 text-[13px] font-semibold text-white hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"><Dumbbell size={16} aria-hidden /> Practicar</button>
          </div>
        </section>}
      </>}
    </section>
  );
}
