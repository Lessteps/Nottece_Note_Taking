/**
 * Deterministic PostgreSQL (PGlite) Exercise Runner & Automated Content Gate.
 * - Uses a pooled singleton PGlite WASM instance with strict schema isolation
 *   (`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`) between datasets for <25ms execution!
 * - Executes SQL against >= 2 datasets (visible + hidden), normalizes numeric/string/null values,
 *   supports EXPLAIN (FORMAT JSON) assertions (R3+), and validates anti-hardcoding.
 */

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
    sharedDbPromise = import("@electric-sql/pglite").then(async (mod) => {
      const db = new mod.PGlite();
      await db.waitReady;
      return db as unknown as PgLike;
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
  if (val instanceof Date) return val.toISOString().slice(0, 10);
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

async function runSingleDataset(db: PgLike, dataset: DeterministicDataset, userSql: string): Promise<DatasetRunResult> {
  try {
    await db.exec("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");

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
    const db = await getSharedPglite();
    const results: DatasetRunResult[] = [];
    for (const ds of exercise.datasets) {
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
