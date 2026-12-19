/**
 * SDD-Style Orthogonal Hub-and-Stack Process Flow Diagram ("Mapa de Proyectos")
 * with:
 * - Cursor-anchored smooth Wheel Zoom + Drag Pan + Keyboard shortcuts (+ / - / 0).
 * - Collision-free Orthogonal Cross-Stage Contract/API Routing (dedicated bottom bus highway
 *   & per-node port spreading so wires and pill labels never overlap cards).
 * - Actionable Right Task Runner Inspector ("Hacer tarea" | "Conexiones") with:
 *   - Primary "Comenzar esta tarea" CTA
 *   - Interactive deliverable checklist
 *   - Evidence / code / notes box
 *   - Clean 3-channel switcher (API Key direct execution | Chat Web copy+paste-back | Agente local)
 */

import {
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Compass,
  Copy,
  FileCode2,
  FileText,
  Filter,
  Flag,
  FolderGit2,
  GitBranch,
  GitMerge,
  Globe,
  KeyRound,
  Link2,
  List,
  Loader2,
  Lock,
  Maximize2,
  Network,
  Play,
  SlidersHorizontal,
  Sparkles,
  Target,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AreaPracticeView } from "../../lib/areaPracticeView";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import {
  buildProjectGraph,
  buildProjectNodeGeneratePrompt,
  buildProjectNodeVerifyPrompt,
  computeFocusedNodeIds,
  computeIsolatedChainIds,
  type ProjectGraphEdge,
  type ProjectGraphNode,
  type ProjectNodeKind,
} from "../../lib/projectGraph";
import type { MentorPlan } from "../../lib/types";
import { useApp } from "../../store/app";
import { useMentorTesting } from "../../store/mentorTesting";
import { useModuleVisible } from "../ModuleHost";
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

interface NodeTaskSession {
  started: boolean;
  checked: Record<string, boolean>;
  evidence: string;
  guideText: string;
  verificationResult?: {
    passed: boolean;
    score: number;
    feedback: string;
  };
}

type ExecutionChannel = "api" | "web" | "agent";

const HUB_W = 264;
const HUB_H = 98;
const CARD_W = 268;
const CARD_H = 108;
const CARD_GAP = 24;
const BUS_GAP = 32;
const BRANCH_GAP = 56;
const STAGE_GAP = 148;
const LEFT_SPINE_X = 44;
const ROW_LEFT_X = 104;
const PAD_TOP = 56;
const PAD_RIGHT = 260;
const PAD_BOTTOM = 110;
const MIN_ZOOM = 0.18;
const MAX_ZOOM = 2.0;

const ACTIVE_WIRE_PALETTE = [
  "#38bdf8", // sky
  "#a78bfa", // violet
  "#34d399", // emerald
  "#fbbf24", // amber
  "#f472b6", // pink
  "#22d3ee", // cyan
] as const;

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

function parseVerificationPayload(raw: string): { passed: boolean; score: number; feedback: string } {
  const trimmed = raw.trim();
  const jsonMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i) ?? [null, trimmed];
  try {
    const parsed = JSON.parse((jsonMatch[1] ?? trimmed).trim()) as {
      passed?: boolean;
      score?: number;
      feedback?: string;
      summary?: string;
    };
    const score = typeof parsed.score === "number" ? Math.max(0, Math.min(100, Math.round(parsed.score))) : parsed.passed ? 100 : 60;
    const passed = typeof parsed.passed === "boolean" ? parsed.passed : score >= 80;
    const feedback = String(parsed.feedback ?? parsed.summary ?? trimmed).slice(0, 1200);
    return { passed, score, feedback };
  } catch {
    const scoreMatch = trimmed.match(/(\d{1,3})\s*(?:\/\s*100|%)/);
    const score = scoreMatch ? Math.max(0, Math.min(100, Number(scoreMatch[1]))) : /aprobado|passed|correcto|excelente/i.test(trimmed) ? 90 : 70;
    const passed = score >= 80 || /aprobado|passed/i.test(trimmed);
    return { passed, score, feedback: trimmed.slice(0, 1200) };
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
  const visible = useModuleVisible();

  const graph = useMemo(() => buildProjectGraph(plan, areas), [plan, areas]);
  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);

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

  const layout = useMemo(() => {
    type Box = { x: number; y: number; w: number; h: number };
    const cardBoxes = new Map<string, { box: Box; stageIdx: number; cardIdx: number }>();
    const stageBoxes: Array<{
      stage: OrthogonalStage;
      hub: Box;
      busY: number;
      cards: Array<{ node: ProjectGraphNode; box: Box; code: string }>;
      rowMinX: number;
      rowMaxX: number;
      rowRight: number;
      bandBottom: number;
    }> = [];

    let curY = PAD_TOP;
    let maxRowRight = ROW_LEFT_X + CARD_W * 3 + CARD_GAP * 2;

    stages.forEach((stage, stageIdx) => {
      const n = Math.max(1, stage.deliverables.length);
      const rowWidth = n * CARD_W + (n - 1) * CARD_GAP;
      const rowCenterX = ROW_LEFT_X + rowWidth / 2;

      const hub: Box = {
        x: Math.max(ROW_LEFT_X, Math.round(rowCenterX - HUB_W / 2)),
        y: curY,
        w: HUB_W,
        h: HUB_H,
      };
      const busY = hub.y + hub.h + BUS_GAP;
      const cardY = busY + BRANCH_GAP;

      const cards = stage.deliverables.map((node, i) => {
        const box: Box = {
          x: ROW_LEFT_X + i * (CARD_W + CARD_GAP),
          y: cardY,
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

      const rowMinX = cards[0] ? cards[0].box.x + CARD_W / 2 : rowCenterX;
      const rowMaxX = cards[cards.length - 1] ? cards[cards.length - 1]!.box.x + CARD_W / 2 : rowCenterX;
      const rowRight = ROW_LEFT_X + rowWidth;
      const bandBottom = cardY + CARD_H;

      stageBoxes.push({ stage, hub, busY, cards, rowMinX, rowMaxX, rowRight, bandBottom });
      maxRowRight = Math.max(maxRowRight, rowRight);
      curY = bandBottom + STAGE_GAP;
    });

    return {
      stages: stageBoxes,
      cardBoxes,
      maxRowRight,
      width: Math.max(980, maxRowRight + PAD_RIGHT),
      height: Math.max(640, curY + PAD_BOTTOM - STAGE_GAP),
    };
  }, [stages]);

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

  // Per-node port Y distribution so multiple outgoing/incoming wires never stack on the same pixel
  const edgePortOffsets = useMemo(() => {
    const outGroups = new Map<string, ProjectGraphEdge[]>();
    const inGroups = new Map<string, ProjectGraphEdge[]>();
    for (const e of crossEdges) {
      const o = outGroups.get(e.from) ?? [];
      o.push(e);
      outGroups.set(e.from, o);
      const i = inGroups.get(e.to) ?? [];
      i.push(e);
      inGroups.set(e.to, i);
    }

    const outOffset = new Map<string, number>();
    const inOffset = new Map<string, number>();
    const spread = (count: number, idx: number): number => {
      if (count <= 1) return 0;
      const span = Math.min(54, (count - 1) * 14);
      return -span / 2 + (span * idx) / (count - 1);
    };

    for (const [, list] of outGroups) {
      list.sort((a, b) => (layout.cardBoxes.get(a.to)?.box.x ?? 0) - (layout.cardBoxes.get(b.to)?.box.x ?? 0));
      list.forEach((e, idx) => outOffset.set(e.id, spread(list.length, idx)));
    }
    for (const [, list] of inGroups) {
      list.sort((a, b) => (layout.cardBoxes.get(a.from)?.box.x ?? 0) - (layout.cardBoxes.get(b.from)?.box.x ?? 0));
      list.forEach((e, idx) => inOffset.set(e.id, spread(list.length, idx)));
    }
    return { outOffset, inOffset };
  }, [crossEdges, layout.cardBoxes]);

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
  // Default false so unselected wires stay clean; selected node's connections always shine clearly!
  const [showAllCrossLinks, setShowAllCrossLinks] = useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<string>(
    () => layout.stages[0]?.cards[0]?.node.id ?? graph.nodes[0]?.id ?? "",
  );
  const [camera, setCamera] = useState<{ x: number; y: number; zoom: number }>({ x: 40, y: 24, zoom: 0.78 });
  const cameraRef = useRef<{ x: number; y: number; zoom: number }>({ x: 40, y: 24, zoom: 0.78 });
  const [animateCamera, setAnimateCamera] = useState(false);
  const [panning, setPanning] = useState(false);
  const zoom = camera.zoom;

  // Collapsible navbar & on-demand node detail modal state
  const [navHidden, setNavHidden] = useState<boolean>(false);
  const [filtersOpen, setFiltersOpen] = useState<boolean>(false);
  const [detailOpen, setDetailOpen] = useState<boolean>(false);

  // Paso 0: Mandatory Project Root Folder per monthly plan (before docs & SDD)
  const rootStorageKey = `nv.projectMap.rootFolder.${plan.id}`;
  const [rootConfig, setRootConfig] = useState<{
    rootPath: string;
    projectId?: string;
    scaffolded?: boolean;
  } | null>(() => {
    try {
      const raw = localStorage.getItem(`nv.projectMap.rootFolder.${plan.id}`);
      return raw ? (JSON.parse(raw) as { rootPath: string; projectId?: string; scaffolded?: boolean }) : null;
    } catch {
      return null;
    }
  });
  const [rootBusy, setRootBusy] = useState(false);

  const saveRootConfig = useCallback(
    (next: { rootPath: string; projectId?: string; scaffolded?: boolean } | null) => {
      setRootConfig(next);
      try {
        if (next) localStorage.setItem(rootStorageKey, JSON.stringify(next));
        else localStorage.removeItem(rootStorageKey);
      } catch {
        // ignore storage errors
      }
    },
    [rootStorageKey],
  );

  const handlePickProjectRoot = useCallback(async () => {
    setRootBusy(true);
    try {
      const res = await api.pickFolder?.();
      if (!res?.path) return;
      saveRootConfig({ rootPath: res.path, projectId: rootConfig?.projectId, scaffolded: false });
      toast("info", `Carpeta raíz seleccionada: ${res.path}`);
    } catch (err) {
      toast("error", err instanceof Error ? err.message : "No se pudo abrir el selector de carpetas.");
    } finally {
      setRootBusy(false);
    }
  }, [rootConfig?.projectId, saveRootConfig, toast]);

  const handleInitSddScaffold = useCallback(async () => {
    if (!rootConfig?.rootPath) {
      toast("error", "Primero elige la carpeta raíz del proyecto.");
      return;
    }
    if (testingMode) {
      saveRootConfig({ ...rootConfig, scaffolded: true });
      toast("info", "Modo testing: estructura SDD (docs/, specs/, src/, README.md) simulada sin escribir en disco.");
      return;
    }
    setRootBusy(true);
    try {
      let pid = rootConfig.projectId;
      if (!pid) {
        const created = await api.projectsCreate({
          name: plan.name?.trim() || `Proyecto ${plan.id}`,
          description: `Proyecto del mes vinculado al Mapa de Proyectos (${plan.id}) y flujo SDD.`,
        });
        pid = created.id;
      }
      const linked = await api.projectFolderLink(pid, rootConfig.rootPath);
      const fid = linked.folder.id;
      for (const dir of ["docs", "specs", "src"]) {
        try {
          await api.projectFileCreate(pid, fid, "", dir, true);
        } catch {
          // folder may already exist
        }
      }
      try {
        await api.projectFileCreate(pid, fid, "", "README.md", false);
      } catch {
        // README may already exist
      }
      saveRootConfig({ rootPath: rootConfig.rootPath, projectId: pid, scaffolded: true });
      toast("info", "Estructura SDD inicializada (docs/, specs/, src/, README.md) y vinculada a Proyectos.");
    } catch (err) {
      toast("error", err instanceof Error ? err.message : "Error al inicializar la estructura SDD.");
    } finally {
      setRootBusy(false);
    }
  }, [plan.id, plan.name, rootConfig, saveRootConfig, testingMode, toast]);
  const [channel, setChannel] = useState<ExecutionChannel>("api");
  const [sessions, setSessions] = useState<Record<string, NodeTaskSession>>({});
  const [webPasteDraft, setWebPasteDraft] = useState("");
  const [busyAction, setBusyAction] = useState<"generate" | "verify" | null>(null);

  const openNodeDetail = useCallback((nodeId: string) => {
    setSelectedId(nodeId);
    setDetailOpen(true);
  }, []);

  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; camX: number; camY: number } | null>(null);
  const initializedRef = useRef<string>("");

  const commitCamera = useCallback((next: { x: number; y: number; zoom: number }, smooth = false) => {
    cameraRef.current = next;
    setAnimateCamera(smooth);
    setCamera(next);
  }, []);

  const selectedNode = useMemo(() => {
    const direct = nodeMap.get(selectedId);
    if (direct) return direct;
    const hubMatch = stages.find((s) => s.hubNode.id === selectedId)?.hubNode;
    return hubMatch ?? layout.stages[0]?.cards[0]?.node ?? null;
  }, [nodeMap, selectedId, stages, layout.stages]);

  const currentSession: NodeTaskSession = useMemo(() => {
    if (!selectedNode) return { started: false, checked: {}, evidence: "", guideText: "" };
    return (
      sessions[selectedNode.id] ?? {
        started: selectedNode.status === "current",
        checked: {},
        evidence: "",
        guideText: "",
      }
    );
  }, [selectedNode, sessions]);

  const updateCurrentSession = useCallback(
    (patch: Partial<NodeTaskSession> | ((prev: NodeTaskSession) => NodeTaskSession)) => {
      if (!selectedNode) return;
      setSessions((prev) => {
        const base = prev[selectedNode.id] ?? {
          started: selectedNode.status === "current",
          checked: {},
          evidence: "",
          guideText: "",
        };
        const next = typeof patch === "function" ? patch(base) : { ...base, ...patch };
        return { ...prev, [selectedNode.id]: next };
      });
    },
    [selectedNode],
  );

  // Cursor-anchored infinite-plane zoom (zero scrollbars, always centered on cursor or viewport center)
  const applyZoom = useCallback(
    (rawNext: number, anchorClientX?: number, anchorClientY?: number) => {
      const el = viewportRef.current;
      const prev = cameraRef.current;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(rawNext.toFixed(3))));
      if (Math.abs(nextZoom - prev.zoom) < 0.001) return;

      if (!el) {
        commitCamera({ ...prev, zoom: nextZoom }, false);
        return;
      }

      const rect = el.getBoundingClientRect();
      const offsetX = anchorClientX != null ? anchorClientX - rect.left : el.clientWidth / 2;
      const offsetY = anchorClientY != null ? anchorClientY - rect.top : el.clientHeight / 2;
      const worldX = (offsetX - prev.x) / prev.zoom;
      const worldY = (offsetY - prev.y) / prev.zoom;

      commitCamera(
        {
          x: offsetX - worldX * nextZoom,
          y: offsetY - worldY * nextZoom,
          zoom: nextZoom,
        },
        false,
      );
    },
    [commitCamera],
  );

  // Figma-standard Touchpad & Mouse Wheel handler:
  // - Two-finger touchpad swipe (or plain wheel) -> smooth omnidirectional pan (up/down/left/right)
  // - Touchpad pinch-to-zoom or Ctrl/Cmd + wheel -> cursor-anchored smooth zoom
  // - Shift + wheel -> horizontal pan for mouse wheels
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const clampedDelta = Math.max(-120, Math.min(120, e.deltaY));
        const factor = Math.exp(-clampedDelta * 0.008);
        applyZoom(cameraRef.current.zoom * factor, e.clientX, e.clientY);
        return;
      }
      const prev = cameraRef.current;
      const dx = e.shiftKey && Math.abs(e.deltaX) < 1 ? e.deltaY : e.deltaX;
      const dy = e.shiftKey && Math.abs(e.deltaX) < 1 ? 0 : e.deltaY;
      commitCamera({ ...prev, x: prev.x - dx, y: prev.y - dy }, false);
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [applyZoom, commitCamera]);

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
      const z = targetZoom ?? cameraRef.current.zoom;
      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      commitCamera(
        {
          x: el.clientWidth / 2 - cx * z,
          y: el.clientHeight / 2 - cy * z,
          zoom: z,
        },
        true,
      );
    },
    [commitCamera],
  );

  const handleFitAll = useCallback(
    (smooth = true) => {
      const el = viewportRef.current;
      if (!el) return;
      const cw = el.clientWidth || 1000;
      const ch = el.clientHeight || 640;
      const zx = (cw - 72) / Math.max(1, layout.width);
      const zy = (ch - 72) / Math.max(1, layout.height);
      const nextZoom = Math.max(MIN_ZOOM, Math.min(1.0, Number(Math.min(zx, zy).toFixed(3))));
      commitCamera(
        {
          x: (cw - layout.width * nextZoom) / 2,
          y: (ch - layout.height * nextZoom) / 2,
          zoom: nextZoom,
        },
        smooth,
      );
    },
    [layout.width, layout.height, commitCamera],
  );

  // Keyboard shortcuts (Esc to close modal, Space to center map, + / - / 0 for zoom)
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && detailOpen) {
        e.preventDefault();
        setDetailOpen(false);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as Element | null;
      if (t?.closest?.("input, textarea, select, [contenteditable=true], .cm-editor")) return;
      if ((e.code === "Space" || e.key === " ") && !detailOpen) {
        e.preventDefault();
        handleFitAll(true);
      } else if (!detailOpen && (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        const step = 120;
        const prev = cameraRef.current;
        const dx = e.key === "ArrowLeft" ? step : e.key === "ArrowRight" ? -step : 0;
        const dy = e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0;
        commitCamera({ ...prev, x: prev.x + dx, y: prev.y + dy }, true);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        applyZoom(cameraRef.current.zoom * 1.14);
      } else if (e.key === "-") {
        e.preventDefault();
        applyZoom(cameraRef.current.zoom / 1.14);
      } else if (e.key === "0") {
        e.preventDefault();
        handleFitAll(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyZoom, commitCamera, detailOpen, handleFitAll, visible]);

  const handleSelectArea = (areaId: string) => {
    setIsolateChain(false);
    setFocusArea(areaId);
    setFocusSubarea("");
    if (areaId === "all") {
      handleFitAll(true);
      return;
    }
    const targetStage = layout.stages.find((s) => s.stage.areaId === areaId);
    if (targetStage) {
      const firstCard = targetStage.cards[0];
      if (firstCard) setSelectedId(firstCard.node.id);
      const stageBox = {
        x: ROW_LEFT_X,
        y: targetStage.hub.y,
        w: targetStage.rowRight - ROW_LEFT_X,
        h: targetStage.bandBottom - targetStage.hub.y,
      };
      scrollToBox(stageBox, Math.max(0.7, Math.min(0.9, cameraRef.current.zoom)));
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
        scrollToBox(hit.box, Math.max(0.85, cameraRef.current.zoom));
        break;
      }
    }
  };

  // Auto-center the diagram cleanly on initial load / plan change
  useEffect(() => {
    const firstCurrent = layout.stages
      .flatMap((s) => s.cards)
      .find((c) => c.node.status === "current");
    if (firstCurrent) setSelectedId(firstCurrent.node.id);

    if (initializedRef.current === plan.id) return;
    initializedRef.current = plan.id;
    requestAnimationFrame(() => {
      const firstStage = layout.stages[0];
      const el = viewportRef.current;
      if (el && firstStage) {
        const stageBox = {
          x: ROW_LEFT_X,
          y: firstStage.hub.y,
          w: firstStage.rowRight - ROW_LEFT_X,
          h: firstStage.bandBottom - firstStage.hub.y + 120,
        };
        scrollToBox(stageBox, 0.82);
      } else {
        handleFitAll(false);
      }
    });
  }, [plan.id, layout.stages, scrollToBox, handleFitAll]);

  const copyPrompt = async (kind: "generate" | "verify", targetChannel: "agent" | "web") => {
    if (!selectedNode) return;
    let text =
      kind === "generate"
        ? buildProjectNodeGeneratePrompt(plan.name || plan.id, selectedNode, targetChannel)
        : buildProjectNodeVerifyPrompt(plan.name || plan.id, selectedNode, targetChannel);

    if (kind === "verify" && currentSession.evidence.trim()) {
      text += `\n\n--- EVIDENCIA / ENTREGA DEL ESTUDIANTE ---\n${currentSession.evidence.trim()}`;
    }

    const ok = await copyText(text);
    toast(
      ok ? "info" : "error",
      ok
        ? kind === "generate"
          ? `Prompt de guía copiado (${targetChannel === "agent" ? "Agente" : "Chat Web"}).`
          : `Prompt de verificación copiado (${targetChannel === "agent" ? "Agente" : "Chat Web"}).`
        : "No se pudo copiar el prompt.",
    );
  };

  const runApiGenerate = async () => {
    if (!selectedNode) return;
    setBusyAction("generate");
    try {
      const prompt = buildProjectNodeGeneratePrompt(plan.name || plan.id, selectedNode, "web");
      const res = await api.skillGymGenerate(prompt);
      updateCurrentSession({ started: true, guideText: res.raw.trim() });
      toast("info", "Guía del entregable generada con IA.");
    } catch (err) {
      toast("error", err instanceof Error ? err.message : "No se pudo generar con API Key. Revisa tu configuración o usa Chat Web.");
    } finally {
      setBusyAction(null);
    }
  };

  const runApiVerify = async () => {
    if (!selectedNode) return;
    if (!currentSession.evidence.trim()) {
      toast("error", "Primero pega tu código, resumen de cambios o notas en «Tu entrega».");
      return;
    }
    setBusyAction("verify");
    try {
      const basePrompt = buildProjectNodeVerifyPrompt(plan.name || plan.id, selectedNode, "web");
      const checkedList = selectedNode.deliverables
        .map((d) => `- [${currentSession.checked[d] ? "x" : " "}] ${d}`)
        .join("\n");
      const prompt = `${basePrompt}\n\nChecklist marcado por el estudiante:\n${checkedList}\n\nEvidencia / Entrega:\n${currentSession.evidence.trim()}\n\nResponde SOLO con JSON válido: {"passed": boolean, "score": 0-100, "feedback": "resumen breve y mejoras concretas"}.`;
      const res = await api.skillGymGrade(prompt);
      const verdict = parseVerificationPayload(res.raw);
      updateCurrentSession({ started: true, verificationResult: verdict });
      toast("info", verdict.passed ? `Entrega aprobada (${verdict.score}/100).` : `Revisión lista (${verdict.score}/100).`);
    } catch (err) {
      toast("error", err instanceof Error ? err.message : "No se pudo verificar con API Key. Usa Chat Web o revisa tu API en Configuración.");
    } finally {
      setBusyAction(null);
    }
  };

  const applyWebPaste = (mode: "guide" | "verify") => {
    if (!webPasteDraft.trim()) {
      toast("error", "Pega primero la respuesta que te dio el Chat Web.");
      return;
    }
    if (mode === "guide") {
      updateCurrentSession({ started: true, guideText: webPasteDraft.trim() });
      toast("info", "Guía guardada en esta tarea.");
    } else {
      const verdict = parseVerificationPayload(webPasteDraft);
      updateCurrentSession({ started: true, verificationResult: verdict });
      toast("info", verdict.passed ? `Evaluación aplicada: aprobado (${verdict.score}/100).` : `Evaluación aplicada (${verdict.score}/100).`);
    }
    setWebPasteDraft("");
  };

  const allCards = useMemo(() => layout.stages.flatMap((s) => s.cards), [layout.stages]);
  const currentCardIdx = useMemo(
    () => (selectedNode ? allCards.findIndex((c) => c.node.id === selectedNode.id) : -1),
    [allCards, selectedNode],
  );
  const activeFocusLabel = useMemo(() => {
    if (isolateChain && selectedNode) return `Cadena: ${selectedNode.title}`;
    if (focusArea === "all") return "Camino General";
    const areaName = activeAreaFilter?.label ?? focusArea;
    if (!focusSubarea) return areaName;
    const subName = activeAreaFilter?.subareas.find((s) => s.id === focusSubarea)?.label ?? focusSubarea;
    return `${areaName} · ${subName}`;
  }, [isolateChain, selectedNode, focusArea, activeAreaFilter, focusSubarea]);

  const checkedCount = selectedNode
    ? selectedNode.deliverables.filter((d) => currentSession.checked[d]).length
    : 0;
  const totalDeliverables = selectedNode?.deliverables.length ?? 0;

  // Compute strictly separated, non-overlapping orthogonal tracks for all visible relation edges
  const routedVisibleEdges = useMemo(() => {
    const visible = crossEdges
      .map((edge) => {
        const src = layout.cardBoxes.get(edge.from);
        const dst = layout.cardBoxes.get(edge.to);
        if (!src || !dst) return null;

        const inSelectedChain = isolated.edgeIds.has(edge.id);
        const directlyTouchesSelected =
          selectedNode?.id === edge.from || selectedNode?.id === edge.to;
        const endpointsFocused = focusedIds.has(edge.from) && focusedIds.has(edge.to);

        if (!showAllCrossLinks && !directlyTouchesSelected && !(isolateChain && inSelectedChain)) {
          return null;
        }

        const isActive = isolateChain ? inSelectedChain : directlyTouchesSelected;
        const isSoftVisible =
          (showAllCrossLinks && endpointsFocused && !isolateChain) ||
          (inSelectedChain && !isolateChain && showAllCrossLinks);

        if (!isActive && !isSoftVisible) return null;
        return { edge, src, dst, isActive, directlyTouchesSelected };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    // Unique track counters so NO two wires ever share the same vertical or horizontal track!
    const sameStageCounters = new Map<number, number>();
    const outStageCounters = new Map<number, number>();
    const inStageCounters = new Map<number, number>();
    let highwayLane = 0;
    let activeColorIdx = 0;

    return visible.map((item) => {
      const { edge, src, dst, isActive, directlyTouchesSelected } = item;
      const outXOff = edgePortOffsets.outOffset.get(edge.id) ?? 0;
      const inXOff = edgePortOffsets.inOffset.get(edge.id) ?? 0;

      const sx = src.box.x + src.box.w / 2 + outXOff;
      const sy = src.box.y + src.box.h;
      const tx = dst.box.x + dst.box.w / 2 + inXOff;
      const ty = dst.box.y;

      let d: string;
      let labelX: number | null = null;
      let labelY: number | null = null;
      let labelAlign: "middle" | "start" = "middle";

      if (dst.stageIdx === src.stageIdx) {
        // Same-stage relation: clean bottom U-bracket in the inter-stage gap
        const sameIdx = sameStageCounters.get(src.stageIdx) ?? 0;
        sameStageCounters.set(src.stageIdx, sameIdx + 1);
        const by = sy + 20 + sameIdx * 20;
        d = `M ${sx} ${sy} L ${sx} ${by} L ${tx} ${by} L ${tx} ${dst.box.y + dst.box.h + 5}`;
        labelX = (sx + tx) / 2;
        labelY = by;
        labelAlign = "middle";
      } else {
        // Cross-stage vertical flow: private exit gutter -> private right-side vertical highway -> private entry gutter
        const outIdx = outStageCounters.get(src.stageIdx) ?? 0;
        outStageCounters.set(src.stageIdx, outIdx + 1);

        const inIdx = inStageCounters.get(dst.stageIdx) ?? 0;
        inStageCounters.set(dst.stageIdx, inIdx + 1);

        const lane = highwayLane++;
        const busX = layout.maxRowRight + 56 + lane * 30;
        const outY = sy + 24 + outIdx * 16;
        const inY = ty - 14 - Math.min(inIdx, 4) * 10;

        d = `M ${sx} ${sy} L ${sx} ${outY} L ${busX} ${outY} L ${busX} ${inY} L ${tx} ${inY} L ${tx} ${ty - 5}`;
        labelX = busX + 8;
        labelY = (outY + inY) / 2;
        labelAlign = "start";
      }

      const stroke = !isActive
        ? "rgba(148,163,184,0.16)"
        : edge.kind === "decision_yes"
          ? "#34d399"
          : edge.kind === "decision_no"
            ? "#f59e0b"
            : ACTIVE_WIRE_PALETTE[activeColorIdx++ % ACTIVE_WIRE_PALETTE.length]!;

      return {
        edge,
        d,
        stroke,
        isActive,
        directlyTouchesSelected,
        labelX,
        labelY,
        labelAlign,
      };
    });
  }, [crossEdges, layout.cardBoxes, layout.maxRowRight, isolated.edgeIds, selectedNode, focusedIds, showAllCrossLinks, isolateChain, edgePortOffsets]);

  const dynamicSvgWidth = Math.max(
    layout.width,
    layout.maxRowRight + 160 + routedVisibleEdges.length * 30,
  );
  const dynamicSvgHeight = layout.height;

  return (
    <section
      className="relative flex h-[calc(100vh-116px)] min-h-[560px] w-full flex-1 flex-col overflow-hidden bg-bg"
      data-testid="project-blueprint-map"
    >
      {/* Collapsible & Organized Top Navbar */}
      {navHidden ? (
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex items-center gap-1.5">
          <button
            type="button"
            data-testid="project-map-expand-nav-btn"
            onClick={() => setNavHidden(false)}
            className="pointer-events-auto inline-flex items-center gap-2 rounded-xl border border-line bg-panel/95 px-3 py-1.5 text-[11.5px] font-semibold text-text shadow-lg backdrop-blur hover:border-accent"
          >
            <Network size={13} className="text-accent-text" />
            <span>Mapa de Proyectos</span>
            <span className="rounded-md bg-card px-1.5 py-0.5 font-mono text-[10px] text-dim">
              {activeFocusLabel}
            </span>
            <ChevronDown size={13} className="text-dim" />
          </button>
          <div className="pointer-events-auto flex items-center rounded-xl border border-line bg-panel/95 shadow-lg backdrop-blur">
            <button
              type="button"
              aria-label="Alejar diagrama"
              onClick={() => applyZoom(cameraRef.current.zoom / 1.14)}
              className="px-2 py-1.5 text-dim hover:text-text"
            >
              <ZoomOut size={12} />
            </button>
            <button
              type="button"
              onClick={() => handleFitAll(true)}
              title="Centrar y encuadrar mapa"
              className="px-1 font-mono text-[10.5px] text-dim hover:text-text"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Acercar diagrama"
              onClick={() => applyZoom(cameraRef.current.zoom * 1.14)}
              className="px-2 py-1.5 text-dim hover:text-text"
            >
              <ZoomIn size={12} />
            </button>
          </div>
        </div>
      ) : (
        <header
          data-testid="project-map-navbar"
          className="flex flex-none flex-col border-b border-line bg-panel"
        >
          {/* Compact Primary Navbar Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            {/* Group 1: Identity + Progress + Active Filter Pill */}
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex h-7 w-7 flex-none items-center justify-center rounded-lg border border-line bg-card text-accent-text">
                <Network size={14} />
              </span>
              <h1 className="truncate text-[13.5px] font-bold text-text">Mapa de Proyectos</h1>
              <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-[10.5px] text-dim">
                {graph.progress.done}/{graph.progress.total}
              </span>
              <button
                type="button"
                data-testid="project-map-toggle-filters-btn"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((v) => !v)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition",
                  filtersOpen || focusArea !== "all"
                    ? "border-accent/60 bg-accent/15 text-accent-text"
                    : "border-line bg-card text-text hover:bg-hover",
                )}
                title="Desplegar o replegar el selector de áreas y subáreas"
              >
                <SlidersHorizontal size={12} />
                <span className="max-w-[160px] truncate">{activeFocusLabel}</span>
                {filtersOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            </div>

            {/* Group 2: Organized Map Controls */}
            <div className="flex flex-wrap items-center gap-1.5">
              {testingMode && (
                <button
                  type="button"
                  data-testid="project-map-testing-pill"
                  onClick={() => openSettings(true)}
                  className="rounded-lg border border-amber-500/50 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25"
                  title="Modo testing activo: nada se guarda en disco"
                >
                  Testing
                </button>
              )}

              {/* View & Connections group */}
              <div className="flex items-center overflow-hidden rounded-lg border border-line bg-card">
                <button
                  type="button"
                  data-testid="project-map-isolate-btn"
                  aria-pressed={isolateChain}
                  onClick={() => setIsolateChain((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium transition",
                    isolateChain
                      ? "bg-cyan-500/20 text-cyan-200"
                      : "text-text hover:bg-hover",
                  )}
                  title="Aislar únicamente los archivos y APIs conectados al nodo seleccionado"
                >
                  <Filter size={11} /> {isolateChain ? "Aislada" : "Aislar"}
                </button>
                <span className="h-4 w-px bg-line" />
                <button
                  type="button"
                  data-testid="project-map-toggle-links-btn"
                  aria-pressed={showAllCrossLinks}
                  onClick={() => setShowAllCrossLinks((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1 px-2.5 py-1 text-[11px] transition",
                    showAllCrossLinks
                      ? "bg-sky-500/15 text-sky-200"
                      : "text-dim hover:bg-hover hover:text-text",
                  )}
                  title="Alternar entre cables del nodo seleccionado o toda la malla"
                >
                  <Link2 size={11} /> {showAllCrossLinks ? "Todos" : "Selección"}
                </button>
              </div>

              {/* Navigation & Zoom group */}
              <div className="flex items-center overflow-hidden rounded-lg border border-line bg-card">
                <button
                  type="button"
                  onClick={() => {
                    const cur = allCards.find((c) => c.node.status === "current");
                    if (cur) {
                      setSelectedId(cur.node.id);
                      scrollToBox(cur.box);
                    }
                  }}
                  title="Ir a mi posición actual"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-text hover:bg-hover"
                >
                  <Compass size={12} />
                </button>
                <span className="h-4 w-px bg-line" />
                <button
                  type="button"
                  onClick={() => handleFitAll(true)}
                  title="Encuadrar y centrar todo el mapa"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-text hover:bg-hover"
                >
                  <Maximize2 size={12} />
                </button>
                <span className="h-4 w-px bg-line" />
                <button
                  type="button"
                  data-testid="project-map-zoom-out"
                  aria-label="Alejar diagrama"
                  onClick={() => applyZoom(cameraRef.current.zoom / 1.14)}
                  className="px-2 py-1 text-dim hover:bg-hover hover:text-text"
                >
                  <ZoomOut size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => handleFitAll(true)}
                  title="Centrar y encuadrar el mapa"
                  className="px-1.5 font-mono text-[10.5px] text-dim hover:text-text"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  data-testid="project-map-zoom-in"
                  aria-label="Acercar diagrama"
                  onClick={() => applyZoom(cameraRef.current.zoom * 1.14)}
                  className="px-2 py-1 text-dim hover:bg-hover hover:text-text"
                >
                  <ZoomIn size={12} />
                </button>
              </div>

              {onClassicList && (
                <button
                  type="button"
                  data-testid="project-map-classic-btn"
                  onClick={onClassicList}
                  title="Cambiar a vista de lista clásica"
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] text-dim hover:bg-hover hover:text-text"
                >
                  <List size={12} /> Lista
                </button>
              )}

              <button
                type="button"
                data-testid="project-map-collapse-nav-btn"
                onClick={() => {
                  setFiltersOpen(false);
                  setNavHidden(true);
                }}
                title="Replegar toda la barra superior para ver el mapa a pantalla completa"
                className="inline-flex items-center justify-center rounded-lg border border-line bg-card p-1 text-dim hover:bg-hover hover:text-text"
              >
                <ChevronUp size={13} />
              </button>
            </div>
          </div>

          {/* Collapsible Organized Filter Drawer (Areas + Subareas) */}
          {filtersOpen && (
            <div
              data-testid="project-map-filters-drawer"
              className="flex flex-col gap-2 border-t border-line/70 bg-bg/50 px-3 py-2.5"
            >
              <nav className="flex flex-wrap items-center gap-1.5" aria-label="Enfoque de área en el diagrama">
                <span className="mr-1 text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                  Áreas:
                </span>
                <button
                  type="button"
                  data-testid="focus-area-all"
                  aria-pressed={focusArea === "all" && !isolateChain}
                  onClick={() => handleSelectArea("all")}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition",
                    focusArea === "all" && !isolateChain
                      ? "border-accent bg-accent text-white"
                      : "border-line bg-card text-dim hover:border-line-strong hover:text-text",
                  )}
                >
                  Camino General ({stages.length})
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
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition",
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
                  className="inline-flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20"
                >
                  <Link2 size={10} /> Conectores / APIs
                </button>
              </nav>

              {activeAreaFilter && activeAreaFilter.subareas.length > 0 && !isolateChain && (
                <nav
                  className="flex flex-wrap items-center gap-1.5 border-t border-line/50 pt-2"
                  aria-label={`Subáreas de ${activeAreaFilter.label}`}
                  data-testid="focus-subareas-bar"
                >
                  <span className="mr-1 text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                    Subáreas ({activeAreaFilter.label}):
                  </span>
                  <button
                    type="button"
                    aria-pressed={!focusSubarea}
                    onClick={() => handleSelectSubarea("")}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-[11px] transition",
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
                          "rounded-md border px-2 py-0.5 text-[11px] transition",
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
            </div>
          )}
        </header>
      )}

      {/* Full-Width Infinite Pan/Zoom Diagram Viewport (ZERO scrollbars!) */}
      <div className="relative flex min-h-[480px] flex-1 overflow-hidden">
        <div
          ref={viewportRef}
          data-testid="project-blueprint-canvas"
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            dragRef.current = {
              x: e.clientX,
              y: e.clientY,
              camX: cameraRef.current.x,
              camY: cameraRef.current.y,
            };
            setAnimateCamera(false);
            setPanning(true);
          }}
          onMouseMove={(e) => {
            const d = dragRef.current;
            if (!d) return;
            const next = {
              x: d.camX + (e.clientX - d.x),
              y: d.camY + (e.clientY - d.y),
              zoom: cameraRef.current.zoom,
            };
            cameraRef.current = next;
            setCamera(next);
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
            "relative min-h-[480px] flex-1 overflow-hidden bg-[#0b0d12] select-none",
            panning ? "cursor-grabbing" : "cursor-grab",
          )}
        >
          {/* Floating Center / Spacebar Shortcut Pill */}
          <button
            type="button"
            data-testid="project-map-center-btn"
            onClick={() => handleFitAll(true)}
            title="Centrar y encuadrar todo el mapa (Atajo: Espacio)"
            className="absolute bottom-4 right-4 z-20 inline-flex items-center gap-2 rounded-xl border border-line bg-panel/90 px-3 py-1.5 text-[11.5px] font-medium text-text shadow-lg backdrop-blur hover:border-accent hover:bg-panel"
          >
            <Maximize2 size={12} className="text-accent-text" />
            <span>Centrar</span>
            <kbd className="rounded border border-line-strong bg-card px-1.5 py-0.5 font-mono text-[10px] text-dim">
              Espacio
            </kbd>
          </button>

          <div
            style={{
              width: dynamicSvgWidth,
              height: dynamicSvgHeight,
              transform: `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.zoom})`,
              transformOrigin: "0 0",
              position: "absolute",
              left: 0,
              top: 0,
              willChange: "transform",
            }}
            className={animateCamera ? "transition-transform duration-200 ease-out" : undefined}
          >
              {/* Layer 1: Vertical Top-to-Bottom Stage Buses + Strictly Separated Non-Overlapping Relation Wires */}
              <svg
                width={dynamicSvgWidth}
                height={dynamicSvgHeight}
                className="pointer-events-none absolute inset-0 overflow-visible"
              >
                <defs>
                  <marker id="sdd-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                    <path d="M 0 1 L 9 5 L 0 9 z" fill="#7c8598" />
                  </marker>
                  <marker id="sdd-arrow-dim" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                    <path d="M 0 1 L 9 5 L 0 9 z" fill="rgba(148,163,184,0.16)" />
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

                {/* A) SDD Structural Stage Buses (Vertical Top-to-Bottom Flow) */}
                {layout.stages.map((st, idx) => {
                  const stageHasFocusedCard = st.cards.some((c) => focusedIds.has(c.node.id));
                  const stageFocused = !isolateChain
                    ? focusArea === "all" || st.stage.areaId === focusArea || st.stage.areaIds.includes(focusArea)
                    : stageHasFocusedCard;
                  const stroke = stageFocused ? "rgba(124,133,152,0.5)" : "rgba(148,163,184,0.1)";
                  const marker = stageFocused ? "url(#sdd-arrow)" : "url(#sdd-arrow-dim)";
                  const hubCenterX = st.hub.x + st.hub.w / 2;
                  const hubBottomY = st.hub.y + st.hub.h;
                  const hubCenterY = st.hub.y + st.hub.h / 2;
                  const nextStage = layout.stages[idx + 1];

                  return (
                    <g key={`wires-${st.stage.id}`}>
                      {idx === 0 && (
                        <line
                          x1={hubCenterX}
                          y1={Math.max(8, st.hub.y - 34)}
                          x2={hubCenterX}
                          y2={st.hub.y - 4}
                          stroke={stroke}
                          strokeWidth={1.3}
                          markerEnd={marker}
                        />
                      )}
                      {/* Vertical stem from Hub bottom to horizontal stage bus */}
                      <line x1={hubCenterX} y1={hubBottomY} x2={hubCenterX} y2={st.busY} stroke={stroke} strokeWidth={1.3} />
                      {/* Horizontal stage bus bar */}
                      <line
                        x1={Math.min(st.rowMinX, hubCenterX)}
                        y1={st.busY}
                        x2={Math.max(st.rowMaxX, hubCenterX)}
                        y2={st.busY}
                        stroke={stroke}
                        strokeWidth={1.3}
                      />
                      {/* Vertical branches down into each deliverable card */}
                      {st.cards.map((c) => {
                        const cx = c.box.x + c.box.w / 2;
                        const cardFocused = focusedIds.has(c.node.id);
                        return (
                          <line
                            key={`branch-${c.node.id}`}
                            x1={cx}
                            y1={st.busY}
                            x2={cx}
                            y2={c.box.y - 4}
                            stroke={cardFocused ? "rgba(139,149,169,0.62)" : "rgba(148,163,184,0.1)"}
                            strokeWidth={cardFocused ? 1.4 : 1}
                            markerEnd={cardFocused ? "url(#sdd-arrow)" : "url(#sdd-arrow-dim)"}
                          />
                        );
                      })}
                      {/* Left-side vertical spine connecting Stage i -> Stage i+1 downward */}
                      {nextStage && (
                        <path
                          d={[
                            `M ${st.hub.x} ${hubCenterY}`,
                            `L ${LEFT_SPINE_X} ${hubCenterY}`,
                            `L ${LEFT_SPINE_X} ${nextStage.hub.y + nextStage.hub.h / 2}`,
                            `L ${nextStage.hub.x - 4} ${nextStage.hub.y + nextStage.hub.h / 2}`,
                          ].join(" ")}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={1.25}
                          markerEnd={marker}
                        />
                      )}
                    </g>
                  );
                })}

                {/* B) Strictly Separated Non-Overlapping Relation Wires (with bridge halos) */}
                {routedVisibleEdges.map(({ edge, d, stroke, isActive, directlyTouchesSelected, labelX, labelY, labelAlign }) => {
                  const markerId = !isActive
                    ? "url(#sdd-arrow-dim)"
                    : edge.kind === "decision_yes"
                      ? "url(#sdd-arrow-emerald)"
                      : edge.kind === "decision_no"
                        ? "url(#sdd-arrow-amber)"
                        : "url(#sdd-arrow-cyan)";

                  const showLabel = Boolean(edge.label && directlyTouchesSelected && labelX !== null && labelY !== null);
                  const pillW = edge.label ? Math.max(76, edge.label.length * 6.6 + 20) : 0;

                  return (
                    <g key={edge.id} data-testid={`cross-edge-${edge.id}`}>
                      {/* Dark halo under active wire creates clean visual separation at crossings */}
                      {isActive && (
                        <path
                          d={d}
                          fill="none"
                          stroke="#0b0d12"
                          strokeWidth={5.5}
                          strokeLinejoin="round"
                        />
                      )}
                      <path
                        d={d}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={isActive ? 2.1 : 1.1}
                        strokeLinejoin="round"
                        strokeDasharray={edge.kind === "decision_no" ? "5 4" : undefined}
                        markerEnd={markerId}
                      />
                      {showLabel && labelX !== null && labelY !== null && edge.label && (
                        <g transform={`translate(${labelX}, ${labelY})`}>
                          <rect
                            x={labelAlign === "start" ? 0 : -pillW / 2}
                            y={-10}
                            width={pillW}
                            height={20}
                            rx={10}
                            fill="#090d16"
                            stroke={stroke}
                            strokeWidth={1.2}
                          />
                          <text
                            x={labelAlign === "start" ? pillW / 2 : 0}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#f1f5f9"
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
                    <button
                      type="button"
                      data-testid={`project-stage-${st.stage.id}`}
                      onClick={() => openNodeDetail(st.stage.hubNode.id)}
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

                    {st.cards.map(({ node, code, box }) => {
                      const isFocused = focusedIds.has(node.id);
                      const isSelected = selectedNode?.id === node.id;
                      const nodeSess = sessions[node.id];
                      const isApproved = node.status === "done" || Boolean(nodeSess?.verificationResult?.passed);
                      const isInProgress = !isApproved && (node.status === "current" || Boolean(nodeSess?.started));
                      const isConnector = node.kind === "connector";
                      const inCount = connectionCounts.inc.get(node.id) ?? 0;
                      const outCount = connectionCounts.out.get(node.id) ?? 0;

                      return (
                        <button
                          key={node.id}
                          type="button"
                          data-testid={`project-node-${node.id}`}
                          data-focused={isFocused ? "true" : "false"}
                          onClick={() => openNodeDetail(node.id)}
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
                              : isApproved
                                ? "border-emerald-400/60"
                                : isConnector
                                  ? "border-sky-400/40 hover:border-sky-400/70"
                                  : isInProgress && isFocused
                                    ? "border-emerald-400/45"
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
                              {isApproved && <Check size={12} className="flex-none text-emerald-400" />}
                              {!isApproved && node.status === "locked" && <Lock size={11} className="flex-none text-slate-500" />}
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
                            {isApproved ? (
                              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-300">
                                LISTO
                              </span>
                            ) : isInProgress ? (
                              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-sky-300">
                                EN CURSO
                              </span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
          </div>
        </div>

        {/* On-Demand Spacious Node Detail Modal (opens when clicking any node; 100% map width when closed) */}
        {detailOpen && selectedNode && (
          <div
            data-testid="project-node-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`Detalle del nodo ${selectedNode.title}`}
            onClick={(e) => {
              if (e.target === e.currentTarget) setDetailOpen(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
          >
            <div
              data-testid="project-node-inspector"
              className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line-strong bg-panel shadow-2xl"
            >
              {/* Modal Header */}
              <div className="flex flex-none items-start justify-between gap-3 border-b border-line bg-bg/60 px-5 py-4">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={{ backgroundColor: `${selectedNode.color}22`, color: selectedNode.color }}
                    >
                      {kindLabel(selectedNode.kind)} · {selectedNode.areaLabel}
                    </span>
                    <span className="font-mono text-[11px] text-dim">{selectedNode.estimatedWindow}</span>
                    {currentSession.verificationResult?.passed ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-300">
                        <CheckCircle2 size={11} /> Aprobado ({currentSession.verificationResult.score}/100)
                      </span>
                    ) : currentSession.started ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-sky-300">
                        En curso · {checkedCount}/{totalDeliverables}
                      </span>
                    ) : null}
                  </div>
                  <h2 className="text-[18px] font-bold leading-snug text-text">{selectedNode.title}</h2>
                  {selectedNode.artifactPath && (
                    <p className="inline-flex max-w-full items-center gap-1.5 truncate rounded-md border border-sky-400/30 bg-sky-500/10 px-2.5 py-0.5 font-mono text-[11.5px] text-sky-300">
                      <FileCode2 size={12} className="flex-none" />
                      <span className="truncate">{selectedNode.artifactPath}</span>
                    </p>
                  )}
                </div>

                <div className="flex flex-none items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="modal-isolate-chain-btn"
                    onClick={() => {
                      setIsolateChain((v) => !v);
                      setDetailOpen(false);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition",
                      isolateChain
                        ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                        : "border-line bg-card text-text hover:bg-hover",
                    )}
                    title="Cerrar ventana y aislar esta cadena en el mapa"
                  >
                    <Filter size={12} /> {isolateChain ? "Quitar aislamiento" : "Aislar en mapa"}
                  </button>
                  <button
                    type="button"
                    data-testid="project-node-modal-close"
                    aria-label="Cerrar detalle del nodo"
                    onClick={() => setDetailOpen(false)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-card text-dim hover:bg-hover hover:text-text"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>

              {/* Modal Body: Spacious 2-Column Layout showing ALL Node Info + Full Task Runner */}
              <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 md:grid-cols-2">
                {/* Left Column: Context, Deliverables Checklist & Connections */}
                <div className="flex flex-col gap-4">
                  <div className="space-y-2">
                    <p className="text-[12.5px] leading-relaxed text-text">{selectedNode.description}</p>
                    <div className="space-y-1.5 rounded-xl border border-line bg-card/70 p-3 text-[11.5px]">
                      <p className="text-text">
                        <strong className="text-accent-text">SDD:</strong> {selectedNode.sddHint}
                      </p>
                      <p className="text-dim">
                        <strong className="text-text">Entrenamiento previo:</strong> {selectedNode.skillGymHint}
                      </p>
                    </div>
                  </div>

                  {/* Paso 0: Carpeta raíz del proyecto (obligatorio antes de documentar / SDD) */}
                  <div
                    data-testid="project-root-folder-step"
                    className={cn(
                      "space-y-2 rounded-xl border p-3.5 text-[12px]",
                      rootConfig?.rootPath
                        ? "border-emerald-500/35 bg-emerald-500/10"
                        : "border-amber-500/45 bg-amber-500/10",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-text">
                        0. Carpeta raíz del proyecto (obligatorio para SDD)
                      </span>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                          rootConfig?.rootPath ? "bg-emerald-500/20 text-emerald-200" : "bg-amber-500/25 text-amber-200",
                        )}
                      >
                        {rootConfig?.scaffolded ? "SDD listo ✓" : rootConfig?.rootPath ? "Raíz lista" : "Pendiente"}
                      </span>
                    </div>

                    {rootConfig?.rootPath ? (
                      <div className="space-y-2">
                        <p className="truncate font-mono text-[11px] text-emerald-100" title={rootConfig.rootPath}>
                          {rootConfig.rootPath}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {!rootConfig.scaffolded && (
                            <button
                              type="button"
                              disabled={rootBusy}
                              onClick={() => void handleInitSddScaffold()}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                            >
                              Inicializar docs/ · specs/ · src/
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={rootBusy}
                            onClick={() => void handlePickProjectRoot()}
                            className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11px] text-dim hover:text-text"
                          >
                            Cambiar carpeta
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[11.5px] leading-snug text-amber-100/90">
                          Antes de crear la documentación (`docs/openapi.yaml`, `specs/`) y desarrollar con SDD, establece la carpeta raíz local de este proyecto del mes.
                        </p>
                        <button
                          type="button"
                          data-testid="project-pick-root-btn"
                          disabled={rootBusy}
                          onClick={() => void handlePickProjectRoot()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-[11.5px] font-semibold text-black hover:bg-amber-400 disabled:opacity-50"
                        >
                          <FolderGit2 size={13} /> Elegir o crear carpeta raíz
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Paso 1: Checklist interactivo de entregables */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                        1. Qué debes construir
                      </h3>
                      <span className="font-mono text-[11px] text-dim">
                        {checkedCount}/{totalDeliverables}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {selectedNode.deliverables.map((d) => {
                        const isDone = Boolean(currentSession.checked[d]);
                        return (
                          <label
                            key={d}
                            className={cn(
                              "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-[12px] transition",
                              isDone
                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100 line-through decoration-emerald-400/60"
                                : "border-line bg-card text-text hover:border-line-strong",
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={isDone}
                              onChange={(e) =>
                                updateCurrentSession((prev) => ({
                                  ...prev,
                                  started: true,
                                  checked: { ...prev.checked, [d]: e.target.checked },
                                }))
                              }
                              className="mt-0.5 accent-emerald-500"
                            />
                            <span className="leading-snug">{d}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Conexiones del nodo (Recibe de / Alimenta a) */}
                  {(upstreamEdges.length > 0 || downstreamEdges.length > 0) && (
                    <div className="space-y-2.5 rounded-xl border border-line bg-card/50 p-3">
                      <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
                        <Link2 size={12} className="text-sky-400" />
                        Conexiones de arquitectura ({upstreamEdges.length + downstreamEdges.length})
                      </h3>
                      {upstreamEdges.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[10.5px] font-medium text-dim">Recibe contratos / datos de:</p>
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
                                className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-left text-[11.5px] text-text hover:border-sky-400"
                              >
                                <span className="truncate">← {node.title}</span>
                                {edge.label && <span className="flex-none font-mono text-[10px] text-sky-300">{edge.label}</span>}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {downstreamEdges.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[10.5px] font-medium text-dim">Conecta / Alimenta a:</p>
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
                                className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-left text-[11.5px] text-text hover:border-sky-400"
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
                </div>

                {/* Right Column: Actionable Task Runner (Start -> Evidence -> 3-Channel Help & Verify) */}
                <div className="flex flex-col gap-3.5">
                  {!currentSession.started && (
                    <button
                      type="button"
                      data-testid="project-node-start-btn"
                      onClick={() => {
                        updateCurrentSession({ started: true });
                        toast("info", `Tarea iniciada: ${selectedNode.title}`);
                      }}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-accent-strong"
                    >
                      <Play size={14} /> Comenzar esta tarea
                    </button>
                  )}

                  {testingMode && (
                    <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
                      Modo testing activo: puedes probar todo el flujo libremente, nada se guarda en disco.
                    </p>
                  )}

                  {/* Guía generada o pegada si existe */}
                  {currentSession.guideText && (
                    <div className="space-y-1 rounded-xl border border-sky-400/30 bg-sky-500/10 p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-sky-300">Guía / Spec activa</span>
                        <button
                          type="button"
                          onClick={() => updateCurrentSession({ guideText: "" })}
                          className="text-[10.5px] text-dim hover:text-text"
                        >
                          Limpiar
                        </button>
                      </div>
                      <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap font-sans text-[11.5px] leading-relaxed text-slate-200">
                        {currentSession.guideText}
                      </pre>
                    </div>
                  )}

                  {/* Paso 2: Tu entrega / evidencia */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                        2. Tu entrega (código, diff o notas)
                      </h3>
                      {selectedNode.kataDate && selectedNode.areaId !== "all" && (
                        <button
                          type="button"
                          onClick={() => onOpenKata(selectedNode.areaId, selectedNode.kataDate!)}
                          className="text-[11px] font-medium text-accent-text hover:underline"
                        >
                          Abrir archivo local
                        </button>
                      )}
                    </div>
                    <textarea
                      data-testid="project-node-evidence-input"
                      value={currentSession.evidence}
                      onChange={(e) =>
                        updateCurrentSession({ started: true, evidence: e.target.value })
                      }
                      rows={4}
                      placeholder={`Pega aquí tu avance de ${selectedNode.artifactPath || selectedNode.title} (código, decisiones técnicas o resumen de lo que construiste en SDD)...`}
                      className="w-full resize-y rounded-lg border border-line bg-card px-3 py-2 font-mono text-[11.5px] text-text placeholder:font-sans placeholder:text-faint focus:border-accent focus:outline-none"
                    />
                  </div>

                  {/* Paso 3: Elegir cómo generar guía o verificar (API Key | Chat Web | Agente) */}
                  <div className="space-y-2.5 rounded-xl border border-line bg-card/60 p-3">
                    <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
                      <Sparkles size={12} className="text-accent-text" />
                      3. Ayuda y verificación
                    </h3>

                    <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-bg p-0.5">
                      <button
                        type="button"
                        data-testid="channel-tab-api"
                        onClick={() => setChannel("api")}
                        className={cn(
                          "inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition",
                          channel === "api" ? "bg-accent text-white" : "text-dim hover:text-text",
                        )}
                      >
                        <KeyRound size={11} /> API Key
                      </button>
                      <button
                        type="button"
                        data-testid="channel-tab-web"
                        onClick={() => setChannel("web")}
                        className={cn(
                          "inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition",
                          channel === "web" ? "bg-accent text-white" : "text-dim hover:text-text",
                        )}
                      >
                        <Globe size={11} /> Chat Web
                      </button>
                      <button
                        type="button"
                        data-testid="channel-tab-agent"
                        onClick={() => setChannel("agent")}
                        className={cn(
                          "inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition",
                          channel === "agent" ? "bg-accent text-white" : "text-dim hover:text-text",
                        )}
                      >
                        <Bot size={11} /> Agente
                      </button>
                    </div>

                    {channel === "api" && (
                      <div className="space-y-2">
                        <p className="text-[11px] text-dim">
                          Ejecuta directo dentro de Nottece usando tu API Key configurada (sin copiar ni pegar).
                        </p>
                        <div className="flex flex-col gap-1.5">
                          <button
                            type="button"
                            data-testid="project-node-api-generate"
                            disabled={busyAction !== null}
                            onClick={() => void runApiGenerate()}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-[11.5px] font-medium text-text hover:bg-hover disabled:opacity-50"
                          >
                            {busyAction === "generate" ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                            Generar guía paso a paso con IA
                          </button>
                          <button
                            type="button"
                            data-testid="project-node-api-verify"
                            disabled={busyAction !== null}
                            onClick={() => void runApiVerify()}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-[12px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
                          >
                            {busyAction === "verify" ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={13} />}
                            Verificar mi entrega (0–100)
                          </button>
                        </div>
                      </div>
                    )}

                    {channel === "web" && (
                      <div className="space-y-2">
                        <p className="text-[11px] text-dim">
                          <strong>Paso A:</strong> copia el prompt y pégalo en ChatGPT, Claude o Gemini.{" "}
                          <strong>Paso B:</strong> pega aquí su respuesta para aplicarla.
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            data-testid="project-node-gen-web"
                            onClick={() => void copyPrompt("generate", "web")}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 py-1.5 text-[11px] font-medium text-text hover:bg-hover"
                          >
                            <Copy size={11} /> Copiar guía
                          </button>
                          <button
                            type="button"
                            data-testid="project-node-verify-web"
                            onClick={() => void copyPrompt("verify", "web")}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-accent/40 bg-accent/15 px-2 py-1.5 text-[11px] font-medium text-accent-text hover:bg-accent/25"
                          >
                            <Copy size={11} /> Copiar verificación
                          </button>
                        </div>
                        <textarea
                          data-testid="project-node-web-paste"
                          value={webPasteDraft}
                          onChange={(e) => setWebPasteDraft(e.target.value)}
                          rows={3}
                          placeholder="Pega aquí la respuesta del Chat Web (guía o evaluación JSON/texto)..."
                          className="w-full resize-y rounded-lg border border-line bg-bg px-2.5 py-1.5 text-[11.5px] text-text placeholder:text-faint focus:border-accent focus:outline-none"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => applyWebPaste("guide")}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 py-1.5 text-[11px] font-medium text-text hover:bg-hover"
                          >
                            <ClipboardPaste size={11} /> Guardar guía
                          </button>
                          <button
                            type="button"
                            onClick={() => applyWebPaste("verify")}
                            className="inline-flex items-center justify-center gap-1 rounded-lg bg-accent px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-accent-strong"
                          >
                            <Check size={11} /> Aplicar evaluación
                          </button>
                        </div>
                      </div>
                    )}

                    {channel === "agent" && (
                      <div className="space-y-2">
                        <p className="text-[11px] text-dim">
                          Pega este prompt en <strong>Antigravity</strong> o <strong>Claude Code</strong> para que construya o audite directamente tus archivos reales del repositorio SDD.
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            data-testid="project-node-gen-agent"
                            onClick={() => void copyPrompt("generate", "agent")}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 py-1.5 text-[11px] font-medium text-text hover:bg-hover"
                          >
                            <Copy size={11} /> Prompt construir
                          </button>
                          <button
                            type="button"
                            data-testid="project-node-verify-agent"
                            onClick={() => void copyPrompt("verify", "agent")}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-accent/40 bg-accent/15 px-2 py-1.5 text-[11px] font-medium text-accent-text hover:bg-accent/25"
                          >
                            <Copy size={11} /> Prompt auditar
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            updateCurrentSession({
                              started: true,
                              verificationResult: {
                                passed: true,
                                score: 100,
                                feedback: "Marcado como completado tras auditoría del agente local.",
                              },
                            });
                            toast("info", `Entregable marcado como completado: ${selectedNode.title}`);
                          }}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-[11.5px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                        >
                          <CheckCircle2 size={12} /> Marcar como verificado por agente
                        </button>
                      </div>
                    )}
                  </div>

                  {currentSession.verificationResult && (
                    <div
                      className={cn(
                        "space-y-1 rounded-xl border p-3 text-[11.5px]",
                        currentSession.verificationResult.passed
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100"
                          : "border-amber-500/40 bg-amber-500/10 text-amber-100",
                      )}
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span>
                          {currentSession.verificationResult.passed ? "Entrega aprobada" : "Requiere ajustes"}
                        </span>
                        <span className="font-mono">{currentSession.verificationResult.score}/100</span>
                      </div>
                      <p className="whitespace-pre-wrap leading-relaxed opacity-90">
                        {currentSession.verificationResult.feedback}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer: Prev / Next Node Navigation + Projects Board + Close */}
              <div className="flex flex-none flex-wrap items-center justify-between gap-2 border-t border-line bg-bg/60 px-5 py-3">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={currentCardIdx <= 0}
                    onClick={() => {
                      const prev = allCards[currentCardIdx - 1];
                      if (prev) {
                        setSelectedId(prev.node.id);
                        scrollToBox(prev.box);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-[11.5px] text-text hover:bg-hover disabled:opacity-40"
                  >
                    <ChevronLeft size={13} /> Anterior
                  </button>
                  <button
                    type="button"
                    disabled={currentCardIdx < 0 || currentCardIdx >= allCards.length - 1}
                    onClick={() => {
                      const next = allCards[currentCardIdx + 1];
                      if (next) {
                        setSelectedId(next.node.id);
                        scrollToBox(next.box);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-[11.5px] text-text hover:bg-hover disabled:opacity-40"
                  >
                    Siguiente <ChevronRight size={13} />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDetailOpen(false);
                      onProjects();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-[11.5px] font-medium text-text hover:bg-hover"
                  >
                    <FolderGit2 size={13} /> Tablero de Proyectos
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailOpen(false)}
                    className="rounded-lg bg-card px-3 py-1.5 text-[11.5px] font-semibold text-dim hover:bg-hover hover:text-text"
                  >
                    Cerrar (Esc)
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
