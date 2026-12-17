/**
 * Pure Top-Down (Vertical) Decision Flowchart & Process Flow Graph builder
 * for Nottece's Project Map ("Mapa de Proyectos" — Project-Based Learning).
 *
 * Converts a MentorPlan + AreaPracticeView list into a deterministic 2D node graph:
 * - Root Start Node -> Parallel Area Start/Build Lanes -> Subarea Build Nodes
 * - Decision Nodes (Yes / Iterate feedback branches)
 * - Cross-Area Integration ("Bridge") Nodes
 * - Final Capstone / Portfolio Release Convergence Node
 */

import type { AreaPracticeView } from "./areaPracticeView";
import type { MentorPlan } from "./types";

export type ProjectNodeKind = "start" | "build" | "connector" | "decision" | "integration" | "capstone";
export type ProjectNodeStatus = "done" | "current" | "available" | "locked";
export type ProjectEdgeKind = "flow" | "contract" | "decision_yes" | "decision_no" | "integration";

export interface ProjectGraphNode {
  id: string;
  kind: ProjectNodeKind;
  title: string;
  subtitle: string;
  description: string;
  /** Real intermediate file, contract, or API artifact this node produces or bridges (e.g. `api/client.ts`, `db/schema.sql`). */
  artifactPath?: string;
  areaId: string;
  areaLabel: string;
  subareaId?: string;
  subareaLabel?: string;
  /** All areas participating in this node (length > 1 for cross-area integration / capstone). */
  areaIds: string[];
  color: string;
  row: number;
  col: number;
  x: number;
  y: number;
  width: number;
  height: number;
  estimatedWindow: string;
  status: ProjectNodeStatus;
  deliverables: string[];
  skillGymHint: string;
  sddHint: string;
  kataDate?: string;
}

export interface ProjectGraphEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind: ProjectEdgeKind;
}

export interface ProjectSubareaFilter {
  id: string;
  label: string;
  nodeCount: number;
}

export interface ProjectAreaFilter {
  id: string;
  label: string;
  color: string;
  subareas: ProjectSubareaFilter[];
}

export interface ProjectGraph {
  nodes: ProjectGraphNode[];
  edges: ProjectGraphEdge[];
  areas: ProjectAreaFilter[];
  currentNodeIds: string[];
  bounds: { width: number; height: number };
  progress: { done: number; total: number; pct: number };
}

const AREA_COLORS: Record<string, string> = {
  "software-engineering": "#60a5fa", // blue
  frontend: "#f472b6",               // pink/rose
  backend: "#34d399",                // emerald
  databases: "#fbbf24",              // amber
  "tooling-and-quality": "#a78bfa",  // violet
  automation: "#38bdf8",             // sky
  "logica-de-programacion": "#fb923c", // orange
  connector: "#38bdf8",              // sky-cyan (API / Contract glue)
  integration: "#22d3ee",            // cyan
  decision: "#f59e0b",               // amber-gold
  capstone: "#10b981",               // green
};

function areaColor(areaId: string, kind: ProjectNodeKind): string {
  if (kind === "connector") return AREA_COLORS.connector!;
  if (kind === "decision") return AREA_COLORS.decision!;
  if (kind === "integration") return AREA_COLORS.integration!;
  if (kind === "capstone") return AREA_COLORS.capstone!;
  return AREA_COLORS[areaId] ?? "#818cf8";
}

function defaultArtifactPathFor(areaId: string, subareaTitle: string): string {
  const txt = `${areaId} ${subareaTitle}`.toLowerCase();
  if (txt.includes("ux") || txt.includes("ui") || txt.includes("figma")) return "design/tokens.json · figma";
  if (txt.includes("typescript")) return "shared/types/contracts.ts";
  if (txt.includes("javascript")) return "frontend/src/lib/runtime.js";
  if (txt.includes("html")) return "frontend/src/components/semantic.html";
  if (txt.includes("css")) return "frontend/src/styles/tokens.css";
  if (txt.includes("frontend")) return "frontend/src/App.tsx";
  if (txt.includes("database") || txt.includes("sql") || txt.includes("relational")) return "db/migrations/001_schema.sql";
  if (txt.includes("security")) return "backend/src/middleware/auth.ts";
  if (txt.includes("backend") || txt.includes("python")) return "backend/src/routes/api.ts";
  if (txt.includes("software") || txt.includes("foundation")) return "docs/openapi.yaml · specs/";
  if (txt.includes("tooling") || txt.includes("terminal") || txt.includes("git")) return ".github/workflows/ci.yml";
  if (txt.includes("automation")) return "automation/workflows/sync.ts";
  if (txt.includes("logica") || txt.includes("problemas")) return "core/algorithms/solver.py";
  return `src/${normId(areaId)}/${normId(subareaTitle)}.ts`;
}

function normId(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "general";
}

function weekWindowFor(topics: Array<{ targetWeek?: number }>): string {
  const wks = topics
    .map((t) => t.targetWeek)
    .filter((w): w is number => typeof w === "number" && Number.isFinite(w));
  if (!wks.length) return "En el plan";
  const min = Math.min(...wks);
  const max = Math.max(...wks);
  return min === max ? `Semana ${min}` : `Semanas ${min}–${max}`;
}

function defaultDeliverablesFor(areaId: string, subareaTitle: string): string[] {
  const txt = `${areaId} ${subareaTitle}`.toLowerCase();
  if (txt.includes("ux") || txt.includes("ui") || txt.includes("figma")) {
    return [
      "User Flow y wireframes de baja fidelidad validados",
      "Componentes, tokens y pantallas responsivas en Figma/FigCraft",
      "Checklist de accesibilidad WCAG 2.2 AA (contraste y teclado)",
    ];
  }
  if (txt.includes("database") || txt.includes("sql") || txt.includes("relational") || txt.includes("quer")) {
    return [
      "Esquema relacional con claves primarias/foráneas y restricciones",
      "Migraciones reproducibles + consultas críticas verificadas con EXPLAIN",
    ];
  }
  if (txt.includes("backend") || txt.includes("python") || txt.includes("security")) {
    return [
      "Contratos de endpoints (request/response/status codes) documentados",
      "Implementación limpia con manejo de errores y pruebas automatizadas",
    ];
  }
  if (txt.includes("frontend") || txt.includes("html") || txt.includes("css") || txt.includes("javascript") || txt.includes("typescript")) {
    return [
      "Piezas UI reutilizables (Atomic Design) con estados empty/loading/error",
      "Integración tipada y responsive en desktop y móvil",
    ];
  }
  if (txt.includes("tooling") || txt.includes("git") || txt.includes("docker") || txt.includes("quality")) {
    return [
      "Repositorio estructurado con scripts de lint, typecheck y tests",
      "Pipeline CI reproducible y variables de entorno seguras",
    ];
  }
  if (txt.includes("automation") || txt.includes("ia")) {
    return [
      "Mapa de proceso (trigger, inputs, excepciones e idempotencia)",
      "Flujo automatizado verificado con logs y recuperación ante fallos",
    ];
  }
  if (txt.includes("software") || txt.includes("foundation") || txt.includes("requir")) {
    return [
      "Contexto del sistema, requisitos funcionales y criterios de aceptación",
      "README de arquitectura y decisiones técnicas (ADR)",
    ];
  }
  return [
    `Incremento funcional aplicado de ${subareaTitle}`,
    "Evidencia verificable (código, tests o artefacto de diseño)",
  ];
}

function defaultGymHintFor(areaId: string, subareaTitle: string): string {
  const txt = `${areaId} ${subareaTitle}`.toLowerCase();
  if (txt.includes("ux") || txt.includes("ui") || txt.includes("figma")) {
    return "Gimnasio UX/UI (FigCraft): entrena patrones de navbar, cards, Auto Layout y flujos.";
  }
  if (txt.includes("html") || txt.includes("css") || txt.includes("frontend")) {
    return "Gimnasio Frontend UI: practica piezas reutilizables (Atomic Design, Grid/Flexbox, a11y).";
  }
  if (txt.includes("database") || txt.includes("sql")) {
    return "Gimnasio SQL (PGlite): entrena JOINs, agregaciones, índices y EXPLAIN.";
  }
  if (txt.includes("backend") || txt.includes("python") || txt.includes("logica")) {
    return "Gimnasio Lógica/Arquitectura: planifica estructuras, funciones y manejo de fallos antes de codificar.";
  }
  return `Gimnasio de Habilidades: practica 1 reto adaptativo de ${subareaTitle}.`;
}

const NODE_W = 248;
const NODE_H = 108;
const DECISION_W = 236;
const DECISION_H = 102;
const COL_GAP = 290;
const ROW_GAP = 166;
const PAD_X = 90;
const PAD_Y = 72;

/**
 * Builds the deterministic vertical (top-down) Project Blueprint Graph from a MentorPlan.
 */
export function buildProjectGraph(
  plan: MentorPlan,
  practiceAreas: readonly AreaPracticeView[] = [],
): ProjectGraph {
  const practiceByArea = new Map<string, AreaPracticeView>();
  for (const pa of practiceAreas) {
    practiceByArea.set(normId(pa.areaId), pa);
    practiceByArea.set(normId(pa.label), pa);
  }

  const rawNodes: Array<Omit<ProjectGraphNode, "x" | "y">> = [];
  const edges: ProjectGraphEdge[] = [];
  const areaFilters: ProjectAreaFilter[] = [];

  const subplans = plan.subplans ?? [];
  const laneCount = Math.max(1, subplans.length);
  const centerCol = (laneCount - 1) / 2;

  // Row 0: Root Project Start Node
  const rootId = "project-start";
  rawNodes.push({
    id: rootId,
    kind: "start",
    title: `Inicio · ${plan.name || "Proyecto Full Stack"}`,
    subtitle: "SDD Spec & Alcance Inicial",
    description:
      "Punto de partida del proyecto real. Define el problema, el alcance inicial en SDD y activa el avance en paralelo de todas las áreas.",
    areaId: "all",
    areaLabel: "Camino General",
    areaIds: subplans.map((s) => normId(s.areaId || s.area)),
    color: "#6366f1",
    row: 0,
    col: centerCol,
    width: 280,
    height: 100,
    estimatedWindow: "Semana 1",
    status: "done",
    deliverables: [
      "Especificación inicial en SDD (alcance, actores y criterio de éxito)",
      "Repositorio Git creado con estructura base",
    ],
    skillGymHint: "Empieza definiendo requisitos claros antes de escribir código.",
    sddHint: "Vincula este hito a la fase 01–02 de tu proyecto en SDD.",
  });

  // Track last node per area so cross-area integration & final convergence wire cleanly
  const areaEntryNode = new Map<string, string>();
  const areaMidNode = new Map<string, string>();
  const areaEndNode = new Map<string, string>();
  const subareaNodeByKey = new Map<string, string>();
  let maxBuildRow = 1;

  subplans.forEach((sp, colIdx) => {
    const aId = normId(sp.areaId || sp.area);
    const aLabel = sp.area;
    const color = areaColor(aId, "build");
    const pView = practiceByArea.get(aId) ?? practiceByArea.get(normId(aLabel));
    const completedCount = pView?.kata.completedIndices?.length ?? 0;

    // Pick up to 3 representative subareas (groups) for this area's vertical lane
    const groups = [...(sp.groups ?? [])]
      .filter((g) => g.kind !== "bases")
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    // Ensure UX & UI Design is always included if present
    const selectedGroups = groups.length > 0
      ? groups.slice(0, 4)
      : [{ id: "core", title: aLabel, kind: "knowledge", order: 1 }];

    const subareaFilters: ProjectSubareaFilter[] = [];
    let prevId = rootId;

    selectedGroups.forEach((g, gIdx) => {
      const gTopics = (sp.topics ?? []).filter((t) => !t.group || t.group === g.id);
      const doneTopics = gTopics.filter((t) => Boolean(t.completedAt)).length;
      const isDone = gTopics.length > 0 && doneTopics === gTopics.length;
      const isActive = !isDone && (gIdx === 0 || completedCount > 0 || doneTopics > 0);
      const row = gIdx + 1;
      if (row > maxBuildRow) maxBuildRow = row;

      const nodeId = `node:${aId}:${g.id}`;
      const win = weekWindowFor(gTopics);
      rawNodes.push({
        id: nodeId,
        kind: "build",
        title: g.title,
        subtitle: `${aLabel} · ${win}`,
        description: `Incremento real de ${aLabel} enfocado en «${g.title}» (${gTopics.length} temas del plan). Construye la pieza del proyecto real y verifícala antes de integrar.`,
        artifactPath: defaultArtifactPathFor(aId, g.title),
        areaId: aId,
        areaLabel: aLabel,
        subareaId: g.id,
        subareaLabel: g.title,
        areaIds: [aId],
        color,
        row,
        col: colIdx,
        width: NODE_W,
        height: NODE_H,
        estimatedWindow: win,
        status: isDone ? "done" : isActive ? "current" : "available",
        deliverables: defaultDeliverablesFor(aId, g.title),
        skillGymHint: defaultGymHintFor(aId, g.title),
        sddHint: `Conecta este incremento con el módulo «${g.title}» en SDD.`,
        ...(pView?.kata.next?.date ? { kataDate: pView.kata.next.date } : {}),
      });

      edges.push({
        id: `edge:${prevId}->${nodeId}`,
        from: prevId,
        to: nodeId,
        label: gIdx === 0 ? aLabel : undefined,
        kind: "flow",
      });

      if (gIdx === 0) areaEntryNode.set(aId, nodeId);
      if (gIdx === Math.floor(selectedGroups.length / 2)) areaMidNode.set(aId, nodeId);
      areaEndNode.set(aId, nodeId);
      subareaNodeByKey.set(`${aId}:${g.id}`, nodeId);
      subareaFilters.push({ id: g.id, label: g.title, nodeCount: 1 });
      prevId = nodeId;
    });

    areaFilters.push({
      id: aId,
      label: aLabel,
      color,
      subareas: subareaFilters,
    });
  });

  // Row maxBuildRow + 1: Intermediate Product Connectors (Glue Files, APIs, Schemas, Design Tokens)
  // + Decision Gates + Cross-Area Integration Bridges
  const decisionRow = maxBuildRow + 1;
  const integrationRow = maxBuildRow + 2;
  const qaDecisionRow = maxBuildRow + 3;
  const finalRow = maxBuildRow + 4;

  const feEnd = areaEndNode.get("frontend");
  const feStart = areaEntryNode.get("frontend");
  const beEnd = areaEndNode.get("backend");
  const beStart = areaEntryNode.get("backend");
  const dbEnd = areaEndNode.get("databases");
  const dbStart = areaEntryNode.get("databases");
  const seStart = areaEntryNode.get("software-engineering");
  const seEnd = areaEndNode.get("software-engineering");
  const tqEnd = areaEndNode.get("tooling-and-quality");
  const autoEnd = areaEndNode.get("automation");
  const logicEnd = areaEndNode.get("logica-de-programacion");
  const uxNode = subareaNodeByKey.get("frontend:ux-ui-design") ?? feStart;
  const feCoreNode = subareaNodeByKey.get("frontend:core") ?? feEnd;
  const tsNode = subareaNodeByKey.get("frontend:lang-typescript");

  // Direct semantic cross-deliverable contract edges (showing how files/specs feed each other!)
  if (seStart && uxNode) {
    edges.push({ id: `contract:${seStart}->${uxNode}`, from: seStart, to: uxNode, label: "specs/requirements.md", kind: "contract" });
  }
  if (seStart && dbStart) {
    edges.push({ id: `contract:${seStart}->${dbStart}`, from: seStart, to: dbStart, label: "domain-model.md", kind: "contract" });
  }
  if (seStart && beStart) {
    edges.push({ id: `contract:${seStart}->${beStart}`, from: seStart, to: beStart, label: "openapi.yaml", kind: "contract" });
  }
  if (uxNode && feCoreNode && uxNode !== feCoreNode) {
    edges.push({ id: `contract:${uxNode}->${feCoreNode}`, from: uxNode, to: feCoreNode, label: "design/tokens.json", kind: "contract" });
  }
  if (logicEnd && beStart) {
    edges.push({ id: `contract:${logicEnd}->${beStart}`, from: logicEnd, to: beStart, label: "core/services", kind: "contract" });
  }

  const mergeInputs: string[] = [];

  // Intermediate Glue Node 1: Design Tokens & UI Bridge (Figma/UX -> Frontend Components)
  if (feEnd && uxNode) {
    const connDesignId = "connector:design-tokens-bridge";
    rawNodes.push({
      id: connDesignId,
      kind: "connector",
      title: "Conector: Design Tokens & UI Kit",
      subtitle: "Archivo puente · UX/UI → Frontend",
      artifactPath: "frontend/src/styles/tokens.css + components/",
      description:
        "Archivo intermedio que traduce decisiones de UX/UI y Figma (colores, tipografía 8pt, estados y accesibilidad) en tokens CSS y componentes React reutilizables.",
      areaId: "frontend",
      areaLabel: "UX/UI ↔ Frontend",
      subareaId: "ux-ui-design",
      subareaLabel: "UX & UI Design",
      areaIds: ["frontend", ...(seEnd ? ["software-engineering"] : [])],
      color: areaColor("connector", "connector"),
      row: decisionRow,
      col: Math.max(0, centerCol - 1.5),
      width: DECISION_W + 14,
      height: NODE_H,
      estimatedWindow: "Puente UI",
      status: "available",
      deliverables: [
        "tokens.css / theme.ts sincronizado con variables de Figma",
        "Componentes base con contraste WCAG AA y estados completos",
      ],
      skillGymHint: "Usa FigCraft + Live UI Lab para validar los tokens antes de conectar la API.",
      sddHint: "Conecta el sistema de diseño de SDD con la capa visual.",
    });
    edges.push({ id: `edge:${uxNode}->${connDesignId}`, from: uxNode, to: connDesignId, label: "tokens.json", kind: "contract" });
    if (feCoreNode && feCoreNode !== uxNode) {
      edges.push({ id: `edge:${feCoreNode}->${connDesignId}`, from: feCoreNode, to: connDesignId, label: "UI Components", kind: "integration" });
    }
    mergeInputs.push(connDesignId);
  }

  // Intermediate Glue Node 2: Data Access / Repository & ORM Bridge (Databases <-> Backend)
  if (beEnd && dbEnd) {
    const connDbId = "connector:orm-repository-bridge";
    rawNodes.push({
      id: connDbId,
      kind: "connector",
      title: "Conector: Repositorios & Migraciones SQL",
      subtitle: "Archivo puente · Databases ↔ Backend",
      artifactPath: "backend/src/repositories/ + db/migrations/",
      description:
        "Capa intermedia que conecta las tablas SQL con la lógica del Backend: migraciones versionadas, queries parametrizadas, transacciones y mapeo de entidades.",
      areaId: "backend",
      areaLabel: "Backend ↔ Databases",
      areaIds: ["backend", "databases"],
      color: areaColor("connector", "connector"),
      row: decisionRow,
      col: centerCol,
      width: NODE_W + 14,
      height: NODE_H,
      estimatedWindow: "Puente Datos",
      status: "available",
      deliverables: [
        "Migraciones SQL reproducibles conectadas al cliente de BD",
        "Repositorios tipados con manejo de errores y transacciones",
      ],
      skillGymHint: "Entrena SQL (PGlite) y el patrón Repository antes de exponer endpoints.",
      sddHint: "Implementa la capa Data Access & Repositories definida en SDD.",
    });
    edges.push({ id: `edge:${dbEnd}->${connDbId}`, from: dbEnd, to: connDbId, label: "db/schema.sql", kind: "contract" });
    edges.push({ id: `edge:${beEnd}->${connDbId}`, from: beEnd, to: connDbId, label: "Services", kind: "integration" });
    mergeInputs.push(connDbId);

    // Intermediate Glue Node 3: Shared API Client & HTTP Contracts Bridge (Backend -> Frontend)
    if (feEnd) {
      const connApiId = "connector:api-client-contracts";
      rawNodes.push({
        id: connApiId,
        kind: "connector",
        title: "Conector: Cliente API & Contratos HTTP",
        subtitle: "Archivo puente · Backend ↔ Frontend",
        artifactPath: "shared/contracts.ts + frontend/src/api/client.ts",
        description:
          "Capa de contrato que une Backend y Frontend: tipos compartidos (request/response), cliente fetch con auth/retries y manejo de status codes (401/404/429).",
        areaId: "backend",
        areaLabel: "API ↔ Frontend",
        areaIds: ["backend", "frontend"],
        color: areaColor("connector", "connector"),
        row: decisionRow,
        col: Math.min(laneCount - 1, centerCol + 1.5),
        width: NODE_W + 14,
        height: NODE_H,
        estimatedWindow: "Puente API",
        status: "available",
        deliverables: [
          "Contratos TypeScript compartidos entre servidor y cliente",
          "Cliente HTTP tipado con manejo de errores, auth y estados",
        ],
        skillGymHint: "Usa el Backend & HTTP Lab para simular requests y status codes.",
        sddHint: "Materializa el contrato API/IPC de tu especificación SDD.",
      });
      edges.push({ id: `edge:${connDbId}->${connApiId}`, from: connDbId, to: connApiId, label: "REST Endpoints", kind: "contract" });
      if (tsNode) {
        edges.push({ id: `edge:${tsNode}->${connApiId}`, from: tsNode, to: connApiId, label: "contracts.ts", kind: "contract" });
      }
      if (autoEnd) {
        edges.push({ id: `edge:${autoEnd}->${connApiId}`, from: autoEnd, to: connApiId, label: "webhooks", kind: "contract" });
      }
      mergeInputs.push(connApiId);
    }
  }

  // UX/UI Usability Decision Gate (if Frontend exists)
  if (feEnd && uxNode) {
    const decUiId = "decision:ux-ui-validation";
    rawNodes.push({
      id: decUiId,
      kind: "decision",
      title: "¿Flujo UX/UI y A11y validados?",
      subtitle: "Decision Gate · Frontend & UX/UI",
      artifactPath: "docs/usability-audit.md",
      description:
        "Verifica usabilidad, contraste WCAG, navegación por teclado y diseño responsivo antes de conectar la interfaz al backend.",
      areaId: "frontend",
      areaLabel: "Frontend",
      subareaId: "ux-ui-design",
      subareaLabel: "UX & UI Design",
      areaIds: ["frontend", ...(seEnd ? ["software-engineering"] : [])],
      color: areaColor("frontend", "decision"),
      row: decisionRow,
      col: Math.max(0, centerCol - 1.2),
      width: DECISION_W,
      height: DECISION_H,
      estimatedWindow: "Checkpoint UX/UI",
      status: "available",
      deliverables: [
        "Prueba de usabilidad con al menos 1 flujo completo sin bloqueos",
        "Contraste AA y navegación completa por teclado verificados",
      ],
      skillGymHint: "Usa FigCraft / Live UI Lab para afinar jerarquía y estados antes de aprobar.",
      sddHint: "Valida contra los requisitos UI de tu spec en SDD.",
    });
    edges.push({
      id: `edge:${feEnd}->${decUiId}`,
      from: feEnd,
      to: decUiId,
      label: "UI Lista",
      kind: "flow",
    });
    if (seEnd) {
      edges.push({
        id: `edge:${seEnd}->${decUiId}`,
        from: seEnd,
        to: decUiId,
        label: "Criterios",
        kind: "integration",
      });
    }
    mergeInputs.push(decUiId);
  }

  // 3) Full Stack Integration Node (converges Frontend + Backend/DB + any remaining lanes)
  const intFsId = "integration:full-stack-app";
  const allAreaIds = subplans.map((s) => normId(s.areaId || s.area));
  rawNodes.push({
    id: intFsId,
    kind: "integration",
    title: "Integración Full Stack · App Conectada",
    subtitle: "Bridge · Frontend ↔ API ↔ Datos",
    description:
      "Une la interfaz accesible (React/TS + UX/UI) con la API y base de datos reales. Maneja autenticación, estados de carga/error y contratos tipados compartidos.",
    areaId: "all",
    areaLabel: "Integración Full Stack",
    areaIds: allAreaIds,
    color: areaColor("integration", "integration"),
    row: integrationRow,
    col: centerCol,
    width: 288,
    height: NODE_H,
    estimatedWindow: "Hito Integración",
    status: "available",
    deliverables: [
      "Flujo end-to-end funcional: UI → API → Base de Datos → UI",
      "Estados loading, empty, error y auth verificados en navegador",
    ],
    skillGymHint: "Practica contratos TypeScript compartidos y manejo de estados asíncronos.",
    sddHint: "Corresponde al hito de integración vertical en SDD.",
  });

  for (const src of mergeInputs) {
    edges.push({
      id: `edge:${src}->${intFsId}`,
      from: src,
      to: intFsId,
      label: src.startsWith("decision:") ? "Aprobado" : "API + DB",
      kind: src.startsWith("decision:") ? "decision_yes" : "integration",
    });
  }

  // Wire any other areas (Automation, Lógica, etc.) into the Full Stack integration node
  for (const [aId, endId] of areaEndNode.entries()) {
    if (["frontend", "backend", "databases", "software-engineering", "tooling-and-quality"].includes(aId)) continue;
    edges.push({
      id: `edge:${endId}->${intFsId}`,
      from: endId,
      to: intFsId,
      label: aId,
      kind: "integration",
    });
  }

  // 4) Quality & Release Decision Gate
  const qaDecId = "decision:quality-release";
  rawNodes.push({
    id: qaDecId,
    kind: "decision",
    title: "¿Pasan Tests, CI, SEO y A11y?",
    subtitle: "Decision Tree · Release Gate",
    description:
      "Compuerta final de calidad: comprueba tests unitarios/E2E, SEO técnico, Core Web Vitals, accesibilidad y seguridad antes de publicar.",
    areaId: tqEnd ? "tooling-and-quality" : "all",
    areaLabel: "Tooling & Quality",
    areaIds: allAreaIds,
    color: areaColor("decision", "decision"),
    row: qaDecisionRow,
    col: centerCol,
    width: DECISION_W + 24,
    height: DECISION_H,
    estimatedWindow: "Pre-Release",
    status: "locked",
    deliverables: [
      "Suite de tests (unit + E2E) en verde y CI sin fallos",
      "Auditoría de accesibilidad, rendimiento y seguridad aprobada",
    ],
    skillGymHint: "Practica debugging de fallos en CI y tests E2E antes del release.",
    sddHint: "Fase de Calidad y Operaciones en SDD.",
  });

  edges.push({
    id: `edge:${intFsId}->${qaDecId}`,
    from: intFsId,
    to: qaDecId,
    label: "Build RC",
    kind: "flow",
  });
  if (tqEnd) {
    edges.push({
      id: `edge:${tqEnd}->${qaDecId}`,
      from: tqEnd,
      to: qaDecId,
      label: "CI & Tests",
      kind: "integration",
    });
  }
  // Feedback loop edge back to Full Stack Integration if QA fails
  edges.push({
    id: `edge:${qaDecId}->${intFsId}:fix`,
    from: qaDecId,
    to: intFsId,
    label: "Corregir fallos",
    kind: "decision_no",
  });

  // 5) Final Convergence Node (Capstone + GitHub Portfolio)
  const finalId = "project-capstone-final";
  rawNodes.push({
    id: finalId,
    kind: "capstone",
    title: "Hito Final · Producto Desplegado y Portfolio",
    subtitle: "Convergencia Final · Publicable en GitHub",
    description:
      "Todas las áreas convergen en un producto real desplegado, documentado con caso de estudio y listo para sincronizarse con tu GitHub Portfolio.",
    areaId: "all",
    areaLabel: "Entrega Final",
    areaIds: allAreaIds,
    color: areaColor("capstone", "capstone"),
    row: finalRow,
    col: centerCol,
    width: 300,
    height: 112,
    estimatedWindow: plan.end ? `Meta: ${plan.end}` : "Hito Final",
    status: "locked",
    deliverables: [
      "Aplicación desplegada públicamente con README y arquitectura",
      "Caso de estudio UX/UI + técnico publicado en GitHub Portfolio",
    ],
    skillGymHint: "Prepara la defensa técnica y el recorrido del demo.",
    sddHint: "Cierre de entrega final en SDD y publicación en GitHub Portfolio.",
  });

  edges.push({
    id: `edge:${qaDecId}->${finalId}`,
    from: qaDecId,
    to: finalId,
    label: "100% Verificado",
    kind: "decision_yes",
  });

  // Compute deterministic 2D coordinates (Top-Down)
  const nodes: ProjectGraphNode[] = rawNodes.map((n) => ({
    ...n,
    x: Math.round(PAD_X + n.col * COL_GAP + (NODE_W - n.width) / 2),
    y: Math.round(PAD_Y + n.row * ROW_GAP),
  }));

  const maxX = Math.max(...nodes.map((n) => n.x + n.width), 900) + PAD_X;
  const maxY = Math.max(...nodes.map((n) => n.y + n.height), 700) + PAD_Y;

  const done = nodes.filter((n) => n.status === "done").length;
  const total = nodes.length;
  const currentNodeIds = nodes.filter((n) => n.status === "current").map((n) => n.id);

  return {
    nodes,
    edges,
    areas: areaFilters,
    currentNodeIds: currentNodeIds.length ? currentNodeIds : [rootId],
    bounds: { width: maxX, height: maxY },
    progress: { done, total, pct: total > 0 ? Math.round((done / total) * 100) : 0 },
  };
}

/**
 * Returns the set of node IDs that remain fully highlighted under the active Focus-in-Place filter.
 * - focusArea = "all": every node is highlighted.
 * - focusArea = <areaId> & no subarea: nodes belonging to that area + connected integration/decision/capstone nodes.
 * - focusArea = <areaId> & focusSubarea = <subareaId>: exact subarea nodes + their immediate upstream/downstream neighbors.
 */
export function computeFocusedNodeIds(
  graph: ProjectGraph,
  focusArea: string,
  focusSubarea: string,
): Set<string> {
  if (!focusArea || focusArea === "all") {
    return new Set(graph.nodes.map((n) => n.id));
  }
  const focused = new Set<string>();
  for (const n of graph.nodes) {
    if (focusSubarea) {
      if (n.areaId === focusArea && n.subareaId === focusSubarea) {
        focused.add(n.id);
      }
    } else if (n.areaId === focusArea || n.areaIds.includes(focusArea)) {
      focused.add(n.id);
    }
  }
  // When focusing a specific subarea, include its immediate 1-hop upstream/downstream context
  // so the user sees what feeds into it and what it unlocks in the flowchart.
  if (focusSubarea && focused.size > 0) {
    const seeds = [...focused];
    for (const e of graph.edges) {
      if (seeds.includes(e.from)) focused.add(e.to);
      if (seeds.includes(e.to)) focused.add(e.from);
    }
  }
  return focused;
}

/**
 * Traces the full transitive upstream + downstream dependency chain of a single node
 * so the user can "Isolate" one file, API connector, or deliverable and see every
 * connected piece across stages while dimming everything unrelated.
 */
export function computeIsolatedChainIds(graph: ProjectGraph, nodeId: string): {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
} {
  const nodeIds = new Set<string>([nodeId]);
  const edgeIds = new Set<string>();
  const nonFeedbackEdges = graph.edges.filter((e) => e.kind !== "decision_no");

  // BFS upstream (inputs feeding into nodeId)
  const upQueue = [nodeId];
  const seenUp = new Set<string>([nodeId]);
  while (upQueue.length) {
    const cur = upQueue.shift()!;
    for (const e of nonFeedbackEdges) {
      if (e.to === cur) {
        edgeIds.add(e.id);
        nodeIds.add(e.from);
        if (!seenUp.has(e.from)) {
          seenUp.add(e.from);
          upQueue.push(e.from);
        }
      }
    }
  }

  // BFS downstream (deliverables & connectors unlocked by nodeId)
  const downQueue = [nodeId];
  const seenDown = new Set<string>([nodeId]);
  while (downQueue.length) {
    const cur = downQueue.shift()!;
    for (const e of nonFeedbackEdges) {
      if (e.from === cur) {
        edgeIds.add(e.id);
        nodeIds.add(e.to);
        if (!seenDown.has(e.to)) {
          seenDown.add(e.to);
          downQueue.push(e.to);
        }
      }
    }
  }

  return { nodeIds, edgeIds };
}

/**
 * Builds a 3-channel self-contained prompt (Agent / Web Chat) to generate a concrete
 * real-world project task specification for a given node in the Project Map.
 */
export function buildProjectNodeGeneratePrompt(
  planName: string,
  node: ProjectGraphNode,
  channel: "agent" | "web",
): string {
  const modeNote =
    channel === "agent"
      ? "Work directly in the linked SDD / project repository without overwriting existing code unless explicitly requested."
      : "Return a concise Markdown specification + step-by-step checklist I can follow manually or paste into Nottece.";

  return [
    `# Project Map Task Spec — ${node.title}`,
    "",
    `- **Route:** ${planName}`,
    `- **Area / Subarea:** ${node.areaLabel}${node.subareaLabel ? ` → ${node.subareaLabel}` : ""}`,
    `- **Node Type:** ${node.kind} (${node.estimatedWindow})`,
    `- **Channel:** ${channel === "agent" ? "Local Coding Agent" : "Web Chat"}`,
    "",
    "## Goal",
    node.description,
    "",
    "## Required Deliverables",
    ...node.deliverables.map((d) => `- [ ] ${d}`),
    "",
    "## Instructions",
    modeNote,
    "Define concrete acceptance criteria, edge cases, and a verification checklist (100/100 binary rubric) for this real project increment.",
  ].join("\n");
}

/**
 * Builds a 3-channel verification prompt (Agent / Web Chat) to audit a completed
 * project node deliverable against its binary rubric.
 */
export function buildProjectNodeVerifyPrompt(
  planName: string,
  node: ProjectGraphNode,
  channel: "agent" | "web",
): string {
  const auditStep =
    channel === "agent"
      ? "Inspect the actual repository files, run tests/typecheck/lint, and verify each deliverable strictly against evidence."
      : "I will paste my code/diff/design evidence below. Grade strictly against each deliverable and return JSON `{ score, verdict, rubric, errors, feedback }`.";

  return [
    `# Verify Project Map Deliverable — ${node.title}`,
    "",
    `- **Route:** ${planName}`,
    `- **Area / Subarea:** ${node.areaLabel}${node.subareaLabel ? ` → ${node.subareaLabel}` : ""}`,
    `- **Channel:** ${channel === "agent" ? "Local Agent Audit" : "Web Chat Audit"}`,
    "",
    "## Binary Rubric (100/100 required)",
    ...node.deliverables.map((d) => `- [ ] ${d}`),
    "",
    "## Verification Instructions",
    auditStep,
  ].join("\n");
}
