/**
 * SDD-Style Orthogonal Hub-and-Stack Process Flow Diagram ("Mapa de Proyectos").
 * - No free-floating Canvas or dot-grid: uses a crisp matte dark surface with 90-degree
 *   orthogonal SVG bus lines, clean arrowheads, Stage Hub cards, top stage-to-stage bridge
 *   lines, and evenly spaced vertical deliverable stacks (matching SDD's organized layout).
 * - Focus-in-Place filtering: General Path, Area, and Subarea dim unrelated stages/cards
 *   and smoothly scroll the target cluster into view without switching screens.
 * - Docked Right Inspector with deliverables, SDD link hints, Skill Gym hints, and
 *   3-channel (Agent / Web Chat) generation & verification prompts.
 */

import {
  BookOpen,
  Check,
  Compass,
  Copy,
  FileText,
  Flag,
  FolderGit2,
  GitBranch,
  GitMerge,
  List,
  Lock,
  Maximize2,
  Sparkles,
  Target,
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
  type ProjectGraphNode,
  type ProjectNodeKind,
} from "../../lib/projectGraph";
import type { MentorPlan } from "../../lib/types";
import { useApp } from "../../store/app";
import { useMentorTesting } from "../../store/mentorTesting";
import { useSettingsDialog } from "../settings/SettingsDialog";
import { cn } from "../ui";

interface OrthogonalStage {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  description: string;
  color: string;
  areaId: string;
  areaIds: string[];
  hubNode: ProjectGraphNode;
  deliverables: ProjectGraphNode[];
}

const HUB_W = 248;
const HUB_H = 104;
const CARD_W = 274;
const CARD_H = 98;
const CARD_GAP = 18;
const BUS_GAP = 42;      // hub right -> vertical bus
const BRANCH_GAP = 42;   // vertical bus -> deliverable card left
const STAGE_GAP = 92;    // deliverable right -> next stage hub left
const TOP_BRIDGE_Y = 34; // y coordinate of top stage-to-stage orthogonal bridge
const STACK_TOP_Y = 82;  // y coordinate where deliverable stacks start
const PAD_X = 56;
const PAD_BOTTOM = 64;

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
      return "Entregable";
  }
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

  // Organize graph nodes into crisp SDD-style Stages: each Area becomes a Stage Hub + vertical
  // stack of subarea deliverables, followed by Integration & Final Release Stage!
  const stages = useMemo<OrthogonalStage[]>(() => {
    const out: OrthogonalStage[] = [];
    const startNode = graph.nodes.find((n) => n.kind === "start");

    graph.areas.forEach((areaFilter, idx) => {
      const areaBuildNodes = graph.nodes.filter(
        (n) => n.kind === "build" && n.areaId === areaFilter.id,
      );
      if (!areaBuildNodes.length) return;
      const first = areaBuildNodes[0]!;
      const hubNode: ProjectGraphNode = {
        ...first,
        id: `stage:${areaFilter.id}`,
        title: areaFilter.label,
        subtitle: `A.${idx} · ${areaBuildNodes.length} entregable${areaBuildNodes.length === 1 ? "" : "s"}`,
        description: `Construye los incrementos reales de ${areaFilter.label} antes de pasar a la siguiente etapa e integración.`,
      };
      out.push({
        id: hubNode.id,
        code: `A.${idx}`,
        title: areaFilter.label,
        subtitle: hubNode.subtitle,
        description: hubNode.description,
        color: areaFilter.color,
        areaId: areaFilter.id,
        areaIds: [areaFilter.id],
        hubNode,
        deliverables: areaBuildNodes,
      });
    });

    // Final Convergence Stage: Decision Gates + Cross-Area Integration Bridges + Capstone
    const convergenceNodes = graph.nodes.filter(
      (n) => n.kind === "decision" || n.kind === "integration" || n.kind === "capstone",
    );
    if (convergenceNodes.length > 0) {
      const capstone = convergenceNodes.find((n) => n.kind === "capstone") ?? convergenceNodes[0]!;
      const hubNode: ProjectGraphNode = {
        ...(startNode ?? capstone),
        id: "stage:convergence",
        kind: "integration",
        title: "Integración y Entrega Final",
        subtitle: `A.${out.length} · ${convergenceNodes.length} hitos`,
        description: "Conecta todas las áreas en nodos de integración, valida calidad/usabilidad y publica el producto final.",
        areaId: "all",
        areaLabel: "Integración Full Stack",
        areaIds: graph.areas.map((a) => a.id),
        color: "#22d3ee",
      };
      out.push({
        id: hubNode.id,
        code: `A.${out.length}`,
        title: hubNode.title,
        subtitle: hubNode.subtitle,
        description: hubNode.description,
        color: "#22d3ee",
        areaId: "all",
        areaIds: graph.areas.map((a) => a.id),
        hubNode,
        deliverables: convergenceNodes,
      });
    }

    return out;
  }, [graph]);

  // Compute deterministic SDD orthogonal geometry (hub left, vertical bus, stacked deliverables right, top bridge)
  const layout = useMemo(() => {
    type Box = { x: number; y: number; w: number; h: number };
    const stageBoxes: Array<{
      stage: OrthogonalStage;
      hub: Box;
      busX: number;
      cards: Array<{ node: ProjectGraphNode; box: Box; code: string }>;
      stackMinY: number;
      stackMaxY: number;
    }> = [];

    let curX = PAD_X;
    let maxY = 480;

    for (const stage of stages) {
      const n = Math.max(1, stage.deliverables.length);
      const stackHeight = n * CARD_H + (n - 1) * CARD_GAP;
      const stackTop = STACK_TOP_Y;
      const stackCenterY = stackTop + stackHeight / 2;

      const hub: Box = {
        x: curX,
        y: Math.round(stackCenterY - HUB_H / 2),
        w: HUB_W,
        h: HUB_H,
      };
      const busX = hub.x + hub.w + BUS_GAP;
      const cardX = busX + BRANCH_GAP;

      const cards = stage.deliverables.map((node, i) => ({
        node,
        code: `D${i + 1}`,
        box: {
          x: cardX,
          y: stackTop + i * (CARD_H + CARD_GAP),
          w: CARD_W,
          h: CARD_H,
        },
      }));

      const stackMinY = cards[0] ? cards[0].box.y + CARD_H / 2 : stackCenterY;
      const stackMaxY = cards[cards.length - 1] ? cards[cards.length - 1]!.box.y + CARD_H / 2 : stackCenterY;

      stageBoxes.push({ stage, hub, busX, cards, stackMinY, stackMaxY });
      curX = cardX + CARD_W + STAGE_GAP;
      maxY = Math.max(maxY, stackTop + stackHeight + PAD_BOTTOM);
    }

    return {
      stages: stageBoxes,
      width: Math.max(920, curX),
      height: maxY,
    };
  }, [stages]);

  const [focusArea, setFocusArea] = useState<string>("all");
  const [focusSubarea, setFocusSubarea] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string>(
    () => layout.stages[0]?.cards[0]?.node.id ?? graph.nodes[0]?.id ?? "",
  );
  const [zoom, setZoom] = useState<number>(0.88);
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

  const selectedNode = useMemo(() => {
    const direct = nodeMap.get(selectedId);
    if (direct) return direct;
    const hubMatch = stages.find((s) => s.hubNode.id === selectedId)?.hubNode;
    return hubMatch ?? layout.stages[0]?.cards[0]?.node ?? null;
  }, [nodeMap, selectedId, stages, layout.stages]);

  const scrollToBox = useCallback(
    (box: { x: number; y: number; w: number; h: number }, targetZoom?: number) => {
      const el = viewportRef.current;
      if (!el) return;
      const z = targetZoom ?? zoom;
      const cx = (box.x + box.w / 2) * z;
      const cy = (box.y + box.h / 2) * z;
      el.scrollTo({
        left: Math.max(0, cx - el.clientWidth / 2),
        top: Math.max(0, cy - el.clientHeight / 2),
        behavior: "smooth",
      });
    },
    [zoom],
  );

  const handleSelectArea = (areaId: string) => {
    setFocusArea(areaId);
    setFocusSubarea("");
    if (areaId === "all") {
      requestAnimationFrame(() => scrollToBox({ x: 0, y: 0, w: layout.stages[0]?.hub.w ?? 300, h: 300 }));
      return;
    }
    const targetStage = layout.stages.find((s) => s.stage.areaId === areaId);
    if (targetStage) {
      const firstCard = targetStage.cards[0];
      if (firstCard) setSelectedId(firstCard.node.id);
      requestAnimationFrame(() => scrollToBox(targetStage.hub));
    }
  };

  const handleSelectSubarea = (subareaId: string) => {
    const nextSub = focusSubarea === subareaId ? "" : subareaId;
    setFocusSubarea(nextSub);
    for (const s of layout.stages) {
      const hit = s.cards.find((c) => c.node.areaId === focusArea && c.node.subareaId === nextSub);
      if (hit) {
        setSelectedId(hit.node.id);
        requestAnimationFrame(() => scrollToBox(hit.box));
        break;
      }
    }
  };

  const handleFitAll = () => {
    const el = viewportRef.current;
    if (!el) return;
    const zx = (el.clientWidth - 48) / Math.max(1, layout.width);
    const zy = (el.clientHeight - 48) / Math.max(1, layout.height);
    const nextZoom = Math.max(0.35, Math.min(1.0, Math.min(zx, zy)));
    setZoom(Number(nextZoom.toFixed(2)));
    requestAnimationFrame(() => el.scrollTo({ left: 0, top: 0, behavior: "smooth" }));
  };

  useEffect(() => {
    const firstCurrent = layout.stages
      .flatMap((s) => s.cards)
      .find((c) => c.node.status === "current");
    if (firstCurrent) {
      setSelectedId(firstCurrent.node.id);
    }
  }, [plan.id, layout.stages]);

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
      {/* Top Toolbar: Focus-in-Place Area & Subarea Filters */}
      <header className="flex flex-none flex-col gap-2 border-b border-line bg-panel px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-card text-accent-text">
              <GitMerge size={15} />
            </span>
            <div>
              <h1 className="text-[14.5px] font-bold leading-tight text-text">
                Mapa de Proyectos · Diagrama Estructurado
              </h1>
              <p className="text-[11px] text-dim">
                {graph.progress.done}/{graph.progress.total} entregables ({graph.progress.pct}%) · Flujo ortogonal por etapas e integración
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
              onClick={() => {
                const cur = layout.stages.flatMap((s) => s.cards).find((c) => c.node.status === "current");
                if (cur) {
                  setSelectedId(cur.node.id);
                  scrollToBox(cur.box);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] text-text hover:bg-hover"
            >
              <Compass size={13} /> Mi posición
            </button>
            <button
              type="button"
              onClick={handleFitAll}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] text-text hover:bg-hover"
            >
              <Maximize2 size={13} /> Encuadrar
            </button>
            <div className="flex items-center rounded-lg border border-line bg-card">
              <button
                type="button"
                aria-label="Alejar diagrama"
                onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.1).toFixed(2))))}
                className="px-2 py-1 text-dim hover:text-text"
              >
                <ZoomOut size={13} />
              </button>
              <span className="px-1.5 font-mono text-[11px] text-dim">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                aria-label="Acercar diagrama"
                onClick={() => setZoom((z) => Math.min(1.25, Number((z + 0.1).toFixed(2))))}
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
        <nav className="flex flex-wrap items-center gap-1.5" aria-label="Enfoque de área en el diagrama">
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
            Camino General ({stages.length} etapas)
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

        {/* Subarea Focus-in-Place pills */}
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

      {/* Main Split: SDD Orthogonal Diagram + Docked Right Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Pure Matte Dark Orthogonal Viewport (NO Canvas Dot-Grid) */}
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
            "relative min-h-0 flex-1 overflow-auto bg-[#0b0d12] select-none",
            panning ? "cursor-grabbing" : "cursor-grab",
          )}
        >
          <div
            style={{
              width: Math.round(layout.width * zoom),
              height: Math.round(layout.height * zoom),
              position: "relative",
            }}
          >
            <div
              style={{
                width: layout.width,
                height: layout.height,
                transform: `scale(${zoom})`,
                transformOrigin: "top left",
                position: "relative",
              }}
            >
              {/* Crisp 90-Degree Orthogonal Bus-Line & Bridge SVG Layer */}
              <svg
                width={layout.width}
                height={layout.height}
                className="pointer-events-none absolute inset-0 overflow-visible"
              >
                <defs>
                  <marker id="sdd-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
                    <path d="M 0 1 L 9 5 L 0 9 z" fill="#94a3b8" />
                  </marker>
                  <marker id="sdd-arrow-dim" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
                    <path d="M 0 1 L 9 5 L 0 9 z" fill="rgba(148,163,184,0.22)" />
                  </marker>
                </defs>

                {layout.stages.map((st, idx) => {
                  const stageFocused =
                    focusArea === "all" ||
                    st.stage.areaId === focusArea ||
                    st.stage.areaIds.includes(focusArea);
                  const stroke = stageFocused ? "#7c8598" : "rgba(148,163,184,0.18)";
                  const marker = stageFocused ? "url(#sdd-arrow)" : "url(#sdd-arrow-dim)";
                  const hubRightX = st.hub.x + st.hub.w;
                  const hubCenterY = st.hub.y + st.hub.h / 2;
                  const nextStage = layout.stages[idx + 1];

                  return (
                    <g key={`wires-${st.stage.id}`}>
                      {/* Entry stub arrow into first hub */}
                      {idx === 0 && (
                        <line
                          x1={Math.max(8, st.hub.x - 36)}
                          y1={hubCenterY}
                          x2={st.hub.x - 4}
                          y2={hubCenterY}
                          stroke={stroke}
                          strokeWidth={1.6}
                          markerEnd={marker}
                        />
                      )}

                      {/* Horizontal spine from Hub right -> vertical bus */}
                      <line
                        x1={hubRightX}
                        y1={hubCenterY}
                        x2={st.busX}
                        y2={hubCenterY}
                        stroke={stroke}
                        strokeWidth={1.6}
                      />

                      {/* Vertical orthogonal bus spanning all deliverable cards */}
                      <line
                        x1={st.busX}
                        y1={Math.min(st.stackMinY, hubCenterY)}
                        x2={st.busX}
                        y2={Math.max(st.stackMaxY, hubCenterY)}
                        stroke={stroke}
                        strokeWidth={1.6}
                      />

                      {/* Orthogonal horizontal branches with arrowheads into every deliverable card */}
                      {st.cards.map((c) => {
                        const cy = c.box.y + c.box.h / 2;
                        const cardFocused = focusedIds.has(c.node.id);
                        return (
                          <line
                            key={`branch-${c.node.id}`}
                            x1={st.busX}
                            y1={cy}
                            x2={c.box.x - 4}
                            y2={cy}
                            stroke={cardFocused ? "#8b95a9" : "rgba(148,163,184,0.16)"}
                            strokeWidth={cardFocused ? 1.6 : 1.2}
                            markerEnd={cardFocused ? "url(#sdd-arrow)" : "url(#sdd-arrow-dim)"}
                          />
                        );
                      })}

                      {/* Top orthogonal bridge jumping cleanly over the deliverable stack to the next Stage Hub */}
                      {nextStage && (
                        <path
                          d={[
                            `M ${st.hub.x + st.hub.w / 2} ${st.hub.y}`,
                            `L ${st.hub.x + st.hub.w / 2} ${TOP_BRIDGE_Y}`,
                            `L ${nextStage.hub.x - 28} ${TOP_BRIDGE_Y}`,
                            `L ${nextStage.hub.x - 28} ${nextStage.hub.y + nextStage.hub.h / 2}`,
                            `L ${nextStage.hub.x - 4} ${nextStage.hub.y + nextStage.hub.h / 2}`,
                          ].join(" ")}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={1.6}
                          markerEnd={marker}
                        />
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Stage Hubs + Vertical Deliverable Cards */}
              {layout.stages.map((st) => {
                const stageFocused =
                  focusArea === "all" ||
                  st.stage.areaId === focusArea ||
                  st.stage.areaIds.includes(focusArea);
                const hubSelected = selectedNode?.id === st.stage.hubNode.id;

                return (
                  <div key={st.stage.id}>
                    {/* Stage Hub Card (like SDD A.0 / A.1) */}
                    <button
                      type="button"
                      data-testid={`project-stage-${st.stage.id}`}
                      onClick={() => setSelectedId(st.stage.hubNode.id)}
                      style={{
                        left: st.hub.x,
                        top: st.hub.y,
                        width: st.hub.w,
                        height: st.hub.h,
                      }}
                      className={cn(
                        "absolute flex flex-col justify-between rounded-xl border bg-[#12151d] px-3.5 py-2.5 text-left transition-all",
                        stageFocused ? "opacity-100" : "opacity-20 hover:opacity-75",
                        hubSelected
                          ? "border-accent ring-1 ring-accent"
                          : "border-white/12 hover:border-white/25",
                      )}
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-100">
                          <GitBranch size={13} style={{ color: st.stage.color }} />
                          <span className="truncate">{st.stage.title}</span>
                        </div>
                        <p className="font-mono text-[10px] text-slate-400">{st.stage.subtitle}</p>
                        <p className="line-clamp-2 text-[11px] leading-snug text-slate-400">
                          {st.stage.description}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5 text-slate-500">
                        <Target size={11} />
                        <BookOpen size={11} />
                        <List size={11} />
                      </div>
                    </button>

                    {/* Deliverable Cards Stack (like SDD D1..D9) */}
                    {st.cards.map(({ node, code, box }) => {
                      const isFocused = focusedIds.has(node.id);
                      const isSelected = selectedNode?.id === node.id;
                      const isCurrent = node.status === "current";
                      return (
                        <button
                          key={node.id}
                          type="button"
                          data-testid={`project-node-${node.id}`}
                          data-focused={isFocused ? "true" : "false"}
                          onClick={() => setSelectedId(node.id)}
                          style={{
                            left: box.x,
                            top: box.y,
                            width: box.w,
                            height: box.h,
                          }}
                          className={cn(
                            "absolute flex flex-col justify-between rounded-xl border bg-[#12151d] px-3.5 py-2.5 text-left transition-all",
                            isFocused ? "opacity-100" : "opacity-20 hover:opacity-75",
                            isSelected
                              ? "border-accent ring-1 ring-accent"
                              : isCurrent && isFocused
                                ? "border-emerald-400/50"
                                : "border-white/12 hover:border-white/25",
                          )}
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="inline-flex items-center gap-1.5 truncate text-[12px] font-semibold text-slate-100">
                                {node.kind === "capstone" ? (
                                  <Flag size={12} className="flex-none text-emerald-400" />
                                ) : node.kind === "integration" ? (
                                  <GitMerge size={12} className="flex-none text-cyan-400" />
                                ) : (
                                  <FileText size={12} className="flex-none" style={{ color: node.color }} />
                                )}
                                <span className="truncate">{code} · {node.title}</span>
                              </span>
                              {node.status === "done" && <Check size={12} className="flex-none text-emerald-400" />}
                              {node.status === "locked" && <Lock size={11} className="flex-none text-slate-500" />}
                            </div>
                            <p className="font-mono text-[10px] text-slate-400">
                              {node.estimatedWindow} · {kindLabel(node.kind)}
                            </p>
                            <p className="line-clamp-2 text-[11px] leading-snug text-slate-400">
                              {node.description}
                            </p>
                          </div>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5 text-slate-500">
                              <Target size={11} />
                              <BookOpen size={11} />
                              <Sparkles size={11} />
                            </div>
                            {isCurrent && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-300">
                                EN CURSO
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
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

            <div className="space-y-2 rounded-xl border border-line bg-card p-3 text-[11.5px]">
              <p className="text-text">
                <strong className="text-accent-text">SDD:</strong> {selectedNode.sddHint}
              </p>
              <p className="text-dim">
                <strong className="text-text">Entrenamiento previo:</strong> {selectedNode.skillGymHint}
              </p>
            </div>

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
