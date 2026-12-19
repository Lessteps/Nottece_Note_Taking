/**
 * Deterministic JavaScript / TypeScript Logic Exercise Runner & Automated Content Gate.
 * - Executes user `solve(...)` functions against >= 2 datasets (visible + hidden)
 *   using strict JSON deep equality.
 * - Validates anti-hardcoding and buggy-variant rejection via `runLogicContentGate()`.
 */

import { api } from "./bridge";
import type { ApprovedGymExercise, ContentGateReport } from "./skillGymV3";
import type { DatasetRunResult, DeterministicRunResult } from "./sqlGymRunner";

export interface LogicTestPayload {
  fnName?: string;
  args: unknown[];
  expected: unknown;
}

const VALID_FN_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const EXECUTION_TIMEOUT_MS = 2_000;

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

function isElectronDesktop(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as { nv?: { invoke?: unknown } }).nv?.invoke === "function"
  );
}

function runInBrowserWorker(
  cleanedCode: string,
  fnName: string,
  args: unknown[],
): Promise<{ ok: boolean; value?: unknown; error?: string }> {
  const workerSource = [
    '"use strict";',
    "self.onmessage = function (ev) {",
    "  var args = ev.data;",
    "  try {",
    cleanedCode,
    `    if (typeof ${fnName} !== "function") {`,
    `      self.postMessage({ ok: false, error: "No se encontró la función requerida \`${fnName}(...)\`." });`,
    "      return;",
    "    }",
    `    var raw = ${fnName}.apply(null, args);`,
    "    var value = raw === undefined ? undefined : JSON.parse(JSON.stringify(raw));",
    "    self.postMessage({ ok: true, value: value });",
    "  } catch (err) {",
    "    self.postMessage({ ok: false, error: err && err.message ? String(err.message) : String(err) });",
    "  }",
    "};",
  ].join("\n");

  const blob = new Blob([workerSource], { type: "application/javascript" });
  const url = URL.createObjectURL(blob);

  return new Promise((resolve) => {
    let settled = false;
    let worker: Worker;
    const finish = (res: { ok: boolean; value?: unknown; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        worker?.terminate();
      } catch {
        // ignore
      }
      URL.revokeObjectURL(url);
      resolve(res);
    };

    try {
      worker = new Worker(url);
    } catch (err) {
      URL.revokeObjectURL(url);
      resolve({ ok: false, error: err instanceof Error ? err.message : String(err) });
      return;
    }

    const timer = setTimeout(() => {
      finish({ ok: false, error: "Execution timed out (possible infinite loop)." });
    }, EXECUTION_TIMEOUT_MS);

    worker.onmessage = (ev: MessageEvent<{ ok: boolean; value?: unknown; error?: string }>) => {
      finish(ev.data && typeof ev.data === "object" && "ok" in ev.data ? ev.data : { ok: false, error: "Malformed worker response." });
    };
    worker.onerror = (ev) => {
      finish({ ok: false, error: ev.message || "Worker runtime error." });
    };
    worker.postMessage(args);
  });
}

async function runInNodeVm(
  cleanedCode: string,
  fnName: string,
  args: unknown[],
): Promise<{ ok: boolean; value?: unknown; error?: string }> {
  interface VmLike {
    createContext: (sandbox: Record<string, unknown>, opts: { codeGeneration: { strings: boolean; wasm: boolean } }) => unknown;
    Script: new (code: string, opts: { filename: string }) => {
      runInContext: (ctx: unknown, opts: { timeout: number }) => unknown;
    };
  }
  const vmMod = "node:vm";
  const vm = (await import(/* @vite-ignore */ vmMod)) as VmLike;
  const sandbox = Object.create(null) as Record<string, unknown>;
  sandbox.Math = Math;
  sandbox.JSON = JSON;
  sandbox.Array = Array;
  sandbox.Object = Object;
  sandbox.Map = Map;
  sandbox.Set = Set;
  sandbox.RegExp = RegExp;
  sandbox.Date = Date;
  sandbox.Number = Number;
  sandbox.String = String;
  sandbox.Boolean = Boolean;
  sandbox.Error = Error;
  sandbox.TypeError = TypeError;
  sandbox.RangeError = RangeError;
  sandbox.parseInt = parseInt;
  sandbox.parseFloat = parseFloat;
  sandbox.isNaN = isNaN;
  sandbox.isFinite = isFinite;
  sandbox.Symbol = Symbol;
  sandbox.BigInt = BigInt;
  sandbox.__nv_args = args;

  try {
    const ctx = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
    const script = new vm.Script(
      `"use strict";\n${cleanedCode}\n;if (typeof ${fnName} !== "function") { throw new Error("MISSING_FN"); } ${fnName}(...__nv_args);`,
      { filename: "logic-gym.js" },
    );
    const raw = script.runInContext(ctx, { timeout: EXECUTION_TIMEOUT_MS });
    const value = raw === undefined ? undefined : (JSON.parse(JSON.stringify(raw)) as unknown);
    return { ok: true, value };
  } catch (err) {
    const msg =
      err instanceof Error && err.message === "MISSING_FN"
        ? `No se encontró la función requerida \`${fnName}(...)\`.`
        : err instanceof Error
          ? err.message
          : String(err);
    return { ok: false, error: msg };
  }
}

async function executeUserFn(
  cleanedCode: string,
  fnName: string,
  args: unknown[],
): Promise<{ ok: boolean; value?: unknown; error?: string }> {
  if (!VALID_FN_NAME.test(fnName)) {
    return { ok: false, error: "Invalid function name." };
  }
  if (isElectronDesktop()) {
    return api.skillGymLogicRun({ userCode: cleanedCode, fnName, args });
  }
  if (typeof Worker === "function") {
    return runInBrowserWorker(cleanedCode, fnName, args);
  }
  const proc = (globalThis as unknown as { process?: { versions?: { node?: string } } }).process;
  if (proc?.versions?.node) {
    return runInNodeVm(cleanedCode, fnName, args);
  }
  return { ok: false, error: "No isolated JavaScript runtime is available." };
}

export async function runLogicExerciseDeterministic(
  exercise: ApprovedGymExercise,
  userCode: string,
): Promise<DeterministicRunResult> {
  const t0 = performance.now();
  const datasetResults: DatasetRunResult[] = [];
  const cleanedCode = stripSimpleTsTypes(userCode);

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
    if (!VALID_FN_NAME.test(fnName)) {
      datasetResults.push({
        id: ds.id,
        visibility: ds.visibility,
        label: ds.label,
        passed: false,
        error: "Nombre de función inválido en el dataset.",
      });
      continue;
    }

    let clonedArgs: unknown[];
    try {
      clonedArgs = JSON.parse(JSON.stringify(payload.args)) as unknown[];
    } catch {
      datasetResults.push({
        id: ds.id,
        visibility: ds.visibility,
        label: ds.label,
        passed: false,
        error: "Argumentos del dataset malformados.",
      });
      continue;
    }

    const run = await executeUserFn(cleanedCode, fnName, clonedArgs);
    if (!run.ok) {
      datasetResults.push({
        id: ds.id,
        visibility: ds.visibility,
        label: ds.label,
        passed: false,
        error: run.error,
      });
      continue;
    }

    const actual = run.value;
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
