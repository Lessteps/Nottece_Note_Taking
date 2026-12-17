/**
 * Deterministic JavaScript / TypeScript Logic Exercise Runner & Automated Content Gate.
 * - Executes user `solve(...)` functions against >= 2 datasets (visible + hidden)
 *   using strict JSON deep equality.
 * - Validates anti-hardcoding and buggy-variant rejection via `runLogicContentGate()`.
 */

import type { ApprovedGymExercise, ContentGateReport } from "./skillGymV3";
import type { DatasetRunResult, DeterministicRunResult } from "./sqlGymRunner";

export interface LogicTestPayload {
  fnName?: string;
  args: unknown[];
  expected: unknown;
}

function stableStringify(val: unknown): string {
  if (val === null || val === undefined) return String(val);
  if (typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(stableStringify).join(",")}]`;
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/**
 * Lightweight TS-annotation stripper for simple single-function drills so users can write
 * either plain JS or typed TS parameters/return types (e.g. `function solve(items: number[]): number`).
 */
function stripSimpleTsTypes(code: string): string {
  return code
    .replace(/:\s*(?:string|number|boolean|any|unknown|void|never|object)(?:\[\])?/g, "")
    .replace(/:\s*(?:Record|Array|Map|Set)<[^>{}()]+>/g, "");
}

function compileUserFn(userCode: string, fnName: string): { fn?: (...args: unknown[]) => unknown; error?: string } {
  try {
    const cleaned = stripSimpleTsTypes(userCode);
    // eslint-disable-next-line no-new-func
    const factory = new Function(
      `"use strict";\n${cleaned}\nreturn (typeof ${fnName} === "function") ? ${fnName} : null;`,
    );
    const fn = factory();
    if (typeof fn !== "function") {
      return { error: `No se encontró la función requerida \`${fnName}(...)\`.` };
    }
    return { fn: fn as (...args: unknown[]) => unknown };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function runLogicExerciseDeterministic(
  exercise: ApprovedGymExercise,
  userCode: string,
): Promise<DeterministicRunResult> {
  const t0 = performance.now();
  const datasetResults: DatasetRunResult[] = [];

  for (const ds of exercise.datasets) {
    let payload: LogicTestPayload;
    try {
      payload = JSON.parse(ds.seedSql) as LogicTestPayload;
    } catch {
      datasetResults.push({
        id: ds.id,
        visibility: ds.visibility,
        label: ds.label,
        passed: false,
        error: "Dataset de prueba malformado.",
      });
      continue;
    }

    const fnName = payload.fnName ?? "solve";
    const compiled = compileUserFn(userCode, fnName);
    if (!compiled.fn) {
      datasetResults.push({
        id: ds.id,
        visibility: ds.visibility,
        label: ds.label,
        passed: false,
        error: compiled.error,
      });
      continue;
    }

    try {
      const clonedArgs = JSON.parse(JSON.stringify(payload.args)) as unknown[];
      const actual = compiled.fn(...clonedArgs);
      const passed = stableStringify(actual) === stableStringify(payload.expected);
      datasetResults.push({
        id: ds.id,
        visibility: ds.visibility,
        label: ds.label,
        passed,
        actualRows: ds.visibility === "visible" ? [{ result: actual }] : undefined,
        expectedRows: ds.visibility === "visible" ? [{ result: payload.expected }] : undefined,
        error: passed
          ? undefined
          : ds.visibility === "visible"
            ? `Esperado: ${JSON.stringify(payload.expected)} · Recibido: ${JSON.stringify(actual)}`
            : "El resultado no coincide con el dataset oculto (anti-hardcoding).",
      });
    } catch (err) {
      datasetResults.push({
        id: ds.id,
        visibility: ds.visibility,
        label: ds.label,
        passed: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const passedCount = datasetResults.filter((r) => r.passed).length;
  return {
    passed: passedCount === datasetResults.length && datasetResults.length > 0,
    passedCount,
    totalCount: datasetResults.length,
    datasetResults,
    ms: Math.round(performance.now() - t0),
  };
}

export async function runLogicContentGate(exercise: ApprovedGymExercise): Promise<ContentGateReport> {
  const executedAt = new Date().toISOString();
  const hasVisible = exercise.datasets.some((d) => d.visibility === "visible");
  const hasHidden = exercise.datasets.some((d) => d.visibility === "hidden");

  if (exercise.datasets.length < 2 || !hasVisible || !hasHidden) {
    return {
      passed: false,
      engine: exercise.engine,
      datasetsChecked: exercise.datasets.length,
      referencePassedAll: false,
      buggyFailedAtLeastOne: false,
      hardcodedVisibleRejected: false,
      executedAt,
      errorLog: "Se requieren al menos 2 datasets (1 visible y 1 oculto).",
    };
  }

  const refRun = await runLogicExerciseDeterministic(exercise, exercise.referenceSolution);
  const bugRun = await runLogicExerciseDeterministic(exercise, exercise.buggyVariant);

  const visibleDs = exercise.datasets.find((d) => d.visibility === "visible")!;
  const hiddenDs = exercise.datasets.find((d) => d.visibility === "hidden")!;
  let hardcodedVisibleRejected = false;
  try {
    const vPay = JSON.parse(visibleDs.seedSql) as LogicTestPayload;
    const hPay = JSON.parse(hiddenDs.seedSql) as LogicTestPayload;
    hardcodedVisibleRejected = stableStringify(vPay.expected) !== stableStringify(hPay.expected);
  } catch {
    hardcodedVisibleRejected = false;
  }

  const passed = refRun.passed && !bugRun.passed && hardcodedVisibleRejected;
  return {
    passed,
    engine: exercise.engine,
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
