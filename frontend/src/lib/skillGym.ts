/**
 * Adaptive, Non-Repeating Skill Gym Engine — 3-Axis Architecture:
 * 1) Category (Discipline): Lógica de Programación · Frontend · Databases · Backend & Sistemas · Tooling & DevOps
 * 2) Subcategory -> Concrete Skill (tool-agnostic)
 * 3) Medium (Language / Engine / Lab) chosen freely by the user (Python, TS, JS, HTML+CSS, Tailwind, React,
 *    FigCraft, PostgreSQL PGlite, SQLite, NoSQL Mongo JSON, Redis Sim, HTTP Map, FastAPI, Node, Git Sim, Shell, Docker)
 *
 * Includes:
 * - 7 research-backed pedagogical exercise methods (Parsons, Dry Run, Bug-Hunt, Design-First, Variation Theory, Contrastive, Boss).
 * - Closed-loop Error-Driven Remediation consuming real unresolved StudyErrorManager records.
 * - Guaranteed 0-repeat Problem Fingerprint Registry & real domain SQL / NoSQL seeds.
 */

export type GymTrackId = "logic" | "frontend" | "databases" | "backend" | "tooling";

export type GymLabKind = "code" | "live_ui" | "figcraft" | "sql" | "nosql" | "http_arch" | "git";
export type GymChannel = "agent" | "web" | "api";
export type GymDifficulty = 1 | 2 | 3 | 4;

export type GymMethodId =
  | "parsons"
  | "dry-run"
  | "bug-hunt"
  | "design-first"
  | "variation"
  | "contrastive"
  | "interleaved-boss";

export interface GymMethodMeta {
  id: GymMethodId;
  label: string;
  shortLabel: string;
  instruction: string;
}

export const GYM_METHODS: Record<GymMethodId, GymMethodMeta> = {
  parsons: {
    id: "parsons",
    label: "Esqueleto Guiado (Parsons)",
    shortLabel: "Guiado",
    instruction: "Completa los bloques críticos del esqueleto respetando el orden lógico y las invariantes.",
  },
  "dry-run": {
    id: "dry-run",
    label: "Trazado Manual (Dry Run)",
    shortLabel: "Dry Run",
    instruction: "Traza primero la ejecución paso a paso (tabla de estados/variables) en un caso normal y un edge case antes de implementar.",
  },
  "bug-hunt": {
    id: "bug-hunt",
    label: "Bug-Hunt & Refactor Dirigido",
    shortLabel: "Bug-Hunt",
    instruction: "Diagnostica la causa raíz del bug sutil presente en el escenario, explica por qué falla y entrega la versión corregida.",
  },
  "design-first": {
    id: "design-first",
    label: "Design-First (Plan → Código)",
    shortLabel: "Design-First",
    instruction: "Escribe un plan breve de 3 puntos (entradas/contrato, estructura elegida y casos borde) antes de construir la solución.",
  },
  variation: {
    id: "variation",
    label: "Variation Theory (Giro de Restricción)",
    shortLabel: "Variación",
    instruction: "Mantén el patrón central pero adapta tu diseño a la restricción exigente indicada sin perder claridad.",
  },
  contrastive: {
    id: "contrastive",
    label: "Caso Contrastivo (Trade-off A vs B)",
    shortLabel: "Trade-off",
    instruction: "Compara dos enfoques posibles, justifica el trade-off en 2 líneas e implementa la opción ganadora.",
  },
  "interleaved-boss": {
    id: "interleaved-boss",
    label: "Síntesis Intercalada (Boss)",
    shortLabel: "Boss",
    instruction: "Problema abierto sin pistas: identifica qué patrón/arquitectura aplica y defiéndelo con evidencia verificable.",
  },
};

export interface GymMediumSpec {
  id: string;
  label: string;
  shortLabel: string;
  lab: GymLabKind;
  language: string;
  subcategoryIds?: string[]; // If omitted, compatible with all subcategories of the track
}

export interface GymSubcategorySpec {
  id: string;
  label: string;
  skills: string[];
  defaultMediumId?: string;
}

export interface GymTrackSpec {
  id: GymTrackId;
  label: string;
  shortLabel: string;
  cognitiveFocus: string;
  pedagogyNote: string;
  subcategories: GymSubcategorySpec[];
  mediums: GymMediumSpec[];
  patterns: string[]; // Flattened list of all skills across subcategories
  domains: string[];
  constraints: string[];
}

export interface GymErrorSignal {
  id: string;
  category: string;
  topic: string;
  discipline: string;
  skill: string;
  explanation: string;
  fix_en: string;
  repeat_count: number;
  last_seen: string;
}

export interface GymFingerprint {
  key: string;
  trackId: GymTrackId;
  pattern: string;
  domain: string;
  constraint: string;
  mediumId?: string;
  difficulty: GymDifficulty;
  at: string;
}

export interface GymDrill {
  id: string;
  fingerprintKey: string;
  trackId: GymTrackId;
  subcategoryId: string;
  subcategoryLabel: string;
  mediumId: string;
  mediumLabel: string;
  lab: GymLabKind;
  language: string;
  difficulty: GymDifficulty;
  method: GymMethodId;
  pattern: string;
  domain: string;
  constraint: string;
  interleaved: boolean;
  title: string;
  statement: string;
  starterCode?: string;
  sqlSeed?: string;
  nosqlSeed?: { collection: string; docs: Record<string, unknown>[] };
  hints: string[];
  rubric: string[];
  solution: string;
  isErrorRemediation?: boolean;
  sourceError?: GymErrorSignal;
  createdAt: string;
}

export interface GymGradeResult {
  score: number;
  verdict: "correct" | "partial" | "incorrect";
  rubric: boolean[];
  errors: string[];
  feedback: string;
  weakPattern?: string;
}

export interface GymCompletedRecord {
  drillId: string;
  fingerprintKey: string;
  trackId: GymTrackId;
  title: string;
  pattern: string;
  mediumId?: string;
  difficulty: GymDifficulty;
  score: number;
  answer: string;
  feedback: string;
  completedAt: string;
}

export interface GymState {
  fingerprints: GymFingerprint[];
  completed: GymCompletedRecord[];
  difficultyByTrack: Partial<Record<GymTrackId, GymDifficulty>>;
  weakPatternByTrack: Partial<Record<GymTrackId, string>>;
  preferredMediumByTrack: Partial<Record<GymTrackId, string>>;
  errorStreakById: Record<string, number>;
}

function makeTrack(spec: Omit<GymTrackSpec, "patterns">): GymTrackSpec {
  return {
    ...spec,
    patterns: spec.subcategories.flatMap((s) => s.skills),
  };
}

export const GYM_TRACKS: readonly GymTrackSpec[] = [
  makeTrack({
    id: "logic",
    label: "Lógica de Programación",
    shortLabel: "Lógica",
    cognitiveFocus: "Descomponer problemas, diseñar el flujo de datos, elegir estructuras/algoritmos y validar casos borde en el lenguaje que elijas.",
    pedagogyNote: "Primero planifica entradas, invariantes y complejidad; luego implementa con código limpio y testeable.",
    mediums: [
      { id: "python", label: "Python 3", shortLabel: "Python", lab: "code", language: "python" },
      { id: "typescript", label: "TypeScript", shortLabel: "TypeScript", lab: "code", language: "typescript" },
      { id: "javascript", label: "JavaScript (ES2023)", shortLabel: "JavaScript", lab: "code", language: "javascript" },
      { id: "pseudocode", label: "Pseudocódigo / Flujo", shortLabel: "Pseudocódigo", lab: "code", language: "text" },
    ],
    subcategories: [
      {
        id: "flow",
        label: "Flujo y Control",
        skills: [
          "Guard Clauses & Early Return",
          "Máquinas de Estado (State Machines)",
          "Tablas de Decisión sin if Anidados",
          "Validación y Manejo Explícito de Errores",
        ],
      },
      {
        id: "dsa",
        label: "Estructuras y Algoritmos",
        skills: [
          "Frequency Map & Hashing",
          "Two Pointers & Sliding Window",
          "Pilas y Colas (Stack / Queue)",
          "Recursión y Recorrido de Árboles",
          "Grafos Básicos (BFS / DFS)",
          "Búsqueda Binaria y Ordenamiento",
        ],
      },
      {
        id: "arch",
        label: "Diseño y Arquitectura",
        skills: [
          "Funciones Puras e Inmutabilidad",
          "Separación Service + Repository",
          "Pipelines Declarativos (map/filter/reduce)",
          "Deduplicación Idempotente",
          "Caché y Memoización",
        ],
      },
      {
        id: "debug",
        label: "Debugging y Razonamiento",
        skills: [
          "Trazado Manual (Trace Table)",
          "Bug-Hunt: Off-by-one y Mutación",
          "Refactoring Guiado por Casos Borde",
        ],
      },
    ],
    domains: [
      "e-commerce inventory",
      "webhook event log",
      "clinic appointment queue",
      "study streak engine",
      "invoice reconciliation",
      "warehouse parcel router",
      "ride-sharing dispatch",
    ],
    constraints: [
      "O(n) time without nested loops",
      "handle empty input, null values, and duplicate IDs safely",
      "pure functions with zero global mutable state",
      "explicit error handling for malformed records",
      "O(1) extra space where possible",
    ],
  }),

  makeTrack({
    id: "frontend",
    label: "Frontend · UI, Atomic Design y UX",
    shortLabel: "Frontend",
    cognitiveFocus: "Construir interfaces pieza por pieza (Átomos → Moléculas → Organismos) y diseñar flujos UX/UI accesibles con FigCraft.",
    pedagogyNote: "Separa diseño visual (FigCraft) e implementación semántica responsiva (HTML+CSS, Tailwind o React+TS) con escala 8pt y WCAG AA.",
    mediums: [
      { id: "html-css", label: "HTML + CSS puro", shortLabel: "HTML + CSS", lab: "live_ui", language: "html" },
      { id: "tailwind", label: "Tailwind CSS", shortLabel: "Tailwind", lab: "live_ui", language: "html" },
      { id: "react-ts", label: "React + TypeScript", shortLabel: "React + TS", lab: "code", language: "tsx" },
      { id: "figcraft", label: "FigCraft Lab (UX/UI)", shortLabel: "FigCraft", lab: "figcraft", language: "json" },
    ],
    subcategories: [
      {
        id: "atoms",
        label: "Átomos (HTML/CSS)",
        defaultMediumId: "html-css",
        skills: [
          "Botones con Estados (hover/focus/disabled/loading)",
          "Inputs + Labels Accesibles",
          "Badges & Status Pills",
          "Tipografía y Tokens 8pt (CSS Variables)",
        ],
      },
      {
        id: "molecules",
        label: "Moléculas (UI)",
        defaultMediumId: "html-css",
        skills: [
          "Barra de Búsqueda con CTA",
          "Tarjeta de Producto / Pricing Card",
          "Campo de Formulario con Error Inline",
          "Tabs / Segmented Control Accesible",
          "Breadcrumb y Paginación",
        ],
      },
      {
        id: "organisms",
        label: "Organismos y Layouts",
        defaultMediumId: "html-css",
        skills: [
          "Navbar Sticky Responsive con CTA",
          "Hero SaaS con Prueba Visual",
          "Dashboard Shell (Sidebar + KPI Grid)",
          "Modal Dialog Accesible (Focus Ring)",
          "Tabla Responsive de Datos",
        ],
      },
      {
        id: "ux-ui",
        label: "UX & UI Design",
        defaultMediumId: "figcraft",
        skills: [
          "Jerarquía Visual y Regla 60-30-10",
          "Auto Layout y Grid de 8pt",
          "Flujos: Empty, Loading y Error States",
          "Arquitectura de Información y Navegación",
          "Contraste WCAG AA y Thumb Zone Móvil",
        ],
      },
      {
        id: "interactivity",
        label: "Interactividad y Estado",
        defaultMediumId: "react-ts",
        skills: [
          "Validación de Formularios en Vivo",
          "Fetch con Estados (idle/loading/error/empty)",
          "Debounce en Búsqueda",
          "Optimistic UI y Rollback",
        ],
      },
    ],
    domains: [
      "developer docs portal",
      "fintech dashboard",
      "course checkout",
      "design system kit",
      "analytics workspace",
      "study mentor app",
    ],
    constraints: [
      "semantic HTML landmarks + WCAG AA contrast (>= 4.5:1)",
      "mobile-first 390px -> 1280px with zero horizontal overflow",
      "strict 8pt spacing scale using design tokens",
      "visible :focus-visible ring and full keyboard navigation",
      "explicit empty, loading, and error UI states",
    ],
  }),

  makeTrack({
    id: "databases",
    label: "Databases · Modelado, SQL y NoSQL",
    shortLabel: "Databases",
    cognitiveFocus: "Modelar datos sin duplicación, dominar consultas SQL y NoSQL, y optimizar rendimiento con índices y EXPLAIN.",
    pedagogyNote: "Ejecuta consultas reales en PostgreSQL (PGlite embebido) o en el sandbox de documentos NoSQL JSON con verificación inmediata.",
    mediums: [
      { id: "postgresql", label: "PostgreSQL (PGlite real)", shortLabel: "PostgreSQL", lab: "sql", language: "sql" },
      { id: "sqlite", label: "SQLite (SQL estándar)", shortLabel: "SQLite", lab: "sql", language: "sql" },
      { id: "nosql-mongo", label: "NoSQL · Documentos (Mongo JSON)", shortLabel: "NoSQL Mongo", lab: "nosql", language: "json" },
      { id: "redis-kv", label: "Key-Value · Caché (Redis Sim)", shortLabel: "Redis KV", lab: "code", language: "text" },
    ],
    subcategories: [
      {
        id: "modeling",
        label: "Modelado de Datos",
        defaultMediumId: "postgresql",
        skills: [
          "Normalización (1NF–3NF) y Llaves Foráneas",
          "Relaciones 1:N y N:M (Tablas Pivote)",
          "Constraints (UNIQUE, NOT NULL, CHECK)",
          "Modelado Documental (Embed vs Reference)",
        ],
      },
      {
        id: "queries",
        label: "Consultas y Agregaciones",
        defaultMediumId: "postgresql",
        skills: [
          "SELECT, Filtros y Orden Determinista",
          "LEFT JOIN con NULL y COALESCE",
          "GROUP BY + HAVING",
          "Subconsultas y CTEs (WITH)",
          "Window Functions (RANK / Running Total)",
        ],
      },
      {
        id: "performance",
        label: "Rendimiento y Concurrencia",
        defaultMediumId: "postgresql",
        skills: [
          "Índices Simples y Compuestos",
          "Lectura de EXPLAIN (Seq Scan vs Index Scan)",
          "Transacciones (BEGIN / COMMIT / ROLLBACK)",
          "Paginación por Cursor vs OFFSET",
        ],
      },
      {
        id: "nosql",
        label: "NoSQL y Caché",
        defaultMediumId: "nosql-mongo",
        skills: [
          "Consultas en Documentos Anidados",
          "Pipeline de Agregación ($match / $group / $sort)",
          "Cache-Aside, TTL e Invalidación",
        ],
      },
    ],
    domains: [
      "orders & customers",
      "student progress ledger",
      "subscription invoices",
      "inventory movements",
      "support tickets",
    ],
    constraints: [
      "handle NULL values explicitly with COALESCE",
      "enforce UNIQUE and NOT NULL integrity",
      "zero duplicate rows on multi-table JOIN",
      "return deterministic ORDER BY tie-breaker",
      "verify execution plan with EXPLAIN",
    ],
  }),

  makeTrack({
    id: "backend",
    label: "Backend & Sistemas · HTTP y Arquitectura",
    shortLabel: "Backend",
    cognitiveFocus: "Diseñar contratos HTTP claros, fronteras de autenticación, resiliencia ante fallos y arquitectura desacoplada.",
    pedagogyNote: "Usa el mapa interactivo Cliente → Gateway → API → Caché → DB o implementa endpoints reales en FastAPI / Node+TS.",
    mediums: [
      { id: "http-map", label: "HTTP Map Lab (Visual + Simulador)", shortLabel: "HTTP Map", lab: "http_arch", language: "http" },
      { id: "fastapi", label: "Python (FastAPI)", shortLabel: "FastAPI", lab: "code", language: "python" },
      { id: "node-ts", label: "TypeScript (Node / Hono)", shortLabel: "Node + TS", lab: "code", language: "typescript" },
    ],
    subcategories: [
      {
        id: "rest",
        label: "Contratos HTTP y REST",
        skills: [
          "Diseño de Recursos y Verbos HTTP",
          "Status Codes Precisos (200/201/400/404/409/422)",
          "Validación de Payloads (DTO / Schemas)",
          "Formato Consistente de Errores API",
        ],
      },
      {
        id: "auth",
        label: "Seguridad y Auth",
        skills: [
          "Frontera 401 vs 403 (AuthN vs AuthZ)",
          "JWT vs Sesiones con Cookies HttpOnly",
          "Prevención de SQLi, XSS y CORS",
        ],
      },
      {
        id: "resilience",
        label: "Resiliencia y Escala",
        skills: [
          "Idempotencia en Pagos y Webhooks",
          "Rate Limiting (429) y Retry Backoff",
          "Cache-Aside Read Path con DB",
          "Colas Asíncronas (Background Jobs)",
          "Timeouts y Fallbacks Externos",
        ],
      },
      {
        id: "backend-arch",
        label: "Arquitectura Backend",
        skills: [
          "Capas Controller → Service → Repository",
          "Paginación, Filtrado y Orden Seguro",
          "Inyección de Dependencias Testeable",
        ],
      },
    ],
    domains: [
      "payment checkout API",
      "note sync service",
      "notification dispatcher",
      "auth gateway",
      "report exporter",
    ],
    constraints: [
      "exact HTTP status codes (200/201/400/401/403/404/409/429)",
      "idempotent retries using Idempotency-Key / event ID",
      "zero blocking I/O on main request path",
      "explicit timeout and fallback when external API fails",
    ],
  }),

  makeTrack({
    id: "tooling",
    label: "Tooling, Git & DevOps",
    shortLabel: "Tooling & Git",
    cognitiveFocus: "Dominar flujos seguros de ramas Git, diagnóstico de entornos, testing automatizado y pipelines CI reproducibles.",
    pedagogyNote: "Practica comandos reales y resolución de ramas/conflictos sin comandos destructivos (--force / reset --hard).",
    mediums: [
      { id: "git-sim", label: "Git (Simulador Visual de Ramas)", shortLabel: "Git Sim", lab: "git", language: "shell" },
      { id: "shell", label: "Shell (Bash / PowerShell)", shortLabel: "Shell", lab: "code", language: "shell" },
      { id: "ci-actions", label: "CI / GitHub Actions (YAML)", shortLabel: "CI YAML", lab: "code", language: "yaml" },
      { id: "docker", label: "Docker (Dockerfile)", shortLabel: "Docker", lab: "code", language: "dockerfile" },
    ],
    subcategories: [
      {
        id: "git-branches",
        label: "Git y Ramas",
        defaultMediumId: "git-sim",
        skills: [
          "Flujo de Ramas feature/* y Merge Limpio",
          "Resolución de Conflictos de Merge",
          "Commits Atómicos (Conventional Commits)",
          "Recuperación Segura (revert / stash / cherry-pick)",
        ],
      },
      {
        id: "diagnostics",
        label: "Diagnóstico y Entornos",
        defaultMediumId: "shell",
        skills: [
          "Variables de Entorno (.env) e Higiene de Secretos",
          "Triage de Puertos (EADDRINUSE) y Procesos",
          "Lectura de Stack Traces y Logs",
        ],
      },
      {
        id: "ci-quality",
        label: "Testing, CI y Contenedores",
        defaultMediumId: "ci-actions",
        skills: [
          "Tests Unitarios (Arrange-Act-Assert)",
          "Triage de Fallos CI (Typecheck + Tests)",
          "Dockerfile Multi-Stage Reproducible",
        ],
      },
    ],
    domains: [
      "monorepo frontend/backend",
      "nightly backup runner",
      "CSV lead sync",
      "Electron release build",
    ],
    constraints: [
      "zero destructive git commands (--force / reset --hard)",
      "non-zero exit code on any failed check",
      "reproducible lockfile install (npm ci)",
      "clear diagnostic logs without leaking secrets",
    ],
  }),
];

const STORAGE_KEY = "nv.skillGym.state.v2";

export function emptyGymState(): GymState {
  return {
    fingerprints: [],
    completed: [],
    difficultyByTrack: {},
    weakPatternByTrack: {},
    preferredMediumByTrack: {},
    errorStreakById: {},
  };
}

export function loadGymState(): GymState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyGymState();
    const parsed = JSON.parse(raw) as Partial<GymState>;
    return {
      fingerprints: Array.isArray(parsed.fingerprints) ? parsed.fingerprints : [],
      completed: Array.isArray(parsed.completed) ? parsed.completed : [],
      difficultyByTrack: parsed.difficultyByTrack && typeof parsed.difficultyByTrack === "object" ? parsed.difficultyByTrack : {},
      weakPatternByTrack: parsed.weakPatternByTrack && typeof parsed.weakPatternByTrack === "object" ? parsed.weakPatternByTrack : {},
      preferredMediumByTrack: parsed.preferredMediumByTrack && typeof parsed.preferredMediumByTrack === "object" ? parsed.preferredMediumByTrack : {},
      errorStreakById: parsed.errorStreakById && typeof parsed.errorStreakById === "object" ? parsed.errorStreakById : {},
    };
  } catch {
    return emptyGymState();
  }
}

export function saveGymState(state: GymState, testingMode = false): void {
  if (testingMode) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

export function getGymTrack(trackId: string): GymTrackSpec {
  const legacyMap: Record<string, GymTrackId> = {
    "python-logic": "logic",
    "frontend-ui": "frontend",
    "ux-ui-figma": "frontend",
    "databases-sql": "databases",
    "backend-http": "backend",
    "tooling-ops": "tooling",
  };
  const normalized = (legacyMap[trackId] ?? trackId) as GymTrackId;
  return GYM_TRACKS.find((t) => t.id === normalized) ?? GYM_TRACKS[0]!;
}

export function getGymMedium(track: GymTrackSpec, mediumId?: string): GymMediumSpec {
  return track.mediums.find((m) => m.id === mediumId) ?? track.mediums[0]!;
}

export function mapErrorToTrackId(err: GymErrorSignal): GymTrackId {
  const txt = `${err.discipline} ${err.skill} ${err.topic} ${err.explanation}`.toLowerCase();
  if (/sql|postgres|sqlite|database|mongo|nosql|redis|join|index|table|schema|query/.test(txt)) return "databases";
  if (/html|css|tailwind|react|figma|ux|ui|wcag|aria|layout|flexbox|grid|dom|component/.test(txt)) return "frontend";
  if (/http|rest|api|jwt|auth|cors|401|403|429|webhook|backend|fastapi|server|endpoint/.test(txt)) return "backend";
  if (/git|branch|merge|commit|docker|ci|github action|shell|bash|port|env/.test(txt)) return "tooling";
  return "logic";
}

export function computeAdaptiveDifficulty(trackId: GymTrackId, state: GymState): GymDifficulty {
  const current = state.difficultyByTrack[trackId] ?? 1;
  const recent = state.completed.filter((c) => c.trackId === trackId).slice(-3);
  if (recent.length >= 2 && recent.slice(-2).every((r) => r.score >= 100)) {
    return Math.min(4, current + 1) as GymDifficulty;
  }
  const last = recent[recent.length - 1];
  if (last && last.score < 70 && current > 1) {
    return (current - 1) as GymDifficulty;
  }
  return current;
}

export function pickMethodForDrill(difficulty: GymDifficulty, index: number, isErrorRemediation: boolean, interleaved: boolean): GymMethodId {
  if (isErrorRemediation) return index % 2 === 0 ? "bug-hunt" : "dry-run";
  if (interleaved || difficulty === 4) return "interleaved-boss";
  if (difficulty === 1) return index % 2 === 0 ? "parsons" : "dry-run";
  if (difficulty === 2) return index % 2 === 0 ? "design-first" : "bug-hunt";
  return index % 2 === 0 ? "variation" : "contrastive";
}

function makeFingerprintKey(
  trackId: GymTrackId,
  pattern: string,
  domain: string,
  constraint: string,
  mediumId: string,
): string {
  return `${trackId}::${mediumId}::${pattern.toLowerCase()}::${domain.toLowerCase()}::${constraint.toLowerCase()}`;
}

export function getSqlSeedForDomain(domain: string): string {
  const d = domain.toLowerCase();
  if (d.includes("student")) {
    return [
      "CREATE TABLE students (id INT PRIMARY KEY, name TEXT NOT NULL, track TEXT NOT NULL);",
      "CREATE TABLE progress (id INT PRIMARY KEY, student_id INT REFERENCES students(id), score INT, completed_at DATE);",
      "INSERT INTO students VALUES (1,'Ana','Full Stack'),(2,'Luis','Backend'),(3,'Mia','Frontend');",
      "INSERT INTO progress VALUES (1,1,95,'2026-11-01'),(2,1,100,'2026-11-03'),(3,2,NULL,'2026-11-02');",
    ].join("\n");
  }
  if (d.includes("inventory")) {
    return [
      "CREATE TABLE products (sku TEXT PRIMARY KEY, name TEXT NOT NULL, stock INT NOT NULL);",
      "CREATE TABLE movements (id INT PRIMARY KEY, sku TEXT REFERENCES products(sku), delta INT NOT NULL, reason TEXT);",
      "INSERT INTO products VALUES ('KB-1','Mechanical Keyboard',12),('MS-2','Wireless Mouse',0),('MN-3','27in Monitor',5);",
      "INSERT INTO movements VALUES (1,'KB-1',-2,'sale'),(2,'KB-1',5,'restock'),(3,'MN-3',-1,'sale');",
    ].join("\n");
  }
  return [
    "CREATE TABLE customers (id INT PRIMARY KEY, name TEXT NOT NULL, tier TEXT);",
    "CREATE TABLE orders (id INT PRIMARY KEY, customer_id INT REFERENCES customers(id), total NUMERIC(10,2), status TEXT);",
    "INSERT INTO customers VALUES (1,'Ana','pro'),(2,'Carlos','free'),(3,'Elena',NULL);",
    "INSERT INTO orders VALUES (101,1,120.50,'paid'),(102,1,85.00,'paid'),(103,2,40.00,'refunded');",
  ].join("\n");
}

export function getNosqlSeedForDomain(domain: string): { collection: string; docs: Record<string, unknown>[] } {
  const d = domain.toLowerCase();
  if (d.includes("student")) {
    return {
      collection: "student_attempts",
      docs: [
        { _id: "a1", student: "Ana", track: "databases", score: 100, tags: ["sql", "join"] },
        { _id: "a2", student: "Luis", track: "databases", score: 65, tags: ["sql", "null"] },
        { _id: "a3", student: "Ana", track: "frontend", score: 95, tags: ["css", "grid"] },
        { _id: "a4", student: "Mia", track: "databases", score: 88, tags: ["nosql", "aggregate"] },
      ],
    };
  }
  return {
    collection: "orders",
    docs: [
      { _id: "ord_1", customer: "Ana", status: "paid", total: 120, items: [{ sku: "KB-1", qty: 1 }] },
      { _id: "ord_2", customer: "Ana", status: "paid", total: 85, items: [{ sku: "MS-2", qty: 2 }] },
      { _id: "ord_3", customer: "Carlos", status: "refunded", total: 40, items: [{ sku: "MS-2", qty: 1 }] },
      { _id: "ord_4", customer: "Elena", status: "pending", total: 210, items: [{ sku: "MN-3", qty: 1 }] },
    ],
  };
}

export interface AdaptiveSeed {
  track: GymTrackSpec;
  subcategory: GymSubcategorySpec;
  medium: GymMediumSpec;
  pattern: string;
  domain: string;
  constraint: string;
  difficulty: GymDifficulty;
  method: GymMethodId;
  fingerprintKey: string;
  interleaved: boolean;
  variationReason: string;
  sourceError?: GymErrorSignal;
}

export function pickNextAdaptiveSeed(
  trackId: GymTrackId | string,
  state: GymState,
  opts: {
    interleaving?: boolean;
    difficultyOverride?: GymDifficulty;
    subcategoryId?: string;
    patternOverride?: string;
    mediumId?: string;
    excludeKeys?: ReadonlySet<string>;
    offsetBump?: number;
    sourceError?: GymErrorSignal;
  } = {},
): AdaptiveSeed {
  const seen = new Set<string>(state.fingerprints.map((f) => f.key));
  if (opts.excludeKeys) {
    for (const k of opts.excludeKeys) seen.add(k);
  }

  let targetTrack = getGymTrack(trackId);
  let interleaved = false;
  if (opts.interleaving && !opts.patternOverride && !opts.sourceError) {
    const lastTrack = state.fingerprints[state.fingerprints.length - 1]?.trackId;
    const pool = GYM_TRACKS.filter((t) => t.id !== lastTrack);
    const bump = opts.offsetBump ?? 0;
    targetTrack = pool[(state.fingerprints.length + bump) % pool.length] ?? targetTrack;
    interleaved = true;
  }

  const chosenSub =
    (opts.subcategoryId && targetTrack.subcategories.find((s) => s.id === opts.subcategoryId)) ||
    (opts.patternOverride && targetTrack.subcategories.find((s) => s.skills.includes(opts.patternOverride!))) ||
    targetTrack.subcategories[(opts.offsetBump ?? 0) % targetTrack.subcategories.length] ||
    targetTrack.subcategories[0]!;

  const preferredMediumId = opts.mediumId || state.preferredMediumByTrack[targetTrack.id] || chosenSub.defaultMediumId;
  const medium = getGymMedium(targetTrack, preferredMediumId);

  const difficulty = opts.difficultyOverride ?? computeAdaptiveDifficulty(targetTrack.id, state);
  const weakPattern = opts.sourceError?.skill || opts.sourceError?.topic || state.weakPatternByTrack[targetTrack.id];
  const candidateSkills = opts.patternOverride
    ? [opts.patternOverride]
    : opts.subcategoryId
      ? [...chosenSub.skills]
      : weakPattern && targetTrack.patterns.includes(weakPattern)
        ? [weakPattern, ...targetTrack.patterns.filter((p) => p !== weakPattern)]
        : [...targetTrack.patterns];

  const offset = state.fingerprints.length + (opts.offsetBump ?? 0);
  const method = pickMethodForDrill(difficulty, opts.offsetBump ?? 0, Boolean(opts.sourceError), interleaved);

  for (let pi = 0; pi < candidateSkills.length; pi++) {
    const pattern = candidateSkills[(pi + (opts.offsetBump ?? 0)) % candidateSkills.length]!;
    const subForPattern =
      targetTrack.subcategories.find((s) => s.skills.includes(pattern)) ?? chosenSub;
    for (let di = 0; di < targetTrack.domains.length; di++) {
      const domain = targetTrack.domains[(di + offset) % targetTrack.domains.length]!;
      for (let ci = 0; ci < targetTrack.constraints.length; ci++) {
        const constraint = targetTrack.constraints[(ci + offset + pi) % targetTrack.constraints.length]!;
        const key = makeFingerprintKey(targetTrack.id, pattern, domain, constraint, medium.id);
        if (!seen.has(key)) {
          return {
            track: targetTrack,
            subcategory: subForPattern,
            medium,
            pattern: opts.sourceError ? (opts.sourceError.skill || opts.sourceError.topic || pattern) : pattern,
            domain,
            constraint,
            difficulty,
            method,
            fingerprintKey: key,
            interleaved,
            sourceError: opts.sourceError,
            variationReason: opts.sourceError
              ? `Cura tu error recurrente (×${opts.sourceError.repeat_count}): ${opts.sourceError.explanation || opts.sourceError.topic}`
              : opts.patternOverride
                ? `Práctica focalizada en «${opts.patternOverride}» con ${medium.shortLabel} (0 repeticiones).`
                : `Nivel D${difficulty} · ${GYM_METHODS[method].shortLabel} · ${medium.shortLabel} (0 repeticiones).`,
          };
        }
      }
    }
  }

  const pattern = candidateSkills[0] ?? targetTrack.patterns[0]!;
  const domain = `${targetTrack.domains[offset % targetTrack.domains.length]} #${offset + 1}`;
  const constraint = targetTrack.constraints[offset % targetTrack.constraints.length]!;
  return {
    track: targetTrack,
    subcategory: chosenSub,
    medium,
    pattern,
    domain,
    constraint,
    difficulty,
    method,
    fingerprintKey: makeFingerprintKey(targetTrack.id, pattern, domain, constraint, medium.id),
    interleaved,
    sourceError: opts.sourceError,
    variationReason: `Variación extendida #${offset + 1} (0 repeticiones).`,
  };
}

function buildStarterCode(medium: GymMediumSpec, pattern: string, domain: string, constraint: string, method: GymMethodId): string {
  if (medium.lab === "sql") {
    return `-- Motor: ${medium.label} | Dominio: ${domain}\n-- Skill: ${pattern} | Restricción: ${constraint}\nSELECT *\nFROM orders\nLIMIT 10;\n`;
  }
  if (medium.lab === "nosql") {
    return JSON.stringify({ filter: { status: "paid" }, sort: { total: -1 } }, null, 2);
  }
  if (medium.lab === "live_ui") {
    return `<section class="component" aria-label="${pattern}">\n  <!-- ${pattern} · ${domain} (${medium.label}) -->\n  <h2>${domain}</h2>\n</section>\n`;
  }
  if (medium.lab === "git") {
    return `# Secuencia Git segura para: ${pattern}\ngit status\n`;
  }
  if (medium.language === "python") {
    return method === "bug-hunt"
      ? `# BUG-HUNT (${domain}): encuentra y corrige el fallo respetando: ${constraint}\ndef process(records):\n    seen = []\n    for r in records:\n        if r not in seen:\n            seen.append(r)\n    return seen\n`
      : `# 1. Plan (${GYM_METHODS[method].shortLabel}): entradas, estructura y edge cases\n# 2. Restricción: ${constraint}\n\ndef solve(items):\n    pass\n`;
  }
  if (medium.language === "typescript" || medium.language === "tsx") {
    return `// 1. Plan (${GYM_METHODS[method].shortLabel}): contrato, tipos y edge cases\n// 2. Restricción: ${constraint}\n\nexport function solve(items: unknown[]): unknown {\n  return items;\n}\n`;
  }
  if (medium.language === "javascript") {
    return `// Plan: entradas, estructura y edge cases (${constraint})\nexport function solve(items) {\n  return items;\n}\n`;
  }
  return `// ${medium.label} · ${pattern} (${domain})\n// Restricción: ${constraint}\n`;
}

export function buildInstantAdaptiveDrill(seed: AdaptiveSeed): GymDrill {
  const { track, subcategory, medium, pattern, domain, constraint, difficulty, method, fingerprintKey, interleaved, sourceError } = seed;
  const id = `gym_${track.id}_${medium.id}_d${difficulty}_${Date.now().toString(36)}`;
  const dLabel = difficulty === 4 ? "D4 · Boss" : `D${difficulty}`;
  const methodMeta = GYM_METHODS[method];

  const starterCode = buildStarterCode(medium, pattern, domain, constraint, method);
  const title = sourceError
    ? `Cura tu error: ${pattern} · ${domain}`
    : `${pattern} · ${domain} (${dLabel})`;

  const rubric =
    track.id === "logic"
      ? [
          `Plan breve (${methodMeta.shortLabel}): entradas, estructura elegida y casos borde.`,
          `Implementación limpia en ${medium.label} que cumple: ${constraint}.`,
          "Trazado o verificación con 1 caso normal y 1 edge case.",
        ]
      : track.id === "frontend"
        ? [
            `Estructura semántica (${subcategory.label}) con ${medium.label}.`,
            "Espaciado en escala 8pt y responsive 390px → 1280px sin overflow.",
            "Accesibilidad: contraste WCAG AA y foco visible por teclado.",
          ]
        : track.id === "databases"
          ? [
              `Consulta / esquema válido en ${medium.label} cumpliendo: ${constraint}.`,
              "Manejo explícito de NULL, duplicados y orden determinista.",
              "Verificación de resultados reales (y EXPLAIN si aplica rendimiento).",
            ]
          : track.id === "backend"
            ? [
                `Contrato HTTP / endpoint claro en ${medium.label} con status codes exactos.`,
                `Resiliencia ante fallos cumpliendo: ${constraint}.`,
                "Justificación breve de seguridad y manejo de errores.",
              ]
            : [
                `Flujo de comandos/configuración seguro en ${medium.label} sin acciones destructivas.`,
                `Cumple la restricción operativa: ${constraint}.`,
                "Verificación final de estado limpio y reproducible.",
              ];

  const hints =
    difficulty === 4
      ? []
      : [
          methodMeta.instruction,
          `Presta especial atención a la restricción: «${constraint}».`,
          ...(sourceError?.fix_en ? [`Pista sobre tu error previo: ${sourceError.fix_en}`] : []),
        ];

  return {
    id,
    fingerprintKey,
    trackId: track.id,
    subcategoryId: subcategory.id,
    subcategoryLabel: subcategory.label,
    mediumId: medium.id,
    mediumLabel: medium.label,
    lab: medium.lab,
    language: medium.language,
    difficulty,
    method,
    pattern,
    domain,
    constraint,
    interleaved,
    title,
    statement: `${methodMeta.instruction} Escenario real: ${domain}.`,
    starterCode,
    sqlSeed: medium.lab === "sql" ? getSqlSeedForDomain(domain) : undefined,
    nosqlSeed: medium.lab === "nosql" ? getNosqlSeedForDomain(domain) : undefined,
    hints,
    rubric,
    solution: `Solución de referencia para ${pattern} (${medium.label}) cumpliendo: ${constraint}.`,
    isErrorRemediation: Boolean(sourceError),
    sourceError,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Generates a curated 6-drill catalog:
 * - Slots 1..2: Automatic "Cura tu error" isomorphic drills when unresolved StudyErrors exist for the category!
 * - Slots 3..6: Adaptive non-repeating progression drills matching Subcategory, Skill, and Medium.
 */
export function buildAdaptiveDrillBatch(
  trackId: GymTrackId | string,
  state: GymState,
  opts: {
    count?: number;
    interleaving?: boolean;
    difficultyOverride?: GymDifficulty;
    subcategoryId?: string;
    patternOverride?: string;
    mediumId?: string;
    activeErrors?: GymErrorSignal[];
    batchSeed?: number;
  } = {},
): GymDrill[] {
  const count = Math.max(1, Math.min(12, opts.count ?? 6));
  const track = getGymTrack(trackId);
  const excludeKeys = new Set<string>();
  const batch: GymDrill[] = [];
  const baseBump = (opts.batchSeed ?? 0) * count;

  // Match real unresolved errors belonging to this category (up to 2 priority remediation slots)
  const matchingErrors = (opts.activeErrors ?? [])
    .filter((e) => mapErrorToTrackId(e) === track.id)
    .sort((a, b) => b.repeat_count - a.repeat_count)
    .slice(0, opts.patternOverride ? 1 : 2);

  matchingErrors.forEach((err, idx) => {
    if (batch.length >= count) return;
    const seed = pickNextAdaptiveSeed(track.id, state, {
      difficultyOverride: opts.difficultyOverride,
      subcategoryId: opts.subcategoryId,
      mediumId: opts.mediumId,
      excludeKeys,
      offsetBump: baseBump + idx,
      sourceError: err,
    });
    excludeKeys.add(seed.fingerprintKey);
    const drill = buildInstantAdaptiveDrill(seed);
    batch.push({ ...drill, id: `${drill.id}_err_${idx}` });
  });

  let i = 0;
  while (batch.length < count) {
    const seed = pickNextAdaptiveSeed(track.id, state, {
      interleaving: opts.interleaving,
      difficultyOverride: opts.difficultyOverride,
      subcategoryId: opts.subcategoryId,
      patternOverride: opts.patternOverride,
      mediumId: opts.mediumId,
      excludeKeys,
      offsetBump: baseBump + matchingErrors.length + i,
    });
    excludeKeys.add(seed.fingerprintKey);
    const drill = buildInstantAdaptiveDrill(seed);
    batch.push({ ...drill, id: `${drill.id}_${i}` });
    i++;
  }

  return batch;
}

export function buildGymGeneratePrompt(
  seed: AdaptiveSeed,
  history: GymFingerprint[],
  channel: GymChannel,
): string {
  const recentKeys = history.slice(-15).map((f) => `- ${f.pattern} | ${f.domain} | ${f.constraint}`);
  const methodMeta = GYM_METHODS[seed.method];
  const errBlock = seed.sourceError
    ? [
        "",
        "ACTIVE USER ERROR TO REMEDIATE (Isomorphic Variation — NEW domain, SAME conceptual trap):",
        `- Error category: ${seed.sourceError.category} (repeated ${seed.sourceError.repeat_count}x)`,
        `- Topic / Skill: ${seed.sourceError.skill || seed.sourceError.topic}`,
        `- Mistake description: ${seed.sourceError.explanation}`,
        ...(seed.sourceError.fix_en ? [`- Target fix insight: ${seed.sourceError.fix_en}`] : []),
      ]
    : [];

  return [
    `You are NoteVault's Adaptive Skill Gym author (${channel.toUpperCase()} channel).`,
    `Category: ${seed.track.label} -> Subcategory: ${seed.subcategory.label}`,
    `Target Skill: ${seed.pattern}`,
    `Language / Engine: ${seed.medium.label} (lab: ${seed.medium.lab})`,
    `Pedagogical Method: ${methodMeta.label} — ${methodMeta.instruction}`,
    `Target Difficulty: D${seed.difficulty} | Domain: ${seed.domain}`,
    `Variation Theory Constraint: ${seed.constraint}`,
    ...errBlock,
    "",
    "DO NOT REPEAT any previously generated fingerprint:",
    ...(recentKeys.length ? recentKeys : ["- (none yet)"]),
    "",
    "Return ONLY valid JSON with keys: title, statement, starterCode, hints (array), rubric (array of 3-4 strings), solution.",
  ].join("\n");
}

export function buildGymVerifyPrompt(drill: GymDrill, userAnswer: string, channel: GymChannel): string {
  return [
    `You are NoteVault's strict 100/100 Skill Gym Grader (${channel.toUpperCase()} channel).`,
    `Drill: ${drill.title} (${drill.mediumLabel} · D${drill.difficulty} · ${GYM_METHODS[drill.method].label})`,
    `Skill: ${drill.pattern} | Domain: ${drill.domain} | Constraint: ${drill.constraint}`,
    ...(drill.sourceError ? [`Remediating recurring user error: ${drill.sourceError.explanation}`] : []),
    "Rubric:",
    ...drill.rubric.map((r, i) => `${i + 1}. ${r}`),
    "",
    "User Solution:",
    "```",
    userAnswer.trim() || "(empty)",
    "```",
    "",
    'Return ONLY valid JSON: {"score": 0-100, "verdict": "correct"|"partial"|"incorrect", "rubric": [bool,...], "errors": [string,...], "feedback": "actionable Spanish feedback", "weakPattern": "optional"}',
  ].join("\n");
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : trimmed) ?? trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("No se encontró un objeto JSON válido.");
  return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
}

export function parseGymDrillJson(raw: string, seed: AdaptiveSeed): GymDrill {
  const obj = extractJsonObject(raw);
  const base = buildInstantAdaptiveDrill(seed);
  return {
    ...base,
    title: typeof obj.title === "string" && obj.title.trim() ? obj.title.trim() : base.title,
    statement: typeof obj.statement === "string" && obj.statement.trim() ? obj.statement.trim() : base.statement,
    starterCode: typeof obj.starterCode === "string" ? obj.starterCode : base.starterCode,
    hints: Array.isArray(obj.hints) ? obj.hints.map(String) : base.hints,
    rubric: Array.isArray(obj.rubric) && obj.rubric.length ? obj.rubric.map(String) : base.rubric,
    solution: typeof obj.solution === "string" ? obj.solution : base.solution,
  };
}

export function parseGymGradeJson(raw: string): GymGradeResult {
  const obj = extractJsonObject(raw);
  const score = Math.max(0, Math.min(100, Math.round(Number(obj.score ?? 0))));
  const verdict =
    obj.verdict === "correct" || obj.verdict === "partial" || obj.verdict === "incorrect"
      ? obj.verdict
      : score >= 100
        ? "correct"
        : score >= 60
          ? "partial"
          : "incorrect";
  return {
    score,
    verdict,
    rubric: Array.isArray(obj.rubric) ? obj.rubric.map(Boolean) : [],
    errors: Array.isArray(obj.errors) ? obj.errors.map(String) : [],
    feedback: typeof obj.feedback === "string" ? obj.feedback : "Evaluación procesada.",
    weakPattern: typeof obj.weakPattern === "string" ? obj.weakPattern : undefined,
  };
}
