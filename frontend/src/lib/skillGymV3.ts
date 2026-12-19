/**
 * Skill Gym v3.1 — Core Domain Model, 5-Dimension Measurable Difficulty, Prerequisite Graph,
 * Skill × Engine Compatibility Matrix, Deterministic XP (Anti-Farming), 3/7/21d Decay,
 * Event-Sourcing Projection (JSONL), Unified Streak, Placement & Phase Exams.
 */

import type { AtomicReviewInfo, AtomicWeekDayStatus } from "./atomicTypes";

export type GymRankId = "R0" | "R1" | "R2" | "R3" | "R4" | "R5";
export type GymSublevel = 1 | 2 | 3;
export type GymCategoryId = "databases" | "logic" | "frontend" | "backend" | "tooling";
export type GymEngineId = "pglite" | "python" | "typescript" | "javascript" | "html-css" | "http-runner" | "git-cli";
export type ScaffoldingKind = "parsons" | "fill_blanks" | "from_scratch" | "bug_hunt" | "open_rubric";

export interface GymRankSpec {
  id: GymRankId;
  order: number;
  name: string;
  observableCriteria: string;
  minScore: number;
  maxScore: number;
  baseXp: number;
  exercisesPerSublevel: number;
  targetSeconds: number;
  implementedInV1: boolean;
}

export const GYM_RANKS: readonly GymRankSpec[] = [
  {
    id: "R0",
    order: 0,
    name: "Fundamentos",
    observableCriteria: "Escribe consultas/funciones completas desde cero para 1–2 conceptos base (SELECT/WHERE, ORDER BY determinista, COALESCE, agregaciones) sin plantillas regaladas.",
    minScore: 5,
    maxScore: 8,
    baseXp: 50,
    exercisesPerSublevel: 5,
    targetSeconds: 210,
    implementedInV1: true,
  },
  {
    id: "R1",
    order: 1,
    name: "Pre-junior",
    observableCriteria: "Combina 2–3 conceptos con casos borde reales (INNER/LEFT JOIN sin perder filas, NULLs en agregaciones, GROUP BY + HAVING, empates deterministas).",
    minScore: 9,
    maxScore: 12,
    baseXp: 80,
    exercisesPerSublevel: 5,
    targetSeconds: 330,
    implementedInV1: true,
  },
  {
    id: "R2",
    order: 2,
    name: "Junior",
    observableCriteria: "Resuelve micro-problemas exigentes con múltiples edge cases e integridad (Multi-JOIN sin producto cartesiano, CTEs encadenados, Constraints UNIQUE/CHECK/FK).",
    minScore: 13,
    maxScore: 16,
    baseXp: 120,
    exercisesPerSublevel: 6,
    targetSeconds: 450,
    implementedInV1: true,
  },
  {
    id: "R3",
    order: 3,
    name: "Mid-junior",
    observableCriteria: "Optimiza y estructura soluciones limpias: en SQL, Window Functions, índices y verificación determinista con EXPLAIN (FORMAT JSON); en Lógica, complejidad óptima.",
    minScore: 17,
    maxScore: 19,
    baseXp: 160,
    exercisesPerSublevel: 6,
    targetSeconds: 570,
    implementedInV1: true,
  },
  {
    id: "R4",
    order: 4,
    name: "Mid",
    observableCriteria: "Maneja transacciones, aislamiento y concurrencia verificada con interleavings guionizados deterministas (T1/T2) y restricciones combinadas (Variation Theory).",
    minScore: 20,
    maxScore: 22,
    baseXp: 220,
    exercisesPerSublevel: 6,
    targetSeconds: 750,
    implementedInV1: false,
  },
  {
    id: "R5",
    order: 5,
    name: "Senior",
    observableCriteria: "Resuelve problemas abiertos ambiguos con restricciones en conflicto; entrega diseño + justificación escrita evaluada por rúbrica (no verificable solo con tests).",
    minScore: 23,
    maxScore: 25,
    baseXp: 300,
    exercisesPerSublevel: 6,
    targetSeconds: 1200,
    implementedInV1: false,
  },
];

export const RANK_ORDER: Record<GymRankId, number> = {
  R0: 0,
  R1: 1,
  R2: 2,
  R3: 3,
  R4: 4,
  R5: 5,
};

export function getRankSpec(rank: GymRankId): GymRankSpec {
  return GYM_RANKS.find((r) => r.id === rank) ?? GYM_RANKS[0]!;
}

export function nextRankOf(rank: GymRankId): GymRankId | null {
  const idx = RANK_ORDER[rank];
  return GYM_RANKS[idx + 1]?.id ?? null;
}

export interface DifficultyRubricScore {
  conceptsCombined: 1 | 2 | 3 | 4 | 5;
  solutionSize: 1 | 2 | 3 | 4 | 5;
  edgeCases: 1 | 2 | 3 | 4 | 5;
  scaffolding: 1 | 2 | 3 | 4 | 5;
  ambiguity: 1 | 2 | 3 | 4 | 5;
}

export function scoreDifficulty(d: DifficultyRubricScore): { total: number; rank: GymRankId } {
  const total = d.conceptsCombined + d.solutionSize + d.edgeCases + d.scaffolding + d.ambiguity;
  const rank: GymRankId =
    total <= 8 ? "R0" : total <= 12 ? "R1" : total <= 16 ? "R2" : total <= 19 ? "R3" : total <= 22 ? "R4" : "R5";
  return { total, rank };
}

export interface PersonalCalibrationTelemetry {
  userAttempts: number;
  medianSeconds: number;
  avgHintsUsed: number;
  hintlessPasses: number;
  personalDifficultyDelta: -2 | -1 | 0 | 1 | 2;
  lastAttemptAt?: string;
}

export interface GymEngineSpec {
  id: GymEngineId;
  label: string;
  shortLabel: string;
  realEngineReady: boolean;
}

export const GYM_ENGINES: readonly GymEngineSpec[] = [
  { id: "pglite", label: "PostgreSQL (PGlite real)", shortLabel: "PostgreSQL", realEngineReady: true },
  { id: "python", label: "Python 3", shortLabel: "Python", realEngineReady: false },
  { id: "typescript", label: "TypeScript", shortLabel: "TypeScript", realEngineReady: false },
  { id: "javascript", label: "JavaScript", shortLabel: "JavaScript", realEngineReady: false },
  { id: "html-css", label: "HTML + CSS", shortLabel: "HTML + CSS", realEngineReady: false },
  { id: "http-runner", label: "HTTP Runner", shortLabel: "HTTP", realEngineReady: false },
  { id: "git-cli", label: "Git CLI", shortLabel: "Git", realEngineReady: false },
];

export interface GymCategorySpec {
  id: GymCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  verticalSliceReady: boolean;
}

export const GYM_CATEGORIES: readonly GymCategorySpec[] = [
  {
    id: "databases",
    label: "Databases · SQL",
    shortLabel: "Databases",
    description: "Corte vertical v1 (R0–R2) con motor PostgreSQL real (PGlite), datasets visibles y ocultos, ubicación y examen de fase.",
    verticalSliceReady: true,
  },
  {
    id: "logic",
    label: "Lógica de Programación",
    shortLabel: "Lógica",
    description: "Micro-problemas deterministas de flujo, hashing y pipelines puros con motor JS/TS real (visible + oculto).",
    verticalSliceReady: true,
  },
  {
    id: "frontend",
    label: "Frontend · HTML/CSS",
    shortLabel: "Frontend",
    description: "Piezas atómicas de interfaz semántica y accesible con verificación determinista.",
    verticalSliceReady: true,
  },
  {
    id: "backend",
    label: "Backend & HTTP",
    shortLabel: "Backend",
    description: "Contratos HTTP, status codes, validación y auth (401/403) con verificación determinista.",
    verticalSliceReady: true,
  },
  {
    id: "tooling",
    label: "Tooling & Git",
    shortLabel: "Tooling",
    description: "Flujos seguros de Git, ramas, commits atómicos y recuperación sin comandos destructivos.",
    verticalSliceReady: true,
  },
];

export interface GymSubcategorySpec {
  id: string;
  categoryId: GymCategoryId;
  label: string;
}

export const GYM_SUBCATEGORIES: readonly GymSubcategorySpec[] = [
  // Databases / SQL (6 complete subcategories)
  { id: "db.filtering", categoryId: "databases", label: "Consultas, Filtrado y NULL" },
  { id: "db.ordering_agg", categoryId: "databases", label: "Ordenamiento y Agregaciones" },
  { id: "db.joins", categoryId: "databases", label: "Relaciones y JOINs" },
  { id: "db.cte_windows", categoryId: "databases", label: "Subconsultas, CTEs y Windows" },
  { id: "db.ddl_integrity", categoryId: "databases", label: "Modelado, DDL y Constraints" },
  { id: "db.perf_tx", categoryId: "databases", label: "Índices, EXPLAIN y Transacciones" },
  // Lógica de Programación (5 complete subcategories)
  { id: "logic.flow", categoryId: "logic", label: "Flujo, Guard Clauses y Estados" },
  { id: "logic.linear", categoryId: "logic", label: "Arrays, Hashing y Two Pointers" },
  { id: "logic.trees", categoryId: "logic", label: "Pilas, Colas, Recursión y Árboles" },
  { id: "logic.graphs", categoryId: "logic", label: "Grafos, Búsqueda y Ordenamiento" },
  { id: "logic.arch_debug", categoryId: "logic", label: "Arquitectura de Lógica y Debugging" },
  // Frontend (5 complete subcategories)
  { id: "fe.atoms", categoryId: "frontend", label: "HTML Semántico y Átomos UI" },
  { id: "fe.molecules", categoryId: "frontend", label: "Moléculas y Layouts (Flex/Grid)" },
  { id: "fe.organisms", categoryId: "frontend", label: "Organismos y Responsive" },
  { id: "fe.ux_a11y", categoryId: "frontend", label: "UX/UI, Jerarquía y WCAG AA" },
  { id: "fe.state", categoryId: "frontend", label: "Interactividad, Forms y Estado" },
  // Backend & HTTP (4 complete subcategories)
  { id: "be.rest", categoryId: "backend", label: "Contratos REST y Status Codes" },
  { id: "be.validation", categoryId: "backend", label: "Validación, DTOs y Errores" },
  { id: "be.auth", categoryId: "backend", label: "AuthN, AuthZ y Seguridad" },
  { id: "be.resilience", categoryId: "backend", label: "Resiliencia, Caché y Colas" },
  // Tooling & Git (4 complete subcategories)
  { id: "tool.git_flow", categoryId: "tooling", label: "Git: Ramas, Merge y Conflictos" },
  { id: "tool.git_recovery", categoryId: "tooling", label: "Git: Commits y Recuperación Segura" },
  { id: "tool.env_debug", categoryId: "tooling", label: "Entornos, Logs y Puertos" },
  { id: "tool.ci_docker", categoryId: "tooling", label: "Testing, CI y Contenedores" },
];

export interface GymSkillNode {
  id: string;
  categoryId: GymCategoryId;
  subcategoryId: string;
  label: string;
  prerequisites: string[];
  minRank: GymRankId;
  compatibleEngines: GymEngineId[];
}

export const GYM_SKILLS: readonly GymSkillNode[] = [
  // === DATABASES / SQL — Vertical Slice R0 (4 skills across 2 subcategories) ===
  {
    id: "db.sql.select_where",
    categoryId: "databases",
    subcategoryId: "db.filtering",
    label: "SELECT y filtros WHERE compuestos",
    prerequisites: [],
    minRank: "R0",
    compatibleEngines: ["pglite"],
  },
  {
    id: "db.sql.null_coalesce",
    categoryId: "databases",
    subcategoryId: "db.filtering",
    label: "Manejo de NULL, IS NULL y COALESCE",
    prerequisites: ["db.sql.select_where"],
    minRank: "R0",
    compatibleEngines: ["pglite"],
  },
  {
    id: "db.sql.order_limit",
    categoryId: "databases",
    subcategoryId: "db.ordering_agg",
    label: "ORDER BY determinista y LIMIT",
    prerequisites: ["db.sql.select_where"],
    minRank: "R0",
    compatibleEngines: ["pglite"],
  },
  {
    id: "db.sql.aggregates_basic",
    categoryId: "databases",
    subcategoryId: "db.ordering_agg",
    label: "Agregaciones (COUNT, SUM, AVG)",
    prerequisites: ["db.sql.select_where"],
    minRank: "R0",
    compatibleEngines: ["pglite"],
  },

  // === DATABASES / SQL — Vertical Slice R1 (3 skills across 2 subcategories) ===
  {
    id: "db.sql.inner_join",
    categoryId: "databases",
    subcategoryId: "db.joins",
    label: "INNER JOIN entre 2 tablas",
    prerequisites: ["db.sql.select_where", "db.sql.order_limit"],
    minRank: "R1",
    compatibleEngines: ["pglite"],
  },
  {
    id: "db.sql.left_join_null",
    categoryId: "databases",
    subcategoryId: "db.joins",
    label: "LEFT JOIN con NULL y COALESCE",
    prerequisites: ["db.sql.inner_join", "db.sql.null_coalesce"],
    minRank: "R1",
    compatibleEngines: ["pglite"],
  },
  {
    id: "db.sql.group_by_having",
    categoryId: "databases",
    subcategoryId: "db.ordering_agg",
    label: "GROUP BY + HAVING",
    prerequisites: ["db.sql.aggregates_basic"],
    minRank: "R1",
    compatibleEngines: ["pglite"],
  },

  // === DATABASES / SQL — Vertical Slice R2 (3 skills across 3 subcategories) ===
  {
    id: "db.sql.multi_join_dedup",
    categoryId: "databases",
    subcategoryId: "db.joins",
    label: "Multi-JOIN sin duplicación",
    prerequisites: ["db.sql.left_join_null", "db.sql.group_by_having"],
    minRank: "R2",
    compatibleEngines: ["pglite"],
  },
  {
    id: "db.sql.subqueries_cte",
    categoryId: "databases",
    subcategoryId: "db.cte_windows",
    label: "Subconsultas y CTEs (WITH)",
    prerequisites: ["db.sql.group_by_having"],
    minRank: "R2",
    compatibleEngines: ["pglite"],
  },
  {
    id: "db.sql.ddl_constraints",
    categoryId: "databases",
    subcategoryId: "db.ddl_integrity",
    label: "Constraints (UNIQUE, NOT NULL, CHECK, FK)",
    prerequisites: ["db.sql.select_where", "db.sql.null_coalesce"],
    minRank: "R2",
    compatibleEngines: ["pglite"],
  },
  // === DATABASES / SQL — R3/R4 Planned Skills ===
  {
    id: "db.sql.window_functions",
    categoryId: "databases",
    subcategoryId: "db.cte_windows",
    label: "Window Functions (RANK, ROW_NUMBER)",
    prerequisites: ["db.sql.subqueries_cte"],
    minRank: "R3",
    compatibleEngines: ["pglite"],
  },
  {
    id: "db.sql.indexes_explain",
    categoryId: "databases",
    subcategoryId: "db.perf_tx",
    label: "Índices y EXPLAIN (FORMAT JSON)",
    prerequisites: ["db.sql.multi_join_dedup"],
    minRank: "R3",
    compatibleEngines: ["pglite"],
  },
  {
    id: "db.sql.transactions_isolation",
    categoryId: "databases",
    subcategoryId: "db.perf_tx",
    label: "Transacciones e Interleavings (T1/T2)",
    prerequisites: ["db.sql.indexes_explain"],
    minRank: "R4",
    compatibleEngines: ["pglite"],
  },

  // === Expanded Skills for Remaining Categories (strict Skill × Engine matrix) ===
  {
    id: "logic.flow.guard_clauses",
    categoryId: "logic",
    subcategoryId: "logic.flow",
    label: "Guard Clauses & Early Return",
    prerequisites: [],
    minRank: "R0",
    compatibleEngines: ["python", "typescript", "javascript"],
  },
  {
    id: "logic.flow.state_machines",
    categoryId: "logic",
    subcategoryId: "logic.flow",
    label: "Máquinas de Estado",
    prerequisites: ["logic.flow.guard_clauses"],
    minRank: "R1",
    compatibleEngines: ["python", "typescript", "javascript"],
  },
  {
    id: "logic.linear.frequency_map",
    categoryId: "logic",
    subcategoryId: "logic.linear",
    label: "Frequency Map & Hashing",
    prerequisites: ["logic.flow.guard_clauses"],
    minRank: "R0",
    compatibleEngines: ["python", "typescript", "javascript"],
  },
  {
    id: "logic.linear.two_pointers",
    categoryId: "logic",
    subcategoryId: "logic.linear",
    label: "Two Pointers & Sliding Window",
    prerequisites: ["logic.linear.frequency_map"],
    minRank: "R1",
    compatibleEngines: ["python", "typescript", "javascript"],
  },
  {
    id: "logic.trees.recursion",
    categoryId: "logic",
    subcategoryId: "logic.trees",
    label: "Recursión y Recorrido de Árboles",
    prerequisites: ["logic.linear.frequency_map"],
    minRank: "R1",
    compatibleEngines: ["python", "typescript", "javascript"],
  },
  {
    id: "logic.graphs.bfs_dfs",
    categoryId: "logic",
    subcategoryId: "logic.graphs",
    label: "Grafos (BFS / DFS)",
    prerequisites: ["logic.trees.recursion"],
    minRank: "R2",
    compatibleEngines: ["python", "typescript", "javascript"],
  },
  {
    id: "logic.arch.pure_pipelines",
    categoryId: "logic",
    subcategoryId: "logic.arch_debug",
    label: "Funciones Puras y Pipelines",
    prerequisites: ["logic.flow.guard_clauses"],
    minRank: "R1",
    compatibleEngines: ["python", "typescript", "javascript"],
  },
  {
    id: "fe.atoms.semantic_button",
    categoryId: "frontend",
    subcategoryId: "fe.atoms",
    label: "Botón Semántico y Estados",
    prerequisites: [],
    minRank: "R0",
    compatibleEngines: ["html-css"],
  },
  {
    id: "fe.molecules.card_grid",
    categoryId: "frontend",
    subcategoryId: "fe.molecules",
    label: "Card Responsive (Flexbox / Grid)",
    prerequisites: ["fe.atoms.semantic_button"],
    minRank: "R0",
    compatibleEngines: ["html-css"],
  },
  {
    id: "fe.organisms.navbar",
    categoryId: "frontend",
    subcategoryId: "fe.organisms",
    label: "Navbar Sticky Responsive",
    prerequisites: ["fe.molecules.card_grid"],
    minRank: "R1",
    compatibleEngines: ["html-css"],
  },
  {
    id: "fe.ux.contrast_wcag",
    categoryId: "frontend",
    subcategoryId: "fe.ux_a11y",
    label: "Jerarquía Visual y WCAG AA",
    prerequisites: ["fe.atoms.semantic_button"],
    minRank: "R1",
    compatibleEngines: ["html-css"],
  },
  {
    id: "fe.state.form_validation",
    categoryId: "frontend",
    subcategoryId: "fe.state",
    label: "Validación de Formularios y Estados",
    prerequisites: ["fe.molecules.card_grid"],
    minRank: "R1",
    compatibleEngines: ["typescript", "javascript"],
  },
  {
    id: "be.rest.status_codes",
    categoryId: "backend",
    subcategoryId: "be.rest",
    label: "Verbos HTTP y Status Codes",
    prerequisites: [],
    minRank: "R0",
    compatibleEngines: ["http-runner"],
  },
  {
    id: "be.validation.dtos",
    categoryId: "backend",
    subcategoryId: "be.validation",
    label: "Validación de Payloads y Errores",
    prerequisites: ["be.rest.status_codes"],
    minRank: "R1",
    compatibleEngines: ["http-runner"],
  },
  {
    id: "be.auth.401_403",
    categoryId: "backend",
    subcategoryId: "be.auth",
    label: "Frontera 401 vs 403 (AuthN/AuthZ)",
    prerequisites: ["be.rest.status_codes"],
    minRank: "R1",
    compatibleEngines: ["http-runner"],
  },
  {
    id: "be.resilience.idempotency",
    categoryId: "backend",
    subcategoryId: "be.resilience",
    label: "Idempotencia y Rate Limiting (429)",
    prerequisites: ["be.auth.401_403"],
    minRank: "R2",
    compatibleEngines: ["http-runner"],
  },
  {
    id: "tool.git.safe_branch",
    categoryId: "tooling",
    subcategoryId: "tool.git_flow",
    label: "Ramas feature/* y Merge Seguro",
    prerequisites: [],
    minRank: "R0",
    compatibleEngines: ["git-cli"],
  },
  {
    id: "tool.git.safe_revert",
    categoryId: "tooling",
    subcategoryId: "tool.git_recovery",
    label: "Revert y Commits Atómicos",
    prerequisites: ["tool.git.safe_branch"],
    minRank: "R0",
    compatibleEngines: ["git-cli"],
  },
  {
    id: "tool.env.secrets_ports",
    categoryId: "tooling",
    subcategoryId: "tool.env_debug",
    label: "Variables .env y Triage de Puertos",
    prerequisites: [],
    minRank: "R0",
    compatibleEngines: ["git-cli"],
  },
  {
    id: "tool.ci.pipeline",
    categoryId: "tooling",
    subcategoryId: "tool.ci_docker",
    label: "CI Reproducible y Tests",
    prerequisites: ["tool.git.safe_branch"],
    minRank: "R1",
    compatibleEngines: ["git-cli"],
  },
];

export function isEngineCompatibleWithSkill(skillId: string, engineId: GymEngineId): boolean {
  const skill = GYM_SKILLS.find((s) => s.id === skillId);
  if (!skill) return false;
  return skill.compatibleEngines.includes(engineId);
}

export function getCompatibleEnginesForFilter(categoryId: GymCategoryId, subcategoryId: string, skillId: string): GymEngineId[] {
  const skills = GYM_SKILLS.filter(
    (s) =>
      s.categoryId === categoryId &&
      (!subcategoryId || s.subcategoryId === subcategoryId) &&
      (!skillId || s.id === skillId),
  );
  const set = new Set<GymEngineId>();
  for (const s of skills) {
    for (const eng of s.compatibleEngines) set.add(eng);
  }
  return [...set];
}

// =========================================================================
// DETERMINISTIC CONTENT GATE & EXERCISE SCHEMA (>= 2 DATASETS: VISIBLE + HIDDEN)
// =========================================================================

export interface DeterministicDataset {
  id: string;
  visibility: "visible" | "hidden";
  label: string;
  seedSql: string;
  expectedRows?: Record<string, unknown>[];
  orderSensitive?: boolean;
  mustRejectError?: boolean;
  explainAssertions?: {
    requiredNodeTypes?: string[];
    forbiddenNodeTypes?: string[];
  };
  interleavingScript?: Array<{ session: "T1" | "T2"; sql: string }>;
}

export interface ContentGateReport {
  passed: boolean;
  engine: GymEngineId;
  datasetsChecked: number;
  referencePassedAll: boolean;
  buggyFailedAtLeastOne: boolean;
  hardcodedVisibleRejected: boolean;
  executedAt: string;
  errorLog?: string;
}

export interface ApprovedGymExercise {
  id: string;
  fingerprintKey: string;
  categoryId: GymCategoryId;
  subcategoryId: string;
  skillIds: string[];
  engine: GymEngineId;
  difficulty: DifficultyRubricScore;
  difficultyTotal: number;
  rank: GymRankId;
  sublevel: GymSublevel;
  scaffoldingKind: ScaffoldingKind;
  title: string;
  statement: string;
  starterCode: string;
  referenceSolution: string;
  buggyVariant: string;
  datasets: DeterministicDataset[];
  hints: string[];
  rubricForSenior?: string[];
  gateReport?: ContentGateReport;
}

// =========================================================================
// MASTERY, XP, ANTI-FARMING, DECAY (3/7/21d), EVENTS & PROJECTION
// =========================================================================

export interface SkillMasteryState {
  skillId: string;
  rank: GymRankId;
  sublevel: GymSublevel;
  xp: number;
  xpForNextSublevel: number;
  masteryStrength: number; // 0..100
  lastVerifiedAt: string | null;
  reviewStage: 0 | 1 | 2 | 3; // 0=new, 1=3d, 2=7d, 3=21d
  nextReviewDate: string | null; // YYYY-MM-DD
  openErrorIds: string[]; // ONLY deterministic errors!
  solvedExerciseIds: string[];
  telemetry: PersonalCalibrationTelemetry;
}

export interface GymCertification {
  id: string;
  label: string;
  categoryId: string;
  rankOrPhase: string;
  issuedAt: string;
  examSessionId: string;
}

export interface GymEvent {
  id: string;
  type:
    | "attempt_recorded"
    | "xp_awarded"
    | "error_opened"
    | "error_resolved"
    | "review_completed"
    | "placement_completed"
    | "phase_exam_completed"
    | "certification_issued"
    | "freeze_used";
  at: string;
  payload: Record<string, unknown>;
}

export interface PhaseExamRequirementState {
  targetRank: GymRankId;
  nextRank: GymRankId | null;
  unlocked: boolean;
  certified: boolean;
  blockingReasons: string[];
  remediationRequired: number;
  remediationCompleted: number;
}

export interface GymProjectedState {
  masteryBySkill: Record<string, SkillMasteryState>;
  certifications: GymCertification[];
  placementCompletedByCategory: Record<string, boolean>;
  failedExamRemediationByTarget: Record<string, { required: number; completed: number; skillIds: string[] }>;
  activeDates: string[]; // YYYY-MM-DD dates with >=1 deterministic pass or review
  dailyXpByDate: Record<string, number>;
  totalXp: number;
}

export const REVIEW_INTERVAL_DAYS: Record<0 | 1 | 2 | 3, number> = {
  0: 3,
  1: 3,
  2: 7,
  3: 21,
};

export function xpRequiredForSublevel(rank: GymRankId): number {
  const spec = getRankSpec(rank);
  return spec.baseXp * spec.exercisesPerSublevel;
}

/**
 * Deterministic XP formula with Hint penalty and Anti-Farming decay.
 * AI score is NEVER an input here.
 */
export function computeDeterministicXp(opts: {
  exerciseRank: GymRankId;
  userSkillRank: GymRankId;
  hintsUsed: number;
  weeklyRepeatsOfPattern: number;
}): number {
  const base = getRankSpec(opts.exerciseRank).baseXp;
  const hintFactor =
    opts.hintsUsed <= 0 ? 1.0 : opts.hintsUsed === 1 ? 0.75 : opts.hintsUsed === 2 ? 0.5 : 0.3;

  const rankDelta = RANK_ORDER[opts.exerciseRank] - RANK_ORDER[opts.userSkillRank];
  let rankAntiFarm = 1.0;
  if (rankDelta === -1) rankAntiFarm = 0.4;
  else if (rankDelta <= -2) rankAntiFarm = 0.15;

  const repeatFactors = [1.0, 0.5, 0.2, 0];
  const repeatFactor = repeatFactors[Math.min(opts.weeklyRepeatsOfPattern, repeatFactors.length - 1)] ?? 0;

  return Math.round(base * hintFactor * rankAntiFarm * repeatFactor);
}

/**
 * Convert an ISO timestamp to the user's local `YYYY-MM-DD` date key.
 * Date-only strings (`YYYY-MM-DD`) are returned verbatim to avoid UTC shift.
 */
export function localDateFromIso(raw: string): string {
  const s = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return s.slice(0, 10);
}

export function addDaysIso(dateIso: string, days: number): string {
  const d = new Date(`${dateIso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.floor((b - a) / 86400000);
}

/**
 * Computes current mastery strength & AtomicReviewInfo-compatible review status.
 * Decay: -5 pts/day past nextReviewDate (floor 40). Below 60 = overdue (blocks phase exam / dependent skills).
 */
export function computeSkillDecay(
  mastery: SkillMasteryState,
  todayIso: string,
): { strength: number; review: AtomicReviewInfo | null } {
  if (!mastery.nextReviewDate || !mastery.lastVerifiedAt) {
    return { strength: mastery.masteryStrength, review: null };
  }
  const daysOverdue = daysBetweenIso(mastery.nextReviewDate, todayIso);
  if (daysOverdue <= 0) {
    const daysUntilDue = -daysOverdue;
    return {
      strength: mastery.masteryStrength,
      review: {
        status: daysUntilDue <= 1 ? "due_soon" : "fresh",
        nextReviewDate: mastery.nextReviewDate,
        daysUntilDue,
        level: mastery.reviewStage,
      },
    };
  }
  const decayed = Math.max(40, mastery.masteryStrength - daysOverdue * 5);
  return {
    strength: decayed,
    review: {
      status: "overdue",
      nextReviewDate: mastery.nextReviewDate,
      daysUntilDue: -daysOverdue,
      level: mastery.reviewStage,
    },
  };
}

export function defaultSkillMastery(skillId: string, rank: GymRankId = "R0", sublevel: GymSublevel = 1): SkillMasteryState {
  return {
    skillId,
    rank,
    sublevel,
    xp: 0,
    xpForNextSublevel: xpRequiredForSublevel(rank),
    masteryStrength: 100,
    lastVerifiedAt: null,
    reviewStage: 0,
    nextReviewDate: null,
    openErrorIds: [],
    solvedExerciseIds: [],
    telemetry: {
      userAttempts: 0,
      medianSeconds: 0,
      avgHintsUsed: 0,
      hintlessPasses: 0,
      personalDifficultyDelta: 0,
    },
  };
}

export function isSkillUnlocked(
  skillId: string,
  masteryBySkill: Record<string, SkillMasteryState>,
  todayIso: string,
): { unlocked: boolean; missingPrerequisites: string[]; decayedPrerequisites: string[] } {
  const node = GYM_SKILLS.find((s) => s.id === skillId);
  if (!node || node.prerequisites.length === 0) {
    return { unlocked: true, missingPrerequisites: [], decayedPrerequisites: [] };
  }
  const missingPrerequisites: string[] = [];
  const decayedPrerequisites: string[] = [];

  for (const preId of node.prerequisites) {
    const preNode = GYM_SKILLS.find((s) => s.id === preId);
    const m = masteryBySkill[preId];
    const met =
      m &&
      (RANK_ORDER[m.rank] > RANK_ORDER[preNode?.minRank ?? "R0"] ||
        (m.rank === (preNode?.minRank ?? "R0") && m.sublevel >= 3)) &&
      m.openErrorIds.length === 0;

    if (!met) {
      missingPrerequisites.push(preNode?.label ?? preId);
    } else if (m) {
      const { strength } = computeSkillDecay(m, todayIso);
      if (strength < 60) {
        decayedPrerequisites.push(preNode?.label ?? preId);
      }
    }
  }

  return {
    unlocked: missingPrerequisites.length === 0 && decayedPrerequisites.length === 0,
    missingPrerequisites,
    decayedPrerequisites,
  };
}

/**
 * Projects the append-only JSONL event log into current SkillMasteryState, certifications, and streaks.
 */
export function projectGymEvents(events: readonly GymEvent[]): GymProjectedState {
  const masteryBySkill: Record<string, SkillMasteryState> = {};
  for (const s of GYM_SKILLS) {
    masteryBySkill[s.id] = defaultSkillMastery(s.id, "R0", 1);
  }

  const certifications: GymCertification[] = [];
  const placementCompletedByCategory: Record<string, boolean> = {};
  const failedExamRemediationByTarget: Record<string, { required: number; completed: number; skillIds: string[] }> = {};
  const activeDatesSet = new Set<string>();
  const dailyXpByDate: Record<string, number> = {};
  let totalXp = 0;

  for (const ev of events) {
    const dayKey = localDateFromIso(ev.at);
    const p = ev.payload;

    if (ev.type === "placement_completed") {
      const cat = String(p.categoryId ?? "");
      if (cat) placementCompletedByCategory[cat] = true;
      const assigned = (p.assignedRankBySkill ?? {}) as Record<string, { rank: GymRankId; sublevel: GymSublevel; strength?: number }>;
      for (const [sid, info] of Object.entries(assigned)) {
        const cur = masteryBySkill[sid] ?? defaultSkillMastery(sid);
        cur.rank = info.rank;
        cur.sublevel = info.sublevel;
        cur.xpForNextSublevel = xpRequiredForSublevel(info.rank);
        cur.masteryStrength = info.strength ?? 100;
        cur.lastVerifiedAt = ev.at;
        if ((info.strength ?? 100) < 100) {
          cur.reviewStage = 2;
          cur.nextReviewDate = addDaysIso(dayKey, 7);
        }
        masteryBySkill[sid] = cur;
      }
    } else if (ev.type === "attempt_recorded") {
      const skillId = String(p.skillId ?? "");
      const m = masteryBySkill[skillId];
      if (!m) continue;
      const passed = Boolean(p.deterministicPassed);
      const seconds = Math.max(1, Number(p.seconds ?? 60));
      const hintsUsed = Math.max(0, Number(p.hintsUsed ?? 0));
      const exerciseId = String(p.exerciseId ?? "");
      const xpAwarded = passed ? Math.max(0, Number(p.xpAwarded ?? 0)) : 0;

      // Update personal single-user telemetry (NO passRate!)
      const prevN = m.telemetry.userAttempts;
      m.telemetry.userAttempts = prevN + 1;
      m.telemetry.medianSeconds = Math.round((m.telemetry.medianSeconds * prevN + seconds) / (prevN + 1));
      m.telemetry.avgHintsUsed = Number(((m.telemetry.avgHintsUsed * prevN + hintsUsed) / (prevN + 1)).toFixed(2));
      if (passed && hintsUsed === 0) m.telemetry.hintlessPasses += 1;
      const targetSec = getRankSpec(m.rank).targetSeconds;
      if (m.telemetry.medianSeconds < targetSec * 0.5 && m.telemetry.avgHintsUsed < 0.5) {
        m.telemetry.personalDifficultyDelta = 1;
      } else if (m.telemetry.medianSeconds > targetSec * 2 || m.telemetry.avgHintsUsed >= 2) {
        m.telemetry.personalDifficultyDelta = -1;
      } else {
        m.telemetry.personalDifficultyDelta = 0;
      }
      m.telemetry.lastAttemptAt = ev.at;

      if (passed) {
        activeDatesSet.add(dayKey);
        totalXp += xpAwarded;
        dailyXpByDate[dayKey] = (dailyXpByDate[dayKey] ?? 0) + xpAwarded;
        m.xp += xpAwarded;
        m.masteryStrength = 100;
        m.lastVerifiedAt = ev.at;
        const nextStage = Math.min(3, m.reviewStage + 1) as 0 | 1 | 2 | 3;
        m.reviewStage = nextStage;
        m.nextReviewDate = addDaysIso(dayKey, REVIEW_INTERVAL_DAYS[nextStage]);
        if (exerciseId && !m.solvedExerciseIds.includes(exerciseId)) {
          m.solvedExerciseIds.push(exerciseId);
        }

        // Advance sublevel (1->2->3) ONLY when xp met AND 0 open deterministic errors
        while (m.sublevel < 3 && m.xp >= m.xpForNextSublevel && m.openErrorIds.length === 0) {
          m.xp -= m.xpForNextSublevel;
          m.sublevel = (m.sublevel + 1) as GymSublevel;
        }

        // Progress any active exam remediation (no timer, 2 isomorphic drills)
        for (const key of Object.keys(failedExamRemediationByTarget)) {
          const rem = failedExamRemediationByTarget[key]!;
          if (rem.skillIds.includes(skillId) && rem.completed < rem.required) {
            rem.completed += 1;
          }
        }
      }
    } else if (ev.type === "review_completed") {
      const skillId = String(p.skillId ?? "");
      const m = masteryBySkill[skillId];
      if (!m) continue;
      activeDatesSet.add(dayKey);
      const xpAwarded = Math.max(0, Number(p.xpAwarded ?? 15));
      totalXp += xpAwarded;
      dailyXpByDate[dayKey] = (dailyXpByDate[dayKey] ?? 0) + xpAwarded;
      m.masteryStrength = 100;
      m.lastVerifiedAt = ev.at;
      const nextStage = Math.min(3, m.reviewStage + 1) as 0 | 1 | 2 | 3;
      m.reviewStage = nextStage;
      m.nextReviewDate = addDaysIso(dayKey, REVIEW_INTERVAL_DAYS[nextStage]);
    } else if (ev.type === "error_opened") {
      const skillId = String(p.skillId ?? "");
      const errId = String(p.errorId ?? "");
      const m = masteryBySkill[skillId];
      if (m && errId && !m.openErrorIds.includes(errId)) {
        m.openErrorIds.push(errId);
      }
    } else if (ev.type === "error_resolved") {
      const skillId = String(p.skillId ?? "");
      const errId = String(p.errorId ?? "");
      const m = masteryBySkill[skillId];
      if (m && errId) {
        m.openErrorIds = m.openErrorIds.filter((id) => id !== errId);
        while (m.sublevel < 3 && m.xp >= m.xpForNextSublevel && m.openErrorIds.length === 0) {
          m.xp -= m.xpForNextSublevel;
          m.sublevel = (m.sublevel + 1) as GymSublevel;
        }
      }
    } else if (ev.type === "phase_exam_completed") {
      const targetId = String(p.targetId ?? "");
      const passed = Boolean(p.passed);
      if (passed) {
        activeDatesSet.add(dayKey);
        delete failedExamRemediationByTarget[targetId];
        const categoryId = String(p.categoryId ?? "");
        const promotedRank = p.promotedRank as GymRankId | undefined;
        if (categoryId && promotedRank) {
          for (const s of GYM_SKILLS.filter((n) => n.categoryId === categoryId)) {
            const m = masteryBySkill[s.id];
            if (m && RANK_ORDER[m.rank] < RANK_ORDER[promotedRank] && RANK_ORDER[s.minRank] <= RANK_ORDER[promotedRank]) {
              m.rank = promotedRank;
              m.sublevel = 1;
              m.xp = 0;
              m.xpForNextSublevel = xpRequiredForSublevel(promotedRank);
            }
          }
        }
      } else {
        const failedSkills = Array.isArray(p.failedSkillIds) ? p.failedSkillIds.map(String) : [];
        failedExamRemediationByTarget[targetId] = {
          required: 2,
          completed: 0,
          skillIds: failedSkills,
        };
      }
    } else if (ev.type === "certification_issued") {
      certifications.push({
        id: String(p.id ?? ev.id),
        label: String(p.label ?? ""),
        categoryId: String(p.categoryId ?? ""),
        rankOrPhase: String(p.rankOrPhase ?? ""),
        issuedAt: ev.at,
        examSessionId: String(p.examSessionId ?? ""),
      });
    }
  }

  return {
    masteryBySkill,
    certifications,
    placementCompletedByCategory,
    failedExamRemediationByTarget,
    activeDates: [...activeDatesSet].sort(),
    dailyXpByDate,
    totalXp,
  };
}

/**
 * Computes conservative initial skill ranks from an adaptive placement exam (~12 questions).
 * - Approved skill at R2 -> sets skill to R2·1 AND direct prerequisites in R0–R1 to R1·3 (strength 70, review in 7d).
 * - Unassessed skills with no approved descendant stay at R0·1.
 */
export function computePlacementAssignments(
  categoryId: GymCategoryId,
  answers: Array<{ skillId: string; rank: GymRankId; passed: boolean }>,
): Record<string, { rank: GymRankId; sublevel: GymSublevel; strength: number }> {
  const catSkills = GYM_SKILLS.filter((s) => s.categoryId === categoryId);
  const out: Record<string, { rank: GymRankId; sublevel: GymSublevel; strength: number }> = {};

  for (const s of catSkills) {
    out[s.id] = { rank: "R0", sublevel: 1, strength: 100 };
  }

  for (const ans of answers) {
    if (!ans.passed) continue;
    const cur = out[ans.skillId];
    if (!cur || RANK_ORDER[ans.rank] >= RANK_ORDER[cur.rank]) {
      out[ans.skillId] = { rank: ans.rank, sublevel: 1, strength: 100 };
    }
    // Conservative prerequisite inference for approved R1/R2 skills
    if (RANK_ORDER[ans.rank] >= RANK_ORDER.R1) {
      const node = catSkills.find((s) => s.id === ans.skillId);
      for (const preId of node?.prerequisites ?? []) {
        const preCur = out[preId];
        if (preCur && RANK_ORDER[preCur.rank] < RANK_ORDER.R1) {
          out[preId] = { rank: "R1", sublevel: 3, strength: 70 };
        }
      }
    }
  }

  return out;
}

/**
 * Computes Category Rank & Phase Exam eligibility strictly from skill mastery + certifications.
 */
export function computeCategoryProgress(
  categoryId: GymCategoryId,
  projected: GymProjectedState,
  todayIso: string,
): {
  currentRank: GymRankId;
  pct: number;
  exam: PhaseExamRequirementState;
} {
  const certs = projected.certifications.filter((c) => c.categoryId === categoryId);
  let currentRank: GymRankId = "R0";
  for (const r of ["R0", "R1", "R2", "R3"] as GymRankId[]) {
    if (certs.some((c) => c.rankOrPhase === r)) {
      currentRank = nextRankOf(r) ?? r;
    }
  }

  const rankSkills = GYM_SKILLS.filter(
    (s) => s.categoryId === categoryId && RANK_ORDER[s.minRank] <= RANK_ORDER[currentRank],
  );
  const totalSlots = Math.max(1, rankSkills.length * 3);
  let filledSlots = 0;
  const blockingReasons: string[] = [];

  for (const s of rankSkills) {
    const m = projected.masteryBySkill[s.id] ?? defaultSkillMastery(s.id);
    if (RANK_ORDER[m.rank] > RANK_ORDER[currentRank]) {
      filledSlots += 3;
    } else if (m.rank === currentRank) {
      filledSlots += m.sublevel === 3 && m.xp >= m.xpForNextSublevel ? 3 : m.sublevel - 1 + Math.min(1, m.xp / Math.max(1, m.xpForNextSublevel));
      if (m.sublevel < 3) {
        blockingReasons.push(`${s.label}: requiere Subnivel 3 (actual ${m.sublevel}/3)`);
      }
    } else {
      blockingReasons.push(`${s.label}: requiere rango ${currentRank}`);
    }
    if (m.openErrorIds.length > 0) {
      blockingReasons.push(`${s.label}: ${m.openErrorIds.length} error(es) deterministas abiertos`);
    }
    const { strength } = computeSkillDecay(m, todayIso);
    if (strength < 60) {
      blockingReasons.push(`${s.label}: dominio decaído (${strength}%) — requiere 1 repaso`);
    }
  }

  const targetKey = `${categoryId}:${currentRank}`;
  const rem = projected.failedExamRemediationByTarget[targetKey];
  if (rem && rem.completed < rem.required) {
    blockingReasons.push(`Refuerzo post-examen: ${rem.completed}/${rem.required} retos isomórficos aprobados`);
  }

  const pct = Math.min(100, Math.round((filledSlots / totalSlots) * 100));
  return {
    currentRank,
    pct,
    exam: {
      targetRank: currentRank,
      nextRank: nextRankOf(currentRank),
      unlocked: blockingReasons.length === 0,
      certified: certs.some((c) => c.rankOrPhase === currentRank),
      blockingReasons,
      remediationRequired: rem?.required ?? 0,
      remediationCompleted: rem?.completed ?? 0,
    },
  };
}

/**
 * Computes Unified Streak (Atomic Learning + Skill Gym) with module breakdown.
 */
export function computeUnifiedStreak(opts: {
  gymActiveDates: string[];
  gymDailyXpByDate: Record<string, number>;
  atomicActiveDates?: string[];
  atomicDailyXp?: number;
  todayIso: string;
  maxFreezes?: number;
}): {
  streakDays: number;
  activeToday: boolean;
  gymTodayXp: number;
  atomicTodayXp: number;
  weeklyXp: number;
  weeklyGoalXp: number;
  weekDays: AtomicWeekDayStatus[];
  freezesAvailable: number;
  maxFreezes: number;
} {
  const maxFreezes = opts.maxFreezes ?? 2;
  const combined = new Set<string>([...opts.gymActiveDates, ...(opts.atomicActiveDates ?? [])]);
  const activeToday = combined.has(opts.todayIso);

  let streakDays = 0;
  let freezesUsed = 0;
  let cursor = activeToday ? opts.todayIso : addDaysIso(opts.todayIso, -1);

  for (let i = 0; i < 365; i++) {
    if (combined.has(cursor)) {
      streakDays += 1;
    } else if (freezesUsed < maxFreezes && streakDays > 0) {
      freezesUsed += 1;
    } else {
      break;
    }
    cursor = addDaysIso(cursor, -1);
  }

  const labels = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  const weekDays: AtomicWeekDayStatus[] = [];
  let weeklyXp = 0;
  for (let offset = -6; offset <= 0; offset++) {
    const dk = addDaysIso(opts.todayIso, offset);
    const dt = new Date(`${dk}T00:00:00Z`);
    weeklyXp += opts.gymDailyXpByDate[dk] ?? 0;
    weekDays.push({
      dayKey: dk,
      label: labels[dt.getUTCDay()] ?? "",
      active: combined.has(dk),
      isToday: offset === 0,
      isPast: offset < 0,
    });
  }

  return {
    streakDays,
    activeToday,
    gymTodayXp: opts.gymDailyXpByDate[opts.todayIso] ?? 0,
    atomicTodayXp: opts.atomicDailyXp ?? 0,
    weeklyXp: weeklyXp + (opts.atomicDailyXp ?? 0),
    weeklyGoalXp: 250,
    weekDays,
    freezesAvailable: Math.max(0, maxFreezes - freezesUsed),
    maxFreezes,
  };
}
