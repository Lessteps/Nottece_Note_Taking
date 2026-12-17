/**
 * SDD-Style Orthogonal Hub-and-Stack Process Flow Diagram ("Mapa de Proyectos")
 * with REAL Cross-Stage Contract/API Connections, Intermediate Glue Nodes, and Isolate Chain Mode.
 *
 * - Crisp matte dark surface (no dot-grid canvas).
 * - Stage Hubs (A.0..A.N) + vertical deliverable stacks (D1..Dk) + dedicated Intermediate
 *   Connectors stage (Design Tokens, SQL Repositories, Shared API Client/Contracts) + Final Release.
 * - Real orthogonal SVG cross-stage connection wires labeled with the exact contract/API artifact
 *   (`openapi.yaml`, `db/schema.sql`, `design/tokens.json`, `contracts.ts`, `REST Endpoints`).
 * - Focus-in-Place (General Path / Area / Subarea) + 1-click "Aislar cadena" (Isolate transitive
 *   upstream + downstream dependency chain of any selected file/API/deliverable).
 */

import {
  BookOpen,
  Check,
  Compass,
  Copy,
  FileCode2,
  FileText,
  Filter,
  Flag,
  FolderGit2,
  GitBranch,
  GitMerge,
  Link2,
  List,
  Lock,
  Maximize2,
  Network,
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
  computeIsolatedChainIds,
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

const HUB_W = 244;
const HUB_H = 104;
const CARD_W = 282;
const CARD_H = 108;
const CARD_GAP = 20;
const BUS_GAP = 40;
const BRANCH_GAP = 40;
const STAGE_GAP = 104;
const TOP_BRIDGE_Y = 34;
const STACK_TOP_Y = 86;
const PAD_X = 56;
const PAD_BOTTOM = 110;

function kindLabel(kind: ProjectNodeKind): string {
  switch (kind) {
    case "start":
      return "Inicio";
    case "connector":
      return "Conector / API";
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

function crossEdgeColor(kind: ProjectEdgeKind, active: boolean): string {
  if (!active) return "rgba(148,163,184,0.14)";
  switch (kind) {
    case "contract":
      return "#38bdf8"; // sky cyan for API / contract files
    case "integration":
      return "#22d3ee"; // bright cyan for integration bridges
    case "decision_yes":
      return "#34d399"; // emerald
    case "decision_no":
      return "#f59e0b"; // amber loopback
    default:
      return "#818cf8";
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

  // Organize into structured SDD Stages:
  // 1) Area stages (A.0..A.k)
  // 2) Intermediate Connectors & APIs stage (Design Tokens, SQL Repositories, Shared API Client)
  // 3) Integration, QA Gates & Final Product Release stage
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
        description: `Piezas reales de ${areaFilter.label} que alimentan los conectores e integraciones del producto.`,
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

    const connectorNodes = graph.nodes.filter((n) => n.kind === "connector");
    if (connectorNodes.length > 0) {
      const hubNode: ProjectGraphNode = {
        ...(startNode ?? connectorNodes[0]!),
        id: "stage:connectors",
        kind: "connector",
        title: "Conectores · APIs y Contratos",
        subtitle: `A.${out.length} · ${connectorNodes.length} puentes`,
        artifactPath: "contracts.ts · api/client.ts · repositories/ · tokens.css",
        description: "Archivos y capas intermedias que unen UX/UI, Frontend, Backend y Bases de Datos en un solo producto real.",
        areaId: "all",
        areaLabel: "Conectores Intermedios",
        areaIds: graph.areas.map((a) => a.id),
        color: "#38bdf8",
      };
      out.push({
        id: hubNode.id,
        code: `A.${out.length}`,
        title: hubNode.title,
        subtitle: hubNode.subtitle,
        description: hubNode.description,
        color: "#38bdf8",
        areaId: "all",
        areaIds: graph.areas.map((a) => a.id),
        hubNode,
        deliverables: connectorNodes,
      });
    }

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
        artifactPath: "app desplegada · e2e · GitHub Portfolio",
        description: "Une todos los conectores en el producto completo, valida calidad/usabilidad y publica la entrega final.",
        areaId: "all",
        areaLabel: "Entrega Final",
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

  // Compute deterministic SDD orthogonal geometry + card box lookup for cross-stage SVG wires
  const layout = useMemo(() => {
    type Box = { x: number; y: number; w: number; h: number };
    const cardBoxes = new Map<string, { box: Box; stageIdx: number; cardIdx: number }>();
    const stageBoxes: Array<{
      stage: OrthogonalStage;
      hub: Box;
      busX: number;
      cards: Array<{ node: ProjectGraphNode; box: Box; code: string }>;
      stackMinY: number;
      stackMaxY: number;
    }> = [];

    let curX = PAD_X;
    let maxY = 520;

    stages.forEach((stage, stageIdx) => {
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

      const cards = stage.deliverables.map((node, i) => {
        const box: Box = {
          x: cardX,
          y: stackTop + i * (CARD_H + CARD_GAP),
          w: CARD_W,
          h: CARD_H,
        };
        cardBoxes.set(node.id, { box, stageIdx, cardIdx: i });
        return {
          node,
          code: node.kind === "connector" ? `C${i + 1}` : `D${i + 1}`,
          box,
        };
      });

      const stackMinY = cards[0] ? cards[0].box.y + CARD_H / 2 : stackCenterY;
      const stackMaxY = cards[cards.length - 1] ? cards[cards.length - 1]!.box.y + CARD_H / 2 : stackCenterY;

      stageBoxes.push({ stage, hub, busX, cards, stackMinY, stackMaxY });
      curX = cardX + CARD_W + STAGE_GAP;
      maxY = Math.max(maxY, stackTop + stackHeight + PAD_BOTTOM);
    });

    return {
      stages: stageBoxes,
      cardBoxes,
      width: Math.max(960, curX),
      height: maxY,
    };
  }, [stages]);

  // All cross-deliverable edges whose both endpoints exist as rendered cards
  const crossEdges = useMemo(
    () =>
      graph.edges.filter(
        (e) =>
          layout.cardBoxes.has(e.from) &&
          layout.cardBoxes.has(e.to) &&
          e.from !== e.to,
      ),
    [graph.edges, layout.cardBoxes],
  );

  // Incoming & outgoing counts per node for card badges
  const connectionCounts = useMemo(() => {
    const inc = new Map<string, number>();
    const out = new Map<string, number>();
    for (const e of crossEdges) {
      out.set(e.from, (out.get(e.from) ?? 0) + 1);
      inc.set(e.to, (inc.get(e.to) ?? 0) + 1);
    }
    return { inc, out };
  }, [crossEdges]);

  const [focusArea, setFocusArea] = useState<string>("all");
  const [focusSubarea, setFocusSubarea] = useState<string>("");
  const [isolateChain, setIsolateChain] = useState<boolean>(false);
  const [showAllCrossLinks, setShowAllCrossLinks] = useState<boolean>(true);
  const [selectedId, setSelectedId] = useState<string>(
    () => layout.stages[0]?.cards[0]?.node.id ?? graph.nodes[0]?.id ?? "",
  );
  const [zoom, setZoom] = useState<number>(0.84);
  const [panning, setPanning] = useState(false);

  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const selectedNode = useMemo(() => {
    const direct = nodeMap.get(selectedId);
    if (direct) return direct;
    const hubMatch = stages.find((s) => s.hubNode.id === selectedId)?.hubNode;
    return hubMatch ?? layout.stages[0]?.cards[0]?.node ?? null;
  }, [nodeMap, selectedId, stages, layout.stages]);

  const isolated = useMemo(
    () => (selectedNode ? computeIsolatedChainIds(graph, selectedNode.id) : { nodeIds: new Set<string>(), edgeIds: new Set<string>() }),
    [graph, selectedNode],
  );

  const focusedIds = useMemo(() => {
    if (isolateChain && selectedNode && layout.cardBoxes.has(selectedNode.id)) {
      return isolated.nodeIds;
    }
    return computeFocusedNodeIds(graph, focusArea, focusSubarea);
  }, [isolateChain, selectedNode, layout.cardBoxes, isolated.nodeIds, graph, focusArea, focusSubarea]);

  const activeAreaFilter = useMemo(
    () => graph.areas.find((a) => a.id === focusArea) ?? null,
    [graph.areas, focusArea],
  );

  const upstreamEdges = useMemo(
    () =>
      selectedNode
        ? crossEdges
            .filter((e) => e.to === selectedNode.id)
            .map((e) => ({ edge: e, node: nodeMap.get(e.from) }))
            .filter((x): x is { edge: ProjectGraphEdge; node: ProjectGraphNode } => Boolean(x.node))
        : [],
    [crossEdges, selectedNode, nodeMap],
  );

  const downstreamEdges = useMemo(
    () =>
      selectedNode
        ? crossEdges
            .filter((e) => e.from === selectedNode.id)
            .map((e) => ({ edge: e, node: nodeMap.get(e.to) }))
            .filter((x): x is { edge: ProjectGraphEdge; node: ProjectGraphNode } => Boolean(x.node))
        : [],
    [crossEdges, selectedNode, nodeMap],
  );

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
    setIsolateChain(false);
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
    setIsolateChain(false);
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
    const nextZoom = Math.max(0.32, Math.min(1.0, Math.min(zx, zy)));
    setZoom(Number(nextZoom.toFixed(2)));
    requestAnimationFrame(() => el.scrollTo({ left: 0, top: 0, behavior: "smooth" }));
  };

  useEffect(() => {
    const firstCurrent = layout.stages
      .flatMap((s) => s.cards)
      .find((c) => c.node.status === "current");
    if (firstCurrent) setSelectedId(firstCurrent.node.id);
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
      {/* Top Toolbar */}
      <header className="flex flex-none flex-col gap-2 border-b border-line bg-panel px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-card text-accent-text">
              <Network size={15} />
            </span>
            <div>
              <h1 className="text-[14.5px] font-bold leading-tight text-text">
                Mapa de Proyectos · Conexiones, APIs y Entregables
              </h1>
              <p className="text-[11px] text-dim">
                {graph.progress.done}/{graph.progress.total} nodos · {crossEdges.length} conexiones entre archivos y APIs · Haz clic en cualquier nodo para ver o aislar su cadena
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
                Modo testing (sin guardado)
              </button>
            )}
            <button
              type="button"
              data-testid="project-map-isolate-btn"
              aria-pressed={isolateChain}
              onClick={() => setIsolateChain((v) => !v)}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold transition",
                isolateChain
                  ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                  : "border-line bg-card text-text hover:bg-hover",
              )}
              title="Aislar únicamente los archivos, APIs y etapas conectadas al nodo seleccionado"
            >
              <Filter size={12} /> {isolateChain ? "Cadena aislada (Quitar)" : "Aislar cadena"}
            </button>
            <button
              type="button"
              data-testid="project-map-toggle-links-btn"
              aria-pressed={showAllCrossLinks}
              onClick={() => setShowAllCrossLinks((v) => !v)}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] transition",
                showAllCrossLinks
                  ? "border-sky-400/50 bg-sky-500/15 text-sky-200"
                  : "border-line bg-card text-dim hover:text-text",
              )}
              title="Alternar entre todas las conexiones del producto o solo las del nodo seleccionado"
            >
              <Link2 size={12} /> {showAllCrossLinks ? "Conexiones: Todas" : "Conexiones: Selección"}
            </button>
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
                onClick={() => setZoom((z) => Math.max(0.32, Number((z - 0.1).toFixed(2))))}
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

        {/* Focus-in-Place: Camino General + Areas + Conectores */}
        <nav className="flex flex-wrap items-center gap-1.5" aria-label="Enfoque de área en el diagrama">
          <button
            type="button"
            data-testid="focus-area-all"
            aria-pressed={focusArea === "all" && !isolateChain}
            onClick={() => handleSelectArea("all")}
            className={cn(
              "rounded-full border px-3 py-1 text-[11.5px] font-medium transition",
              focusArea === "all" && !isolateChain
                ? "border-accent bg-accent text-white"
                : "border-line bg-card text-dim hover:border-line-strong hover:text-text",
            )}
          >
            Camino General ({stages.length} etapas)
          </button>
          {graph.areas.map((a) => {
            const active = focusArea === a.id && !isolateChain;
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
          <button
            type="button"
            onClick={() => {
              const connStage = layout.stages.find((s) => s.stage.id === "stage:connectors");
              if (connStage) {
                setIsolateChain(false);
                setFocusArea("all");
                if (connStage.cards[0]) setSelectedId(connStage.cards[0].node.id);
                scrollToBox(connStage.hub);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/10 px-3 py-1 text-[11.5px] font-medium text-sky-300 hover:bg-sky-500/20"
          >
            <Link2 size={11} /> Ver Conectores / APIs
          </button>
        </nav>

        {/* Subarea Focus-in-Place pills */}
        {activeAreaFilter && activeAreaFilter.subareas.length > 0 && !isolateChain && (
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

      {/* Main Split: SDD Orthogonal Diagram + Cross-Stage Contract Wires + Docked Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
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
              {/* Layer 1: Structural Stage Bus-Lines + Real Cross-Stage Contract/API Connections */}
              <svg
                width={layout.width}
                height={layout.height}
                className="pointer-events-none absolute inset-0 overflow-visible"
              >
                <defs>
                  <marker id="sdd-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                    <path d="M 0 1 L 9 5 L 0 9 z" fill="#7c8598" />
                  </marker>
                  <marker id="sdd-arrow-dim" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                    <path d="M 0 1 L 9 5 L 0 9 z" fill="rgba(148,163,184,0.18)" />
                  </marker>
                  <marker id="sdd-arrow-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
                    <path d="M 0 1 L 9 5 L 0 9 z" fill="#38bdf8" />
                  </marker>
                  <marker id="sdd-arrow-emerald" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
                    <path d="M 0 1 L 9 5 L 0 9 z" fill="#34d399" />
                  </marker>
                  <marker id="sdd-arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
                    <path d="M 0 1 L 9 5 L 0 9 z" fill="#f59e0b" />
                  </marker>
                </defs>

                {/* A) SDD Structural Stage Buses */}
                {layout.stages.map((st, idx) => {
                  const stageHasFocusedCard = st.cards.some((c) => focusedIds.has(c.node.id));
                  const stageFocused = !isolateChain
                    ? focusArea === "all" || st.stage.areaId === focusArea || st.stage.areaIds.includes(focusArea)
                    : stageHasFocusedCard;
                  const stroke = stageFocused ? "rgba(124,133,152,0.55)" : "rgba(148,163,184,0.12)";
                  const marker = stageFocused ? "url(#sdd-arrow)" : "url(#sdd-arrow-dim)";
                  const hubRightX = st.hub.x + st.hub.w;
                  const hubCenterY = st.hub.y + st.hub.h / 2;
                  const nextStage = layout.stages[idx + 1];

                  return (
                    <g key={`wires-${st.stage.id}`}>
                      {idx === 0 && (
                        <line
                          x1={Math.max(8, st.hub.x - 34)}
                          y1={hubCenterY}
                          x2={st.hub.x - 4}
                          y2={hubCenterY}
                          stroke={stroke}
                          strokeWidth={1.4}
                          markerEnd={marker}
                        />
                      )}
                      <line x1={hubRightX} y1={hubCenterY} x2={st.busX} y2={hubCenterY} stroke={stroke} strokeWidth={1.4} />
                      <line
                        x1={st.busX}
                        y1={Math.min(st.stackMinY, hubCenterY)}
                        x2={st.busX}
                        y2={Math.max(st.stackMaxY, hubCenterY)}
                        stroke={stroke}
                        strokeWidth={1.4}
                      />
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
                            stroke={cardFocused ? "rgba(139,149,169,0.7)" : "rgba(148,163,184,0.12)"}
                            strokeWidth={cardFocused ? 1.5 : 1}
                            markerEnd={cardFocused ? "url(#sdd-arrow)" : "url(#sdd-arrow-dim)"}
                          />
                        );
                      })}
                      {nextStage && (
                        <path
                          d={[
                            `M ${st.hub.x + st.hub.w / 2} ${st.hub.y}`,
                            `L ${st.hub.x + st.hub.w / 2} ${TOP_BRIDGE_Y}`,
                            `L ${nextStage.hub.x - 24} ${TOP_BRIDGE_Y}`,
                            `L ${nextStage.hub.x - 24} ${nextStage.hub.y + nextStage.hub.h / 2}`,
                            `L ${nextStage.hub.x - 4} ${nextStage.hub.y + nextStage.hub.h / 2}`,
                          ].join(" ")}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={1.3}
                          markerEnd={marker}
                        />
                      )}
                    </g>
                  );
                })}

                {/* B) REAL Cross-Stage Contract & API Wires between Deliverable Cards */}
                {crossEdges.map((edge, eIdx) => {
                  const src = layout.cardBoxes.get(edge.from);
                  const dst = layout.cardBoxes.get(edge.to);
                  if (!src || !dst) return null;

                  const inSelectedChain = isolated.edgeIds.has(edge.id);
                  const directlyTouchesSelected =
                    selectedNode?.id === edge.from || selectedNode?.id === edge.to;
                  const endpointsFocused = focusedIds.has(edge.from) && focusedIds.has(edge.to);

                  if (!showAllCrossLinks && !inSelectedChain) return null;

                  const isActive = isolateChain
                    ? inSelectedChain
                    : directlyTouchesSelected || (endpointsFocused && inSelectedChain);
                  const isSoftVisible = showAllCrossLinks && endpointsFocused && !isolateChain;

                  if (!isActive && !isSoftVisible) return null;

                  const sx = src.box.x + src.box.w;
                  const sy = src.box.y + src.box.h / 2;
                  const tx = dst.box.x;
                  const ty = dst.box.y + dst.box.h / 2;

                  // Route cleanly: adjacent stages step orthogonally through the stage gutter;
                  // multi-stage jumps route cleanly along the bottom product bus channel so cards are never crossed!
                  let d: string;
                  let labelX: number;
                  let labelY: number;

                  if (dst.stageIdx === src.stageIdx) {
                    // Same stage (e.g. UX/UI -> Frontend Core or Connectors -> Connectors): clean right-side C-bracket
                    const rx = Math.max(sx, tx) + 28 + (eIdx % 3) * 14;
                    d = `M ${sx} ${sy} L ${rx} ${sy} L ${rx} ${ty} L ${dst.box.x + dst.box.w + 4} ${ty}`;
                    labelX = rx + 6;
                    labelY = (sy + ty) / 2;
                  } else if (dst.stageIdx === src.stageIdx + 1) {
                    const midX = sx + 22 + (eIdx % 4) * 11;
                    d = `M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ty} L ${tx - 4} ${ty}`;
                    labelX = midX;
                    labelY = (sy + ty) / 2;
                  } else {
                    // Multi-stage jump: drop cleanly into dedicated bottom API/Contract highway channel
                    const laneOffset = (eIdx % 5) * 14;
                    const busY = layout.height - 26 - laneOffset;
                    const outX = sx + 18 + (eIdx % 3) * 8;
                    const inX = tx - 18 - (eIdx % 3) * 8;
                    d = `M ${sx} ${sy} L ${outX} ${sy} L ${outX} ${busY} L ${inX} ${busY} L ${inX} ${ty} L ${tx - 4} ${ty}`;
                    labelX = (outX + inX) / 2;
                    labelY = busY;
                  }

                  const stroke = isActive
                    ? crossEdgeColor(edge.kind, true)
                    : "rgba(56,189,248,0.22)";
                  const markerId = !isActive
                    ? "url(#sdd-arrow-dim)"
                    : edge.kind === "decision_yes"
                      ? "url(#sdd-arrow-emerald)"
                      : edge.kind === "decision_no"
                        ? "url(#sdd-arrow-amber)"
                        : "url(#sdd-arrow-cyan)";

                  return (
                    <g key={edge.id} data-testid={`cross-edge-${edge.id}`}>
                      <path
                        d={d}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={isActive ? 2.2 : 1.2}
                        strokeDasharray={edge.kind === "decision_no" ? "5 4" : undefined}
                        markerEnd={markerId}
                      />
                      {edge.label && isActive && (
                        <g transform={`translate(${labelX}, ${labelY})`}>
                          <rect
                            x={-Math.max(36, edge.label.length * 3.5 + 10)}
                            y={-9}
                            width={Math.max(72, edge.label.length * 7 + 20)}
                            height={18}
                            rx={9}
                            fill="#090d16"
                            stroke={stroke}
                            strokeWidth={1}
                          />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#e0f2fe"
                            fontSize={10}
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

              {/* Layer 2: Stage Hubs + Deliverable & Intermediate Connector Cards */}
              {layout.stages.map((st) => {
                const stageHasFocusedCard = st.cards.some((c) => focusedIds.has(c.node.id));
                const stageFocused = !isolateChain
                  ? focusArea === "all" || st.stage.areaId === focusArea || st.stage.areaIds.includes(focusArea)
                  : stageHasFocusedCard;
                const hubSelected = selectedNode?.id === st.stage.hubNode.id;

                return (
                  <div key={st.stage.id}>
                    {/* Stage Hub */}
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
                        stageFocused ? "opacity-100" : "opacity-15 hover:opacity-75",
                        hubSelected
                          ? "border-accent ring-1 ring-accent"
                          : "border-white/12 hover:border-white/25",
                      )}
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-100">
                          {st.stage.id === "stage:connectors" ? (
                            <Link2 size={13} className="text-sky-400" />
                          ) : (
                            <GitBranch size={13} style={{ color: st.stage.color }} />
                          )}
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

                    {/* Deliverable / Connector / Integration Cards */}
                    {st.cards.map(({ node, code, box }) => {
                      const isFocused = focusedIds.has(node.id);
                      const isSelected = selectedNode?.id === node.id;
                      const isCurrent = node.status === "current";
                      const isConnector = node.kind === "connector";
                      const inCount = connectionCounts.inc.get(node.id) ?? 0;
                      const outCount = connectionCounts.out.get(node.id) ?? 0;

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
                            "absolute flex flex-col justify-between rounded-xl border px-3.5 py-2.5 text-left transition-all",
                            isConnector ? "bg-[#0e1726]" : "bg-[#12151d]",
                            isFocused ? "opacity-100" : "opacity-15 hover:opacity-75",
                            isSelected
                              ? "border-sky-400 ring-1 ring-sky-400"
                              : isConnector
                                ? "border-sky-400/40 hover:border-sky-400/70"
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
                                ) : isConnector ? (
                                  <Link2 size={12} className="flex-none text-sky-400" />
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
                            {node.artifactPath && (
                              <p className="inline-flex max-w-full items-center gap-1 truncate font-mono text-[10px] text-sky-300/90">
                                <FileCode2 size={10} className="flex-none" />
                                <span className="truncate">{node.artifactPath}</span>
                              </p>
                            )}
                            <p className="line-clamp-2 text-[10.5px] leading-snug text-slate-400">
                              {node.description}
                            </p>
                          </div>

                          <div className="flex items-center justify-between text-[10px]">
                            <span className="font-mono text-slate-500">
                              {inCount > 0 ? `←${inCount}` : ""}{inCount > 0 && outCount > 0 ? " · " : ""}{outCount > 0 ? `${outCount}→` : ""}
                            </span>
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

        {/* Docked Right Node Inspector with Real Upstream/Downstream Contract Navigation */}
        {selectedNode && (
          <aside
            data-testid="project-node-inspector"
            className="flex w-[345px] flex-none flex-col gap-3 overflow-y-auto border-l border-line bg-panel p-4"
          >
            <div className="space-y-1.5 border-b border-line pb-3">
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
              {selectedNode.artifactPath && (
                <p className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] text-sky-300">
                  <FileCode2 size={12} /> {selectedNode.artifactPath}
                </p>
              )}
              <p className="pt-0.5 text-[12px] leading-relaxed text-dim">{selectedNode.description}</p>
              <button
                type="button"
                onClick={() => setIsolateChain((v) => !v)}
                className={cn(
                  "mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition",
                  isolateChain
                    ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                    : "border-line bg-card text-text hover:bg-hover",
                )}
              >
                <Filter size={12} />
                {isolateChain ? "Mostrando solo esta cadena (Ver todo)" : "Aislar cadena de conexiones de este nodo"}
              </button>
            </div>

            {/* Real Upstream & Downstream Connections */}
            {(upstreamEdges.length > 0 || downstreamEdges.length > 0) && (
              <div className="space-y-2 border-b border-line pb-3">
                {upstreamEdges.length > 0 && (
                  <div>
                    <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                      Recibe de ({upstreamEdges.length})
                    </p>
                    <div className="flex flex-col gap-1">
                      {upstreamEdges.map(({ edge, node }) => (
                        <button
                          key={edge.id}
                          type="button"
                          onClick={() => {
                            setSelectedId(node.id);
                            const b = layout.cardBoxes.get(node.id)?.box;
                            if (b) scrollToBox(b);
                          }}
                          className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-left text-[11px] text-text hover:border-sky-400"
                        >
                          <span className="truncate">← {node.title}</span>
                          {edge.label && <span className="flex-none font-mono text-[10px] text-sky-300">{edge.label}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {downstreamEdges.length > 0 && (
                  <div>
                    <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                      Conecta / Alimenta a ({downstreamEdges.length})
                    </p>
                    <div className="flex flex-col gap-1">
                      {downstreamEdges.map(({ edge, node }) => (
                        <button
                          key={edge.id}
                          type="button"
                          onClick={() => {
                            setSelectedId(node.id);
                            const b = layout.cardBoxes.get(node.id)?.box;
                            if (b) scrollToBox(b);
                          }}
                          className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-left text-[11px] text-text hover:border-sky-400"
                        >
                          <span className="truncate">→ {node.title}</span>
                          {edge.label && <span className="flex-none font-mono text-[10px] text-sky-300">{edge.label}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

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
