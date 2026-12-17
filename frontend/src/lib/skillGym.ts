/**
 * Adaptive, Non-Repeating Skill Gym & Unified 3-Channel (Agent / Web / API Key) Engine.
 *
 * Implements cognitive-science deliberate practice tailored to each programming area:
 * - Python / Logic: critical thinking, planning, functions, data structures & architecture.
 * - HTML / CSS / Frontend UI: reusable UI patterns piece by piece (navbar, header, cards, Atomic Design).
 * - UX / UI & Figma: flows, hierarchy, Auto Layout, 8pt grid & tokens (FigCraft Lab).
 * - Databases / SQL: relational modeling, JOINs, aggregations, indexes & EXPLAIN (PGlite Lab).
 * - Backend / HTTP: client-server architecture diagrams, status codes, auth & resilience (HTTP Map Lab).
 * - Tooling / Automation: diagnostics, Git workflows, CI & idempotent pipelines.
 */

export type GymTrackId =
  | "python-logic"
  | "frontend-ui"
  | "ux-ui-figma"
  | "databases-sql"
  | "backend-http"
  | "tooling-ops";

export type GymLabKind = "code" | "live_ui" | "figcraft" | "sql" | "http_arch";
export type GymChannel = "agent" | "web" | "api";
export type GymDifficulty = 1 | 2 | 3 | 4;

export interface GymTrackSpec {
  id: GymTrackId;
  label: string;
  shortLabel: string;
  lab: GymLabKind;
  language: string;
  cognitiveFocus: string;
  pedagogyNote: string;
  patterns: string[];
  domains: string[];
  constraints: string[];
}

export interface GymFingerprint {
  key: string;
  trackId: GymTrackId;
  pattern: string;
  domain: string;
  constraint: string;
  difficulty: GymDifficulty;
  at: string;
}

export interface GymDrill {
  id: string;
  fingerprintKey: string;
  trackId: GymTrackId;
  lab: GymLabKind;
  language: string;
  difficulty: GymDifficulty;
  pattern: string;
  domain: string;
  constraint: string;
  interleaved: boolean;
  title: string;
  statement: string;
  starterCode?: string;
  hints: string[];
  rubric: string[];
  solution: string;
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
}

export const GYM_TRACKS: readonly GymTrackSpec[] = [
  {
    id: "python-logic",
    label: "Python · Pensamiento Crítico y Arquitectura",
    shortLabel: "Python & Lógica",
    lab: "code",
    language: "python",
    cognitiveFocus: "Planificar qué problema resolver, elegir funciones, estructuras de datos y arquitectura antes de codificar.",
    pedagogyNote: "Exige primero un plan claro (entradas, invariantes, casos borde, complejidad) y luego implementación limpia sin sobre-ingeniería.",
    patterns: [
      "Frequency Map & Hashing",
      "Two Pointers / Sliding Window",
      "Service + Repository Separation",
      "State Machine & Validation",
      "Recursion & Tree Traversal",
      "Batch Pipeline & Idempotent Deduplication",
      "Caching & Memoization Tradeoffs",
    ],
    domains: ["e-commerce inventory", "webhook event log", "clinic appointment queue", "study streak engine", "invoice reconciliation", "warehouse parcel router"],
    constraints: [
      "O(n) time without nested loops",
      "handle empty input and duplicate IDs safely",
      "pure functions with zero global mutable state",
      "explicit error handling for malformed records",
      "O(1) extra space where possible",
    ],
  },
  {
    id: "frontend-ui",
    label: "HTML & CSS · Patrones UI por Piezas (Atomic Design)",
    shortLabel: "HTML/CSS Patrones",
    lab: "live_ui",
    language: "html",
    cognitiveFocus: "Dominar el repertorio de piezas reales del frontend (navbar, header, hero, cards, forms, modals) con Atomic Design.",
    pedagogyNote: "Cada reto pide construir una pieza UI concreta, semántica, responsiva (mobile + desktop) y accesible con teclado y contraste AA.",
    patterns: [
      "Responsive Sticky Navbar with CTA",
      "SaaS Hero Header with Visual Proof",
      "Atomic Pricing Card with Badge & States",
      "Accessible Form with Inline Validation",
      "Dashboard KPI Grid (CSS Grid + Flexbox)",
      "Sidebar + Content Shell Layout",
      "Accessible Modal Dialog & Focus Ring",
      "Responsive Data Table with Status Pills",
    ],
    domains: ["developer docs portal", "fintech dashboard", "course checkout", "design system kit", "analytics workspace", "job board"],
    constraints: [
      "semantic HTML landmarks + WCAG AA contrast",
      "mobile-first 390px -> 1280px with zero horizontal overflow",
      "8pt spacing scale using CSS custom properties",
      "visible :focus-visible ring and keyboard reachable controls",
      "Atomic Design split (atom tokens -> molecule -> organism)",
    ],
  },
  {
    id: "ux-ui-figma",
    label: "UX / UI & Figma · Flujos, Auto Layout y Tokens",
    shortLabel: "UX/UI & FigCraft",
    lab: "figcraft",
    language: "text",
    cognitiveFocus: "Diseñar flujos claros, jerarquía visual, Auto Layout, grids de 8pt y sistemas de tokens reutilizables.",
    pedagogyNote: "Usa el lienzo interactivo FigCraft para construir el patrón UI/UX real con Frames, Auto Layout, espaciado 8pt y contraste verificado.",
    patterns: [
      "Top Navigation Bar with Search & Profile",
      "Onboarding Empty State + Primary CTA",
      "Checkout Summary Card with Clear Hierarchy",
      "Filter Bar + Results Card Grid",
      "Destructive Confirmation Modal",
      "Mobile Bottom Tab Bar (Thumb Zone)",
    ],
    domains: ["study mentor app", "delivery tracker", "SaaS billing", "banking mobile app", "booking calendar"],
    constraints: [
      "strict 8pt spacing rhythm (8, 16, 24, 32)",
      "single unmistakable primary CTA with >= 4.5:1 contrast",
      "Auto Layout ready (no fixed-width text overflow)",
      "touch targets >= 44px on mobile",
      "handles empty, loading, and error states explicitly",
    ],
  },
  {
    id: "databases-sql",
    label: "Databases · SQL, Modelado e Índices (PostgreSQL)",
    shortLabel: "SQL & PostgreSQL",
    lab: "sql",
    language: "sql",
    cognitiveFocus: "Modelar entidades sin duplicación, escribir consultas declarativas exactas y diagnosticar rendimiento con EXPLAIN.",
    pedagogyNote: "Ejecuta SQL real en el motor PostgreSQL embebido (PGlite) y valida resultados, restricciones y planes de ejecución.",
    patterns: [
      "Schema Normalization & Foreign Keys",
      "LEFT JOIN with NULL & Missing Records",
      "GROUP BY + HAVING Aggregations",
      "Window Functions (RANK / Running Total)",
      "Composite Index & EXPLAIN Optimization",
      "Transactions & Preventing Lost Updates",
    ],
    domains: ["orders & customers", "student progress ledger", "subscription invoices", "inventory movements", "support tickets"],
    constraints: [
      "handle NULL values explicitly with COALESCE",
      "enforce UNIQUE and NOT NULL integrity",
      "zero duplicate rows on multi-table JOIN",
      "return deterministic ORDER BY tie-breaker",
      "verify query plan with EXPLAIN",
    ],
  },
  {
    id: "backend-http",
    label: "Backend · HTTP, Servidores y Arquitectura",
    shortLabel: "Backend & HTTP",
    lab: "http_arch",
    language: "http",
    cognitiveFocus: "Conectar clientes, APIs, autenticación, caché y bases de datos diseñando contratos resilientes.",
    pedagogyNote: "Conecta nodos en el diagrama interactivo de servidores/BD, simula requests HTTP reales y justifica status codes y manejo de fallos.",
    patterns: [
      "REST CRUD Contract & Status Codes",
      "JWT / Session Auth Boundary & 401 vs 403",
      "Rate Limiting (429) & Retry Backoff",
      "Cache-Aside Read Path with PostgreSQL",
      "Idempotent Webhook Receiver",
      "Async Background Job Queue for Slow Work",
    ],
    domains: ["payment checkout API", "note sync service", "notification dispatcher", "auth gateway", "report exporter"],
    constraints: [
      "correct HTTP status codes (200/201/400/401/403/404/409/429)",
      "idempotent retries using request/event ID",
      "zero blocking I/O on main request path",
      "explicit timeout and fallback when external API fails",
    ],
  },
  {
    id: "tooling-ops",
    label: "Tooling, Git & Automation · Diagnóstico y CI",
    shortLabel: "Tooling & Ops",
    lab: "code",
    language: "shell",
    cognitiveFocus: "Diagnosticar entornos, resolver conflictos Git, asegurar pipelines CI y automatizar procesos con recuperación de errores.",
    pedagogyNote: "Enfocado en comandos verificables, salida determinista y protocolos seguros sin comandos destructivos.",
    patterns: [
      "Git Conflict Resolution & Atomic Commits",
      "Environment Variables & Safe Secret Hygiene",
      "CI Build Failure Triage (Typecheck + Tests)",
      "Port Conflict (EADDRINUSE) & Process Triage",
      "Idempotent Batch Script with Exit Codes",
    ],
    domains: ["monorepo frontend/backend", "nightly backup runner", "CSV lead sync", "Electron release build"],
    constraints: [
      "zero destructive git commands (--force / reset --hard)",
      "non-zero exit code on any failed check",
      "reproducible lockfile install (npm ci)",
      "clear diagnostic logs without leaking secrets",
    ],
  },
];

const STORAGE_KEY = "nv.skillGym.state.v1";

export function emptyGymState(): GymState {
  return {
    fingerprints: [],
    completed: [],
    difficultyByTrack: {},
    weakPatternByTrack: {},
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
    };
  } catch {
    return emptyGymState();
  }
}

export function saveGymState(state: GymState, testingMode = false): void {
  if (testingMode) return; // Zero persistence in Mentor Testing Mode
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore quota errors */
  }
}

export function getGymTrack(trackId: GymTrackId): GymTrackSpec {
  return GYM_TRACKS.find((t) => t.id === trackId) ?? GYM_TRACKS[0]!;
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

function makeFingerprintKey(trackId: GymTrackId, pattern: string, domain: string, constraint: string): string {
  return `${trackId}::${pattern.toLowerCase()}::${domain.toLowerCase()}::${constraint.toLowerCase()}`;
}

export interface AdaptiveSeed {
  track: GymTrackSpec;
  pattern: string;
  domain: string;
  constraint: string;
  difficulty: GymDifficulty;
  fingerprintKey: string;
  interleaved: boolean;
  variationReason: string;
}

/**
 * Picks a guaranteed-unseen adaptive drill seed using Variation Theory & Interleaving.
 */
export function pickNextAdaptiveSeed(
  trackId: GymTrackId,
  state: GymState,
  opts: {
    interleaving?: boolean;
    difficultyOverride?: GymDifficulty;
    patternOverride?: string;
    excludeKeys?: ReadonlySet<string>;
    offsetBump?: number;
  } = {},
): AdaptiveSeed {
  const seen = new Set<string>(state.fingerprints.map((f) => f.key));
  if (opts.excludeKeys) {
    for (const k of opts.excludeKeys) seen.add(k);
  }

  // In Interleaving mode (when no specific skill is locked), pick across tracks to force discriminative judgment
  let targetTrack = getGymTrack(trackId);
  let interleaved = false;
  if (opts.interleaving && !opts.patternOverride) {
    const lastTrack = state.fingerprints[state.fingerprints.length - 1]?.trackId;
    const pool = GYM_TRACKS.filter((t) => t.id !== lastTrack);
    const bump = opts.offsetBump ?? 0;
    targetTrack = pool[(state.fingerprints.length + bump) % pool.length] ?? targetTrack;
    interleaved = true;
  }

  const difficulty = opts.difficultyOverride ?? computeAdaptiveDifficulty(targetTrack.id, state);
  const weakPattern = state.weakPatternByTrack[targetTrack.id];
  const patternOrder = opts.patternOverride
    ? [opts.patternOverride]
    : weakPattern
      ? [weakPattern, ...targetTrack.patterns.filter((p) => p !== weakPattern)]
      : [...targetTrack.patterns];

  // Rotate starting offsets deterministically by history length + batch bump so variety stays fresh
  const offset = state.fingerprints.length + (opts.offsetBump ?? 0);
  for (let pi = 0; pi < patternOrder.length; pi++) {
    const pattern = patternOrder[(pi + (opts.offsetBump ?? 0)) % patternOrder.length]!;
    for (let di = 0; di < targetTrack.domains.length; di++) {
      const domain = targetTrack.domains[(di + offset) % targetTrack.domains.length]!;
      for (let ci = 0; ci < targetTrack.constraints.length; ci++) {
        const constraint = targetTrack.constraints[(ci + offset + pi) % targetTrack.constraints.length]!;
        const key = makeFingerprintKey(targetTrack.id, pattern, domain, constraint);
        if (!seen.has(key)) {
          return {
            track: targetTrack,
            pattern,
            domain,
            constraint,
            difficulty,
            fingerprintKey: key,
            interleaved,
            variationReason: opts.patternOverride
              ? `Práctica focalizada en «${opts.patternOverride}» (0 repeticiones).`
              : weakPattern && pattern === weakPattern
                ? `Variación isomórfica (Variation Theory) sobre tu punto débil «${weakPattern}» en un dominio nuevo.`
                : interleaved
                  ? "Práctica intercalada (Interleaving): mezcla disciplinas para entrenar elección de patrón."
                  : `Nivel adaptativo D${difficulty} con combinación inédita (0 repeticiones).`,
          };
        }
      }
    }
  }

  // Fallback with unique nonce if all cartesian combinations were exhausted
  const pattern = patternOrder[0]!;
  const domain = `${targetTrack.domains[offset % targetTrack.domains.length]} #${offset + 1}`;
  const constraint = targetTrack.constraints[offset % targetTrack.constraints.length]!;
  return {
    track: targetTrack,
    pattern,
    domain,
    constraint,
    difficulty,
    fingerprintKey: makeFingerprintKey(targetTrack.id, pattern, domain, constraint),
    interleaved,
    variationReason: `Variación extendida #${offset + 1} (0 repeticiones).`,
  };
}

/**
 * Generates a curated batch of distinct, guaranteed-unseen adaptive drills for the Gym Lobby catalog.
 */
export function buildAdaptiveDrillBatch(
  trackId: GymTrackId,
  state: GymState,
  opts: {
    count?: number;
    interleaving?: boolean;
    difficultyOverride?: GymDifficulty;
    patternOverride?: string;
    batchSeed?: number;
  } = {},
): GymDrill[] {
  const count = Math.max(1, Math.min(12, opts.count ?? 6));
  const excludeKeys = new Set<string>();
  const batch: GymDrill[] = [];
  const baseBump = (opts.batchSeed ?? 0) * count;

  for (let i = 0; i < count; i++) {
    const seed = pickNextAdaptiveSeed(trackId, state, {
      interleaving: opts.interleaving,
      difficultyOverride: opts.difficultyOverride,
      patternOverride: opts.patternOverride,
      excludeKeys,
      offsetBump: baseBump + i,
    });
    excludeKeys.add(seed.fingerprintKey);
    const drill = buildInstantAdaptiveDrill(seed);
    batch.push({ ...drill, id: `${drill.id}_${i}` });
  }
  return batch;
}

/**
 * Generates an instant local adaptive starter drill (zero latency, works offline & in Testing Mode)
 * matching the exact unseen fingerprint and specialized lab.
 */
export function buildInstantAdaptiveDrill(seed: AdaptiveSeed): GymDrill {
  const { track, pattern, domain, constraint, difficulty, fingerprintKey, interleaved } = seed;
  const id = `gym_${track.id.replace(/-/g, "_")}_d${difficulty}_${Date.now().toString(36)}`;
  const dLabel = difficulty === 4 ? "D4 · Boss" : `D${difficulty}`;

  let starterCode = "";
  if (track.lab === "code" && track.language === "python") {
    starterCode = `# Plan first:\n# 1. Problem & inputs:\n# 2. Data structures & functions:\n# 3. Edge cases (${constraint}):\n\ndef solve(items):\n    pass\n`;
  } else if (track.lab === "live_ui") {
    starterCode = `<section class="component" aria-label="${pattern}">\n  <!-- Build ${pattern} for ${domain} -->\n</section>\n`;
  } else if (track.lab === "sql") {
    starterCode = `-- Domain: ${domain}\n-- Pattern: ${pattern}\n-- Constraint: ${constraint}\nSELECT * FROM items LIMIT 10;\n`;
  }

  const title = `${pattern} · ${domain} (${dLabel})`;
  const statement = [
    `**Track:** ${track.label}`,
    `**Focus:** ${track.cognitiveFocus}`,
    `**Domain:** ${domain}`,
    `**Difficulty:** ${dLabel}${interleaved ? " · Interleaved" : ""}`,
    "",
    `Design and implement **${pattern}** for a realistic **${domain}** scenario.`,
    "",
    "**Required Constraint (Variation Theory):**",
    `- ${constraint}`,
    "",
    "**What your answer must include:**",
    ...(track.id === "python-logic"
      ? [
          "- A brief 3-bullet plan (inputs/outputs, chosen data structures/functions, and edge cases).",
          "- Clean runnable Python code satisfying the constraint.",
          "- Exact verified output on at least 1 normal case and 1 edge case.",
        ]
      : track.id === "frontend-ui"
        ? [
            "- Semantic HTML structure following Atomic Design.",
            "- Responsive CSS (mobile 390px and desktop 1280px) with 8pt spacing.",
            "- Accessible focus state and WCAG AA contrast.",
          ]
        : track.id === "ux-ui-figma"
          ? [
              "- Structured layout built in FigCraft (Frames, Auto Layout direction, 8pt padding/gap).",
              "- Clear visual hierarchy with one unmistakable primary CTA.",
              "- Exported JSON layout spec or design rationale covering empty/error states.",
            ]
          : track.id === "databases-sql"
            ? [
                "- Valid PostgreSQL SQL executed against the embedded PGlite sandbox.",
                "- Explicit handling of the constraint (NULLs, keys, ordering, or EXPLAIN plan).",
              ]
            : [
                "- Architecture flow (Client -> Server -> Data/External) with exact HTTP methods & status codes.",
                "- Concrete failure-recovery and idempotency strategy for the constraint.",
              ]),
  ].join("\n");

  return {
    id,
    fingerprintKey,
    trackId: track.id,
    lab: track.lab,
    language: track.language,
    difficulty,
    pattern,
    domain,
    constraint,
    interleaved,
    title,
    statement,
    starterCode,
    hints: [
      `Start by isolating the invariant of «${pattern}» before adding extra details.`,
      `Double-check the variation constraint: ${constraint}.`,
    ],
    rubric: [
      `Correctly applies «${pattern}» to the «${domain}» domain.`,
      `Satisfies the variation constraint: ${constraint}.`,
      "Handles at least one realistic edge case cleanly with zero syntax or structural errors.",
    ],
    solution: `Model solution must clearly demonstrate ${pattern} for ${domain} while strictly enforcing: ${constraint}.`,
    createdAt: new Date().toISOString(),
  };
}

/**
 * 3-Channel Generation Prompt Builder (Agent / Web Chat / API Key).
 */
export function buildGymGeneratePrompt(
  seed: AdaptiveSeed,
  recentFingerprints: readonly GymFingerprint[],
  channel: GymChannel,
): string {
  const avoidList = recentFingerprints
    .filter((f) => f.trackId === seed.track.id)
    .slice(-12)
    .map((f) => `- ${f.pattern} | ${f.domain} | ${f.constraint}`)
    .join("\n");

  return [
    `# NoteVault Adaptive Skill Gym — Generate 1 Non-Repeating Exercise (${channel.toUpperCase()})`,
    "",
    `- **Area:** ${seed.track.label}`,
    `- **Specialized Lab:** ${seed.track.lab}`,
    `- **Cognitive Focus:** ${seed.track.cognitiveFocus}`,
    `- **Pedagogy:** ${seed.track.pedagogyNote}`,
    `- **Target Pattern:** ${seed.pattern}`,
    `- **Fresh Domain:** ${seed.domain}`,
    `- **Variation Constraint:** ${seed.constraint}`,
    `- **Difficulty:** D${seed.difficulty} (1=guided, 2=independent, 3=variation/edge-case, 4=open boss)`,
    "",
    "## Previously Seen Fingerprints (NEVER repeat any of these)",
    avoidList || "- None yet",
    "",
    "## Required JSON Output (return ONLY valid JSON)",
    "{",
    '  "title": "Concise exercise title",',
    '  "statement": "Self-contained problem statement including **What your answer must include:** bullets (no hidden rubric requirements)",',
    '  "starterCode": "Optional minimal starter code or empty string",',
    '  "hints": ["Hint 1 without spoiling", "Hint 2"],',
    '  "rubric": ["Binary check 1", "Binary check 2", "Binary check 3"],',
    '  "solution": "Verified model solution"',
    "}",
  ].join("\n");
}

/**
 * 3-Channel Verification Prompt Builder (Agent / Web Chat / API Key).
 */
export function buildGymVerifyPrompt(
  drill: GymDrill,
  userAnswer: string,
  channel: GymChannel,
): string {
  return [
    `# NoteVault Adaptive Skill Gym — Strict 100/100 Verification (${channel.toUpperCase()})`,
    "",
    `- **Exercise:** ${drill.title}`,
    `- **Track / Lab:** ${drill.trackId} / ${drill.lab}`,
    `- **Pattern:** ${drill.pattern}`,
    `- **Constraint:** ${drill.constraint}`,
    "",
    "## Statement",
    drill.statement,
    "",
    "## Binary Rubric (ALL checks must pass for 100/100)",
    ...drill.rubric.map((r, i) => `${i + 1}. ${r}`),
    "",
    "## Learner Submission",
    "```",
    userAnswer.trim() || "(empty submission)",
    "```",
    "",
    "## Required JSON Output (return ONLY valid JSON)",
    "{",
    '  "score": 100,',
    '  "verdict": "correct | partial | incorrect",',
    '  "rubric": [true, true, true],',
    '  "errors": ["Concrete mistake if any"],',
    '  "feedback": "Concise actionable feedback",',
    `  "weakPattern": "${drill.pattern} (only set if score < 100)"`,
    "}",
  ].join("\n");
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) return trimmed;
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(trimmed);
  const candidate = (fenced ? fenced[1]! : trimmed).trim();
  const first = candidate.indexOf("{");
  const last = candidate.lastIndexOf("}");
  if (first >= 0 && last > first) return candidate.slice(first, last + 1);
  return candidate;
}

export function parseGymDrillJson(raw: string, seed: AdaptiveSeed): GymDrill {
  const parsed = JSON.parse(extractJsonObject(raw)) as Record<string, unknown>;
  const title = String(parsed.title || "").trim();
  const statement = String(parsed.statement || "").trim();
  const rubric = Array.isArray(parsed.rubric) ? parsed.rubric.map((x) => String(x).trim()).filter(Boolean) : [];
  if (!title || !statement || rubric.length === 0) {
    throw new Error("El JSON del ejercicio debe incluir title, statement y al menos 1 criterio en rubric.");
  }
  return {
    id: `gym_${seed.track.id.replace(/-/g, "_")}_d${seed.difficulty}_${Date.now().toString(36)}`,
    fingerprintKey: seed.fingerprintKey,
    trackId: seed.track.id,
    lab: seed.track.lab,
    language: seed.track.language,
    difficulty: seed.difficulty,
    pattern: seed.pattern,
    domain: seed.domain,
    constraint: seed.constraint,
    interleaved: seed.interleaved,
    title,
    statement,
    starterCode: typeof parsed.starterCode === "string" ? parsed.starterCode : "",
    hints: Array.isArray(parsed.hints) ? parsed.hints.map((x) => String(x)) : [],
    rubric,
    solution: String(parsed.solution || ""),
    createdAt: new Date().toISOString(),
  };
}

export function parseGymGradeJson(raw: string): GymGradeResult {
  const parsed = JSON.parse(extractJsonObject(raw)) as Record<string, unknown>;
  const score = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));
  const verdict: GymGradeResult["verdict"] =
    score >= 100 ? "correct" : score >= 50 ? "partial" : "incorrect";
  return {
    score,
    verdict,
    rubric: Array.isArray(parsed.rubric) ? parsed.rubric.map(Boolean) : [],
    errors: Array.isArray(parsed.errors) ? parsed.errors.map((x) => String(x)).filter(Boolean) : [],
    feedback: String(parsed.feedback || "").trim() || (score >= 100 ? "Verified 100/100!" : "Review the rubric items."),
    ...(score < 100 && typeof parsed.weakPattern === "string" && parsed.weakPattern.trim()
      ? { weakPattern: parsed.weakPattern.trim() }
      : {}),
  };
}
