/**
 * Vertical Top-Down Decision Flowchart & Process Flow Project Map ("Mapa de Proyectos").
 * - Single-screen 2D pan/zoom Blueprint canvas with colored ports, smooth vertical Bezier wires,
 *   decision gates, cross-area integration bridges, and final capstone convergence.
 * - Focus-in-Place filtering: General Path, Area, and Subarea dim non-matching nodes in place
 *   and smoothly center the viewport without navigating to another screen.
 * - Docked Right Inspector with deliverables, upstream/downstream navigation, SDD link hint,
 *   and 3-channel (Agent / Web Chat / API) task & verification prompt tools.
 */

import {
  Check,
  Compass,
  Copy,
  Flag,
  FolderGit2,
  GitBranch,
  GitMerge,
  Layers,
  List,
  Lock,
  Maximize2,
  Rocket,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AreaPracticeView } from "../../lib/areaPracticeView";
import { copyText } from "../../lib/clipboard";
import {
  buildProjectGraph,
  buildProjectNodeGeneratePrompt,
  buildProjectNodeVerifyPrompt,
  computeFocusedNodeIds,
  type ProjectEdgeKind,
  type ProjectGraphEdge,
  type ProjectGraphNode,
  type ProjectNodeKind,
} from "../../lib/projectGraph";
import type { MentorPlan } from "../../lib/types";
import { useApp } from "../../store/app";
import { useMentorTesting } from "../../store/mentorTesting";
import { useSettingsDialog } from "../settings/SettingsDialog";
import { cn } from "../ui";

function kindIcon(kind: ProjectNodeKind) {
  switch (kind) {
    case "start":
      return Rocket;
    case "decision":
      return GitBranch;
    case "integration":
      return GitMerge;
    case "capstone":
      return Flag;
    default:
      return Layers;
  }
}

function kindLabel(kind: ProjectNodeKind): string {
  switch (kind) {
    case "start":
      return "Inicio";
    case "decision":
      return "Decisión";
    case "integration":
      return "Integración";
    case "capstone":
      return "Hito Final";
    default:
      return "Incremento";
  }
}

function edgeStroke(kind: ProjectEdgeKind, highlighted: boolean): string {
  if (!highlighted) return "rgba(148,163,184,0.16)";
  switch (kind) {
    case "decision_yes":
      return "#34d399";
    case "decision_no":
      return "#f59e0b";
    case "integration":
      return "#22d3ee";
    default:
      return "#818cf8";
  }
}

/** Smooth vertical Top-Down cubic Bezier (or clean right-side feedback arc for decision_no loops). */
function edgePath(from: ProjectGraphNode, to: ProjectGraphNode, edge: ProjectGraphEdge): { d: string; midX: number; midY: number } {
  const sx = from.x + from.width / 2;
  const sy = from.y + from.height;
  const tx = to.x + to.width / 2;
  const ty = to.y;

  // Upward feedback loop (e.g. QA Decision -> Fix back to Integration)
  if (edge.kind === "decision_no" || ty <= sy) {
    const rx = Math.max(from.x + from.width, to.x + to.width) + 74;
    const fy = from.y + from.height / 2;
    const ey = to.y + to.height / 2;
    const d = `M ${from.x + from.width} ${fy} C ${rx} ${fy}, ${rx} ${ey}, ${to.x + to.width} ${ey}`;
    return { d, midX: rx - 10, midY: (fy + ey) / 2 };
  }

  const dy = Math.max(40, (ty - sy) * 0.52);
  const d = `M ${sx} ${sy} C ${sx} ${sy + dy}, ${tx} ${ty - dy}, ${tx} ${ty}`;
  return { d, midX: (sx + tx) / 2, midY: (sy + ty) / 2 };
}

export function ProjectBlueprintMap({
  plan,
  areas,
  onOpenKata,
  onProjects,
  onClassicList,
}: {
  plan: MentorPlan;
  areas: AreaPracticeView[];
  onOpenKata: (areaId: string, date: string) => void;
  onProjects: () => void;
  onClassicList?: () => void;
}) {
  const toast = useApp((s) => s.toast);
  const testingMode = useMentorTesting((s) => s.enabled);
  const openSettings = useSettingsDialog((s) => s.set);

  const graph = useMemo(() => buildProjectGraph(plan, areas), [plan, areas]);
  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);

  const [focusArea, setFocusArea] = useState<string>("all");
  const [focusSubarea, setFocusSubarea] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string>(() => graph.currentNodeIds[0] ?? graph.nodes[0]?.id ?? "");
  const [zoom, setZoom] = useState<number>(0.86);
  const [panning, setPanning] = useState(false);

  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const focusedIds = useMemo(
    () => computeFocusedNodeIds(graph, focusArea, focusSubarea),
    [graph, focusArea, focusSubarea],
  );

  const activeAreaFilter = useMemo(
    () => graph.areas.find((a) => a.id === focusArea) ?? null,
    [graph.areas, focusArea],
  );

  const selectedNode = nodeMap.get(selectedId) ?? graph.nodes[0] ?? null;

  const upstreamNodes = useMemo(() => {
    if (!selectedNode) return [];
    return graph.edges
      .filter((e) => e.to === selectedNode.id)
      .map((e) => ({ edge: e, node: nodeMap.get(e.from) }))
      .filter((x): x is { edge: ProjectGraphEdge; node: ProjectGraphNode } => Boolean(x.node));
  }, [graph.edges, nodeMap, selectedNode]);

  const downstreamNodes = useMemo(() => {
    if (!selectedNode) return [];
    return graph.edges
      .filter((e) => e.from === selectedNode.id)
      .map((e) => ({ edge: e, node: nodeMap.get(e.to) }))
      .filter((x): x is { edge: ProjectGraphEdge; node: ProjectGraphNode } => Boolean(x.node));
  }, [graph.edges, nodeMap, selectedNode]);

  const centerOnNodes = useCallback(
    (ids: Iterable<string>, targetZoom?: number) => {
      const el = viewportRef.current;
      if (!el) return;
      const list = [...ids].map((id) => nodeMap.get(id)).filter((n): n is ProjectGraphNode => Boolean(n));
      if (!list.length) return;
      const z = targetZoom ?? zoom;
      const minX = Math.min(...list.map((n) => n.x));
      const maxX = Math.max(...list.map((n) => n.x + n.width));
      const minY = Math.min(...list.map((n) => n.y));
      const maxY = Math.max(...list.map((n) => n.y + n.height));
      const cx = ((minX + maxX) / 2) * z;
      const cy = ((minY + maxY) / 2) * z;
      el.scrollTo({
        left: Math.max(0, cx - el.clientWidth / 2),
        top: Math.max(0, cy - el.clientHeight / 2),
        behavior: "smooth",
      });
    },
    [nodeMap, zoom],
  );

  const handleSelectArea = (areaId: string) => {
    setFocusArea(areaId);
    setFocusSubarea("");
    const nextFocused = computeFocusedNodeIds(graph, areaId, "");
    const first = graph.nodes.find((n) => nextFocused.has(n.id) && (areaId === "all" || n.areaId === areaId));
    if (first) setSelectedId(first.id);
    requestAnimationFrame(() => centerOnNodes(nextFocused));
  };

  const handleSelectSubarea = (subareaId: string) => {
    const nextSub = focusSubarea === subareaId ? "" : subareaId;
    setFocusSubarea(nextSub);
    const nextFocused = computeFocusedNodeIds(graph, focusArea, nextSub);
    const exact = graph.nodes.find((n) => n.areaId === focusArea && n.subareaId === nextSub);
    if (exact) setSelectedId(exact.id);
    requestAnimationFrame(() => centerOnNodes(nextFocused));
  };

  const handleFitAll = () => {
    const el = viewportRef.current;
    if (!el) return;
    const zx = (el.clientWidth - 48) / Math.max(1, graph.bounds.width);
    const zy = (el.clientHeight - 48) / Math.max(1, graph.bounds.height);
    const nextZoom = Math.max(0.45, Math.min(1.0, Math.min(zx, zy)));
    setZoom(Number(nextZoom.toFixed(2)));
    requestAnimationFrame(() => centerOnNodes(graph.nodes.map((n) => n.id), nextZoom));
  };

  useEffect(() => {
    const timer = setTimeout(() => centerOnNodes(graph.currentNodeIds), 60);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.id]);

  const copyPrompt = async (kind: "generate" | "verify", channel: "agent" | "web") => {
    if (!selectedNode) return;
    const text =
      kind === "generate"
        ? buildProjectNodeGeneratePrompt(plan.name || plan.id, selectedNode, channel)
        : buildProjectNodeVerifyPrompt(plan.name || plan.id, selectedNode, channel);
    const ok = await copyText(text);
    toast(
      ok ? "info" : "error",
      ok
        ? `Prompt de ${kind === "generate" ? "generación" : "verificación"} (${channel === "agent" ? "Agente" : "Chat Web"}) copiado.`
        : "No se pudo copiar el prompt.",
    );
  };

  return (
    <section
      className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-bg"
      data-testid="project-blueprint-map"
    >
      {/* Top Toolbar: Title, Testing Mode Pill, Focus-in-Place Area & Subarea Filters */}
      <header className="flex flex-none flex-col gap-2 border-b border-line bg-panel/95 px-4 py-3 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-accent/15 text-accent-text">
              <GitMerge size={15} />
            </span>
            <div>
              <h1 className="text-[14.5px] font-bold leading-tight text-text">
                Mapa de Proyectos · Blueprint Vertical
              </h1>
              <p className="text-[11px] text-dim">
                {graph.progress.done}/{graph.progress.total} nodos ({graph.progress.pct}%) · Decision Flowchart &amp; Process Flow en una sola pantalla
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {testingMode && (
              <button
                type="button"
                data-testid="project-map-testing-pill"
                onClick={() => openSettings(true)}
                className="rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25"
              >
                Modo testing activo (sin guardado)
              </button>
            )}
            <button
              type="button"
              onClick={() => centerOnNodes(graph.currentNodeIds)}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] text-text hover:bg-hover"
              title="Centrar en mi punto actual"
            >
              <Compass size={13} /> Mi posición
            </button>
            <button
              type="button"
              onClick={handleFitAll}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] text-text hover:bg-hover"
              title="Encuadrar todo el mapa"
            >
              <Maximize2 size={13} /> Encuadrar
            </button>
            <div className="flex items-center rounded-lg border border-line bg-card">
              <button
                type="button"
                aria-label="Alejar mapa"
                onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.1).toFixed(2))))}
                className="px-2 py-1 text-dim hover:text-text"
              >
                <ZoomOut size={13} />
              </button>
              <span className="px-1.5 font-mono text-[11px] text-dim">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                aria-label="Acercar mapa"
                onClick={() => setZoom((z) => Math.min(1.35, Number((z + 0.1).toFixed(2))))}
                className="px-2 py-1 text-dim hover:text-text"
              >
                <ZoomIn size={13} />
              </button>
            </div>
            {onClassicList && (
              <button
                type="button"
                data-testid="project-map-classic-btn"
                onClick={onClassicList}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] text-dim hover:bg-hover hover:text-text"
              >
                <List size={13} /> Lista
              </button>
            )}
          </div>
        </div>

        {/* Focus-in-Place: Camino General + Areas */}
        <nav className="flex flex-wrap items-center gap-1.5" aria-label="Enfoque de área en el mapa">
          <button
            type="button"
            data-testid="focus-area-all"
            aria-pressed={focusArea === "all"}
            onClick={() => handleSelectArea("all")}
            className={cn(
              "rounded-full border px-3 py-1 text-[11.5px] font-medium transition",
              focusArea === "all"
                ? "border-accent bg-accent text-white"
                : "border-line bg-card text-dim hover:border-line-strong hover:text-text",
            )}
          >
            Camino General ({graph.nodes.length})
          </button>
          {graph.areas.map((a) => {
            const active = focusArea === a.id;
            return (
              <button
                key={a.id}
                type="button"
                data-testid={`focus-area-${a.id}`}
                aria-pressed={active}
                onClick={() => handleSelectArea(a.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-medium transition",
                  active
                    ? "border-accent bg-accent/20 text-text"
                    : "border-line bg-card text-dim hover:border-line-strong hover:text-text",
                )}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: a.color }} />
                {a.label}
              </button>
            );
          })}
        </nav>

        {/* Subarea Focus-in-Place pills when an Area is selected */}
        {activeAreaFilter && activeAreaFilter.subareas.length > 0 && (
          <nav
            className="flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2"
            aria-label={`Subáreas de ${activeAreaFilter.label}`}
            data-testid="focus-subareas-bar"
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">
              Subáreas ({activeAreaFilter.label}):
            </span>
            <button
              type="button"
              aria-pressed={!focusSubarea}
              onClick={() => handleSelectSubarea("")}
              className={cn(
                "rounded-md border px-2.5 py-0.5 text-[11px] transition",
                !focusSubarea
                  ? "border-accent/60 bg-accent/15 text-accent-text"
                  : "border-line bg-card text-dim hover:text-text",
              )}
            >
              Todas
            </button>
            {activeAreaFilter.subareas.map((sub) => {
              const active = focusSubarea === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  data-testid={`focus-subarea-${sub.id}`}
                  aria-pressed={active}
                  onClick={() => handleSelectSubarea(sub.id)}
                  className={cn(
                    "rounded-md border px-2.5 py-0.5 text-[11px] transition",
                    active
                      ? "border-accent bg-accent text-white"
                      : "border-line bg-card text-dim hover:border-line-strong hover:text-text",
                  )}
                >
                  {sub.label}
                </button>
              );
            })}
          </nav>
        )}
      </header>

      {/* Main Split: 2D Vertical Blueprint Canvas + Docked Right Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* 2D Pan/Zoom Flowchart Canvas */}
        <div
          ref={viewportRef}
          data-testid="project-blueprint-canvas"
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            const el = viewportRef.current;
            if (!el) return;
            dragRef.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
            setPanning(true);
          }}
          onMouseMove={(e) => {
            const d = dragRef.current;
            const el = viewportRef.current;
            if (!d || !el) return;
            el.scrollLeft = d.left - (e.clientX - d.x);
            el.scrollTop = d.top - (e.clientY - d.y);
          }}
          onMouseUp={() => {
            dragRef.current = null;
            setPanning(false);
          }}
          onMouseLeave={() => {
            dragRef.current = null;
            setPanning(false);
          }}
          className={cn(
            "relative min-h-0 flex-1 overflow-auto select-none",
            panning ? "cursor-grabbing" : "cursor-grab",
          )}
          style={{
            backgroundImage: "radial-gradient(rgba(148,163,184,0.18) 1px, transparent 1px)",
            backgroundSize: "22px 22px",
          }}
        >
          <div
            style={{
              width: Math.round(graph.bounds.width * zoom),
              height: Math.round(graph.bounds.height * zoom),
              position: "relative",
            }}
          >
            <div
              style={{
                width: graph.bounds.width,
                height: graph.bounds.height,
                transform: `scale(${zoom})`,
                transformOrigin: "top left",
                position: "relative",
              }}
            >
              {/* SVG Edges Layer */}
              <svg
                width={graph.bounds.width}
                height={graph.bounds.height}
                className="pointer-events-none absolute inset-0 overflow-visible"
              >
                {graph.edges.map((edge) => {
                  const from = nodeMap.get(edge.from);
                  const to = nodeMap.get(edge.to);
                  if (!from || !to) return null;
                  const highlighted = focusedIds.has(from.id) && focusedIds.has(to.id);
                  const { d, midX, midY } = edgePath(from, to, edge);
                  const stroke = edgeStroke(edge.kind, highlighted);
                  return (
                    <g key={edge.id}>
                      <path
                        d={d}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={highlighted ? (edge.kind === "integration" ? 2.6 : 2) : 1.4}
                        strokeDasharray={edge.kind === "decision_no" ? "6 4" : undefined}
                      />
                      {edge.label && highlighted && (
                        <g transform={`translate(${midX}, ${midY})`}>
                          <rect
                            x={-Math.max(32, edge.label.length * 3.8 + 10)}
                            y={-10}
                            width={Math.max(64, edge.label.length * 7.6 + 20)}
                            height={20}
                            rx={10}
                            fill="#0f172a"
                            stroke={stroke}
                            strokeWidth={1}
                          />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#e2e8f0"
                            fontSize={10.5}
                            fontFamily="monospace"
                          >
                            {edge.label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Blueprint Nodes Layer */}
              {graph.nodes.map((node) => {
                const Icon = kindIcon(node.kind);
                const isFocused = focusedIds.has(node.id);
                const isSelected = selectedNode?.id === node.id;
                const isCurrent = node.status === "current";
                const isDecision = node.kind === "decision";
                return (
                  <button
                    key={node.id}
                    type="button"
                    data-testid={`project-node-${node.id}`}
                    data-focused={isFocused ? "true" : "false"}
                    onClick={() => setSelectedId(node.id)}
                    style={{
                      left: node.x,
                      top: node.y,
                      width: node.width,
                      minHeight: node.height,
                      borderColor: isSelected
                        ? "#818cf8"
                        : isFocused
                          ? `${node.color}88`
                          : "rgba(148,163,184,0.2)",
                    }}
                    className={cn(
                      "absolute flex flex-col rounded-xl border bg-card/95 text-left shadow-lg transition-all duration-200",
                      isFocused ? "opacity-100" : "opacity-20 hover:opacity-75",
                      isSelected && "ring-2 ring-accent/70 shadow-xl",
                      isCurrent && isFocused && "ring-2 ring-emerald-400/50",
                      isDecision && "border-dashed",
                    )}
                  >
                    {/* Input Port (top center) */}
                    {node.kind !== "start" && (
                      <span
                        className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full border-2 border-bg"
                        style={{ backgroundColor: node.color }}
                      />
                    )}

                    {/* Node Header Band */}
                    <div
                      className="flex items-center justify-between gap-1.5 rounded-t-[10px] border-b border-line/70 px-3 py-1.5"
                      style={{ backgroundColor: `${node.color}1f` }}
                    >
                      <span className="inline-flex items-center gap-1.5 truncate text-[10.5px] font-semibold uppercase tracking-wider text-text">
                        <Icon size={12} style={{ color: node.color }} />
                        {kindLabel(node.kind)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono text-dim">
                        {node.status === "done" && <Check size={11} className="text-emerald-400" />}
                        {node.status === "locked" && <Lock size={10} className="text-faint" />}
                        {node.estimatedWindow}
                      </span>
                    </div>

                    {/* Node Body */}
                    <div className="flex flex-1 flex-col justify-between gap-1 px-3 py-2">
                      <p className="line-clamp-2 text-[12.5px] font-semibold leading-snug text-text">
                        {node.title}
                      </p>
                      <div className="flex items-center justify-between gap-1 text-[10.5px] text-dim">
                        <span className="truncate">{node.areaLabel}</span>
                        {isCurrent && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-300">
                            AQUÍ
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Output Port (bottom center) */}
                    {node.kind !== "capstone" && (
                      <span
                        className="absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full border-2 border-bg"
                        style={{ backgroundColor: node.color }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Docked Right Node Inspector */}
        {selectedNode && (
          <aside
            data-testid="project-node-inspector"
            className="flex w-[340px] flex-none flex-col gap-3 overflow-y-auto border-l border-line bg-panel p-4"
          >
            <div className="space-y-1 border-b border-line pb-3">
              <div className="flex items-center justify-between gap-2">
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                  style={{ backgroundColor: `${selectedNode.color}22`, color: selectedNode.color }}
                >
                  {kindLabel(selectedNode.kind)} · {selectedNode.areaLabel}
                </span>
                <span className="font-mono text-[10.5px] text-dim">{selectedNode.estimatedWindow}</span>
              </div>
              <h2 className="text-[15px] font-bold text-text">{selectedNode.title}</h2>
              {selectedNode.subareaLabel && (
                <p className="text-[11.5px] text-accent-text">Subárea: {selectedNode.subareaLabel}</p>
              )}
              <p className="pt-1 text-[12px] leading-relaxed text-dim">{selectedNode.description}</p>
            </div>

            {/* Deliverables */}
            <div className="space-y-1.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                Entregables reales del nodo
              </h3>
              <ul className="space-y-1.5 text-[12px] text-text">
                {selectedNode.deliverables.map((d) => (
                  <li key={d} className="flex items-start gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5">
                    <span className="mt-1 h-1.5 w-1.5 flex-none rounded-full bg-accent" />
                    <span>{d}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Upstream / Downstream Connections */}
            {(upstreamNodes.length > 0 || downstreamNodes.length > 0) && (
              <div className="space-y-2 border-t border-line pt-3">
                {upstreamNodes.length > 0 && (
                  <div>
                    <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                      Viene de ({upstreamNodes.length})
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {upstreamNodes.map(({ node }) => (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => {
                            setSelectedId(node.id);
                            centerOnNodes([node.id]);
                          }}
                          className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] text-dim hover:border-accent hover:text-text"
                        >
                          ← {node.title}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {downstreamNodes.length > 0 && (
                  <div>
                    <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                      Desbloquea ({downstreamNodes.length})
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {downstreamNodes.map(({ node, edge }) => (
                        <button
                          key={`${edge.id}-${node.id}`}
                          type="button"
                          onClick={() => {
                            setSelectedId(node.id);
                            centerOnNodes([node.id]);
                          }}
                          className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] text-dim hover:border-accent hover:text-text"
                        >
                          → {node.title}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SDD & Skill Gym Hints */}
            <div className="space-y-2 rounded-xl border border-line bg-card p-3 text-[11.5px]">
              <p className="text-text">
                <strong className="text-accent-text">SDD:</strong> {selectedNode.sddHint}
              </p>
              <p className="text-dim">
                <strong className="text-text">Entrenamiento previo:</strong> {selectedNode.skillGymHint}
              </p>
            </div>

            {/* 3-Channel Generation & Verification */}
            <div className="space-y-2 border-t border-line pt-3">
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
                <Sparkles size={12} className="text-accent-text" />
                Generar y Verificar (3 Canales)
              </h3>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="project-node-gen-agent"
                  onClick={() => void copyPrompt("generate", "agent")}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 py-1.5 text-[11px] font-medium text-text hover:bg-hover"
                >
                  <Copy size={11} /> Spec · Agente
                </button>
                <button
                  type="button"
                  data-testid="project-node-gen-web"
                  onClick={() => void copyPrompt("generate", "web")}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 py-1.5 text-[11px] font-medium text-text hover:bg-hover"
                >
                  <Copy size={11} /> Spec · Web
                </button>
                <button
                  type="button"
                  data-testid="project-node-verify-agent"
                  onClick={() => void copyPrompt("verify", "agent")}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-accent/40 bg-accent/15 px-2 py-1.5 text-[11px] font-medium text-accent-text hover:bg-accent/25"
                >
                  <Copy size={11} /> Verificar · Agente
                </button>
                <button
                  type="button"
                  data-testid="project-node-verify-web"
                  onClick={() => void copyPrompt("verify", "web")}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-accent/40 bg-accent/15 px-2 py-1.5 text-[11px] font-medium text-accent-text hover:bg-accent/25"
                >
                  <Copy size={11} /> Verificar · Web
                </button>
              </div>
            </div>

            {/* Project / Kata Actions */}
            <div className="mt-auto flex flex-col gap-1.5 border-t border-line pt-3">
              {selectedNode.kataDate && selectedNode.areaId !== "all" && (
                <button
                  type="button"
                  onClick={() => onOpenKata(selectedNode.areaId, selectedNode.kataDate!)}
                  className="w-full rounded-lg bg-accent px-3 py-2 text-[12px] font-semibold text-white hover:bg-accent-strong"
                >
                  Abrir práctica / reto manual
                </button>
              )}
              <button
                type="button"
                onClick={onProjects}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-[12px] font-medium text-text hover:bg-hover"
              >
                <FolderGit2 size={13} /> Abrir tablero de Proyectos
              </button>
            </div>
          </aside>
        )}
      </div>
    </section>
  );
}
