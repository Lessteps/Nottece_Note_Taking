/**
 * Deterministic PostgreSQL (PGlite) Exercise Runner & Automated Content Gate.
 * - Uses a pooled singleton PGlite WASM instance with strict schema isolation
 *   (`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`) between datasets for <25ms execution!
 * - Executes SQL against >= 2 datasets (visible + hidden), normalizes numeric/string/null values,
 *   supports EXPLAIN (FORMAT JSON) assertions (R3+), and validates anti-hardcoding.
 */

import { createPglite } from "./pgliteFactory";
import type { ApprovedGymExercise, ContentGateReport, DeterministicDataset } from "./skillGymV3";

export interface DatasetRunResult {
  id: string;
  visibility: "visible" | "hidden";
  label: string;
  passed: boolean;
  actualRows?: Record<string, unknown>[];
  expectedRows?: Record<string, unknown>[];
  error?: string;
}

export interface DeterministicRunResult {
  passed: boolean;
  passedCount: number;
  totalCount: number;
  datasetResults: DatasetRunResult[];
  ms: number;
}

type PgLike = {
  exec: (sql: string) => Promise<unknown>;
  query: <T = Record<string, unknown>>(sql: string) => Promise<{ rows: T[] }>;
};

let sharedDbPromise: Promise<PgLike> | null = null;
let runQueue: Promise<unknown> = Promise.resolve();

async function getSharedPglite(): Promise<PgLike> {
  if (!sharedDbPromise) {
    sharedDbPromise = createPglite()
      .then((db) => db as unknown as PgLike)
      .catch((err) => {
        sharedDbPromise = null;
        throw err;
      });
  }
  return sharedDbPromise;
}

function enqueueDb<T>(fn: () => Promise<T>): Promise<T> {
  const next = runQueue.then(fn, fn);
  runQueue = next.catch(() => {});
  return next;
}

function normalizeCell(val: unknown): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "number") return Number.isFinite(val) ? String(Number(val.toFixed(4))) : String(val);
  if (typeof val === "boolean") return val ? "true" : "false";
  if (val instanceof Date) {
    return `${String(val.getUTCFullYear()).padStart(4, "0")}-${String(val.getUTCMonth() + 1).padStart(2, "0")}-${String(val.getUTCDate()).padStart(2, "0")}`;
  }
  const s = String(val).trim();
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    return String(Number(Number(s).toFixed(4)));
  }
  return s;
}

function normalizeRow(row: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(row).sort()) {
    out[key.toLowerCase()] = normalizeCell(row[key]);
  }
  return out;
}

function rowsEqual(
  actual: Record<string, unknown>[],
  expected: Record<string, unknown>[],
  orderSensitive: boolean,
): boolean {
  if (actual.length !== expected.length) return false;
  const aNorm = actual.map((r) => JSON.stringify(normalizeRow(r)));
  const eNorm = expected.map((r) => JSON.stringify(normalizeRow(r)));
  if (!orderSensitive) {
    aNorm.sort();
    eNorm.sort();
  }
  for (let i = 0; i < aNorm.length; i++) {
    if (aNorm[i] !== eNorm[i]) return false;
  }
  return true;
}

function collectExplainNodeTypes(plan: unknown, acc: Set<string>): void {
  if (!plan || typeof plan !== "object") return;
  const obj = plan as Record<string, unknown>;
  if (typeof obj["Node Type"] === "string") acc.add(obj["Node Type"]);
  if (Array.isArray(obj.Plans)) {
    for (const child of obj.Plans) collectExplainNodeTypes(child, acc);
  }
  if (obj.Plan) collectExplainNodeTypes(obj.Plan, acc);
}

async function resetDatabase(db: PgLike): Promise<void> {
  try {
    await db.exec("ROLLBACK;");
  } catch {
    // ignore when not inside a transaction
  }
  try {
    await db.exec("RESET ALL;");
  } catch {
    // ignore reset errors on fresh/aborted sessions
  }
  await db.exec("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
}

async function ensureFreshDb(current: PgLike): Promise<PgLike> {
  try {
    await resetDatabase(current);
    return current;
  } catch {
    sharedDbPromise = null;
    const fresh = await getSharedPglite();
    await resetDatabase(fresh);
    return fresh;
  }
}

async function runSingleDataset(db: PgLike, dataset: DeterministicDataset, userSql: string): Promise<DatasetRunResult> {
  try {
    db = await ensureFreshDb(db);

    if (dataset.mustRejectError) {
      const [setupSql, probeSql] = dataset.seedSql.split("-- PROBE:");
      if (probeSql) {
        if (setupSql?.trim()) await db.exec(setupSql);
        await db.exec(userSql);
        let rejected = false;
        try {
          await db.exec(probeSql);
        } catch {
          rejected = true;
        }
        return {
          id: dataset.id,
          visibility: dataset.visibility,
          label: dataset.label,
          passed: rejected,
          error: rejected ? undefined : "La restricción (UNIQUE / NOT NULL / CHECK / FK) no rechazó el dato inválido.",
        };
      }
    }

    await db.exec(dataset.seedSql);
    const res = await db.query<Record<string, unknown>>(userSql);
    const actualRows = res.rows;

    if (dataset.explainAssertions) {
      const exp = await db.query<Record<string, unknown>>(`EXPLAIN (FORMAT JSON) ${userSql}`);
      const planJson = Object.values(exp.rows[0] ?? {})[0];
      const parsed = typeof planJson === "string" ? JSON.parse(planJson) : planJson;
      const root = Array.isArray(parsed) ? parsed[0] : parsed;
      const nodes = new Set<string>();
      collectExplainNodeTypes(root, nodes);
      for (const req of dataset.explainAssertions.requiredNodeTypes ?? []) {
        if (!nodes.has(req)) {
          return {
            id: dataset.id,
            visibility: dataset.visibility,
            label: dataset.label,
            passed: false,
            actualRows,
            expectedRows: dataset.expectedRows,
            error: `EXPLAIN (FORMAT JSON) no contiene el nodo requerido: ${req}`,
          };
        }
      }
      for (const forb of dataset.explainAssertions.forbiddenNodeTypes ?? []) {
        if (nodes.has(forb)) {
          return {
            id: dataset.id,
            visibility: dataset.visibility,
            label: dataset.label,
            passed: false,
            actualRows,
            expectedRows: dataset.expectedRows,
            error: `EXPLAIN (FORMAT JSON) contiene nodo prohibido: ${forb}`,
          };
        }
      }
    }

    const expectedRows = dataset.expectedRows ?? [];
    const passed = rowsEqual(actualRows, expectedRows, Boolean(dataset.orderSensitive));
    return {
      id: dataset.id,
      visibility: dataset.visibility,
      label: dataset.label,
      passed,
      actualRows: dataset.visibility === "visible" ? actualRows : undefined,
      expectedRows: dataset.visibility === "visible" ? expectedRows : undefined,
      error: passed
        ? undefined
        : dataset.visibility === "hidden"
          ? "Falló en el dataset oculto (verifica casos borde, NULLs o valores hardcodeados)."
          : `Las filas devueltas (${actualRows.length}) no coinciden con las esperadas (${expectedRows.length}).`,
    };
  } catch (err) {
    return {
      id: dataset.id,
      visibility: dataset.visibility,
      label: dataset.label,
      passed: false,
      error: (err as Error).message || "Error al ejecutar SQL en PostgreSQL.",
    };
  }
}

export async function runSqlExerciseDeterministic(
  exercise: ApprovedGymExercise,
  userSql: string,
): Promise<DeterministicRunResult> {
  const trimmed = userSql.trim();
  if (!trimmed) {
    return {
      passed: false,
      passedCount: 0,
      totalCount: exercise.datasets.length,
      datasetResults: exercise.datasets.map((d) => ({
        id: d.id,
        visibility: d.visibility,
        label: d.label,
        passed: false,
        error: "Consulta vacía.",
      })),
      ms: 0,
    };
  }

  return enqueueDb(async () => {
    const t0 = performance.now();
    const results: DatasetRunResult[] = [];
    for (const ds of exercise.datasets) {
      const db = await getSharedPglite();
      results.push(await runSingleDataset(db, ds, trimmed));
    }
    const passedCount = results.filter((r) => r.passed).length;
    return {
      passed: passedCount === results.length && results.length > 0,
      passedCount,
      totalCount: results.length,
      datasetResults: results,
      ms: Math.round(performance.now() - t0),
    };
  });
}

export async function runSqlContentGate(exercise: ApprovedGymExercise): Promise<ContentGateReport> {
  const executedAt = new Date().toISOString();
  const hasVisible = exercise.datasets.some((d) => d.visibility === "visible");
  const hasHidden = exercise.datasets.some((d) => d.visibility === "hidden");

  if (exercise.datasets.length < 2 || !hasVisible || !hasHidden) {
    return {
      passed: false,
      engine: "pglite",
      datasetsChecked: exercise.datasets.length,
      referencePassedAll: false,
      buggyFailedAtLeastOne: false,
      hardcodedVisibleRejected: false,
      executedAt,
      errorLog: "Se requieren al menos 2 datasets (1 visible y 1 oculto).",
    };
  }

  const refRun = await runSqlExerciseDeterministic(exercise, exercise.referenceSolution);
  const bugRun = await runSqlExerciseDeterministic(exercise, exercise.buggyVariant);

  const visibleDs = exercise.datasets.find((d) => d.visibility === "visible")!;
  const hiddenDs = exercise.datasets.find((d) => d.visibility === "hidden")!;
  const hardcodedVisibleRejected = visibleDs.mustRejectError
    ? visibleDs.seedSql !== hiddenDs.seedSql
    : !rowsEqual(visibleDs.expectedRows ?? [], hiddenDs.expectedRows ?? [], Boolean(visibleDs.orderSensitive));

  const passed = refRun.passed && !bugRun.passed && hardcodedVisibleRejected;
  return {
    passed,
    engine: "pglite",
    datasetsChecked: exercise.datasets.length,
    referencePassedAll: refRun.passed,
    buggyFailedAtLeastOne: !bugRun.passed,
    hardcodedVisibleRejected,
    executedAt,
    errorLog: passed
      ? undefined
      : `ref=${refRun.passed}, bugFailed=${!bugRun.passed}, antiHardcode=${hardcodedVisibleRejected}`,
  };
}

/**
 * Builds a strict JSON-only prompt for generating a new PostgreSQL (PGlite) micro-exercise
 * via any of the 3 channels (Agent, Web Chat, or API Key).
 * Every generated candidate MUST pass `runSqlContentGate()` before entering the user's bank.
 */
export function buildV3SqlGeneratePrompt(params: {
  skillId: string;
  skillName: string;
  subcategoryId: string;
  rank: ApprovedGymExercise["rank"];
  sublevel: 1 | 2 | 3;
  existingTitles: string[];
  channel: "agent" | "web" | "api";
}): string {
  const { skillId, skillName, subcategoryId, rank, sublevel, existingTitles, channel } = params;
  const avoidList = existingTitles.slice(-12).join(" | ") || "(ninguno)";
  const channelNote =
    channel === "agent"
      ? "Modo Agente: responde SOLO con el bloque JSON válido listo para importar en Nottece."
      : channel === "web"
        ? "Modo Chat Web: devuelve SOLO el objeto JSON (sin explicaciones fuera del JSON) para pegarlo en Nottece."
        : "Modo API Key: devuelve estrictamente un JSON válido sin texto adicional.";

  return [
    `Eres un diseñador de micro-ejercicios deterministas de PostgreSQL (PGlite) para Nottece Skill Gym v3.1.`,
    channelNote,
    `Skill objetivo: ${skillName} (${skillId}) · Subcategoría: ${subcategoryId} · Rango: ${rank} · Subnivel: S${sublevel}.`,
    `Reglas obligatorias (si falla alguna, la compuerta PGlite lo rechazará automáticamente):`,
    `1. Micro-problema enfocado en UNA skill (no pidas construir una app).`,
    `2. Incluye al menos 2 datasets en "datasets": uno con "visibility": "visible" y otro con "visibility": "hidden" cuyas "expectedRows" sean DIFERENTES (anti-hardcoding).`,
    `3. "referenceSolution" DEBE pasar ambos datasets en PostgreSQL estándar (PGlite).`,
    `4. "buggyVariant" DEBE ser SQL sintácticamente válido pero con un error lógico realista que FALLE al menos 1 dataset.`,
    `5. Evita repetir estos títulos ya existentes: ${avoidList}`,
    ``,
    `Devuelve SOLO un JSON con esta estructura exacta:`,
    `{`,
    `  "title": "Título corto e inédito",`,
    `  "prompt": "Enunciado claro con tablas, columnas y criterio de orden si aplica.",`,
    `  "starterCode": "-- Escribe tu consulta SQL aquí\\nSELECT ",`,
    `  "referenceSolution": "SELECT ...",`,
    `  "buggyVariant": "SELECT ...",`,
    `  "hints": ["Pista conceptual 1", "Pista sintáctica 2"],`,
    `  "datasets": [`,
    `    { "id": "vis", "visibility": "visible", "label": "Dataset visible", "seedSql": "CREATE TABLE ...; INSERT INTO ...;", "expectedRows": [{"col": "val"}], "orderSensitive": false },`,
    `    { "id": "hid", "visibility": "hidden", "label": "Dataset oculto", "seedSql": "CREATE TABLE ...; INSERT INTO ...;", "expectedRows": [{"col": "val2"}], "orderSensitive": false }`,
    `  ]`,
    `}`,
  ].join("\n");
}

/**
 * Parses a raw LLM/Agent JSON string into an `ApprovedGymExercise` candidate
 * ready to be verified by `runSqlContentGate()`.
 */
export function parseCustomSqlExerciseJson(params: {
  raw: string;
  skillId: string;
  subcategoryId: string;
  rank: ApprovedGymExercise["rank"];
  sublevel: 1 | 2 | 3;
}): { exercise?: ApprovedGymExercise; error?: string } {
  const { raw, skillId, subcategoryId, rank, sublevel } = params;
  const trimmed = raw.trim();
  if (!trimmed) return { error: "Pega un JSON válido primero." };

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonText = (fenceMatch?.[1] ?? trimmed).trim();
  const start = jsonText.indexOf("{");
  const end = jsonText.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return { error: "No se encontró un objeto JSON válido en la respuesta." };
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonText.slice(start, end + 1)) as Record<string, unknown>;
  } catch (err) {
    return { error: `JSON inválido: ${err instanceof Error ? err.message : String(err)}` };
  }

  const title = String(parsed.title ?? "").trim();
  const statement = String(parsed.statement ?? parsed.prompt ?? "").trim();
  const starterCode = String(parsed.starterCode ?? "-- Escribe tu consulta SQL\n").trim();
  const referenceSolution = String(parsed.referenceSolution ?? "").trim();
  const buggyVariant = String(parsed.buggyVariant ?? "").trim();
  const rawDatasets = Array.isArray(parsed.datasets) ? parsed.datasets : [];
  const hints = Array.isArray(parsed.hints)
    ? parsed.hints.map((h) => String(h).trim()).filter(Boolean)
    : ["Revisa el esquema y los casos borde del enunciado."];

  if (!title || !statement || !referenceSolution || !buggyVariant) {
    return { error: "Faltan campos obligatorios (title, statement/prompt, referenceSolution o buggyVariant)." };
  }
  if (rawDatasets.length < 2) {
    return { error: "El ejercicio debe incluir al menos 2 datasets (1 visible y 1 oculto)." };
  }

  const datasets: DeterministicDataset[] = rawDatasets.map((d, idx) => {
    const obj = (d ?? {}) as Record<string, unknown>;
    return {
      id: String(obj.id ?? (idx === 0 ? "vis" : `hid_${idx}`)),
      visibility: obj.visibility === "hidden" ? "hidden" : idx === 0 ? "visible" : "hidden",
      label: String(obj.label ?? (idx === 0 ? "Dataset visible" : "Dataset oculto")),
      seedSql: String(obj.seedSql ?? ""),
      expectedRows: Array.isArray(obj.expectedRows)
        ? (obj.expectedRows as Record<string, unknown>[])
        : undefined,
      orderSensitive: Boolean(obj.orderSensitive),
      mustRejectError: Boolean(obj.mustRejectError),
    };
  });

  const baseScore = rank === "R0" ? 7 : rank === "R1" ? 10 : rank === "R2" ? 14 : 18;
  const customId = `custom_sql_${skillId.replace(/\./g, "_")}_${Date.now().toString(36)}`;
  const exercise: ApprovedGymExercise = {
    id: customId,
    fingerprintKey: customId,
    categoryId: "databases",
    subcategoryId,
    skillIds: [skillId],
    engine: "pglite",
    rank,
    sublevel,
    scaffoldingKind: rank === "R0" ? "fill_blanks" : "from_scratch",
    difficulty: {
      conceptsCombined: rank === "R0" ? 1 : rank === "R1" ? 2 : 3,
      solutionSize: rank === "R0" ? 1 : 2,
      edgeCases: rank === "R0" ? 2 : 3,
      scaffolding: rank === "R0" ? 2 : 4,
      ambiguity: 1,
    },
    difficultyTotal: baseScore,
    title,
    statement,
    starterCode,
    hints,
    datasets,
    referenceSolution,
    buggyVariant,
  };

  return { exercise };
}
