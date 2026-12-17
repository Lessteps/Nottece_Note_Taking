/**
 * Deterministic Verifier & Automated Content Gate for Frontend (HTML/CSS),
 * Backend (HTTP/REST/Auth), and Tooling (Git/Shell/CI) starter R0 exercises.
 * - Each dataset `seedSql` holds a JSON spec of deterministic assertions
 *   (`requiredPatterns`, `forbiddenPatterns`, `description`) checked against the user's code.
 */

import type { ApprovedGymExercise, ContentGateReport } from "./skillGymV3";
import type { DatasetRunResult, DeterministicRunResult } from "./sqlGymRunner";

export interface PatternCheckDataset {
  required: Array<{ label: string; pattern: string; flags?: string }>;
  forbidden?: Array<{ label: string; pattern: string; flags?: string }>;
}

export async function runPatternExerciseDeterministic(
  exercise: ApprovedGymExercise,
  userCode: string,
): Promise<DeterministicRunResult> {
  const t0 = performance.now();
  const datasetResults: DatasetRunResult[] = [];
  const trimmed = userCode.trim();

  for (const ds of exercise.datasets) {
    let spec: PatternCheckDataset;
    try {
      spec = JSON.parse(ds.seedSql) as PatternCheckDataset;
    } catch {
      datasetResults.push({
        id: ds.id,
        visibility: ds.visibility,
        label: ds.label,
        passed: false,
        error: "Especificación de verificación malformada.",
      });
      continue;
    }

    const failures: string[] = [];
    for (const req of spec.required ?? []) {
      const re = new RegExp(req.pattern, req.flags ?? "i");
      if (!re.test(trimmed)) failures.push(`Falta: ${req.label}`);
    }
    for (const forb of spec.forbidden ?? []) {
      const re = new RegExp(forb.pattern, forb.flags ?? "i");
      if (re.test(trimmed)) failures.push(`Evitar: ${forb.label}`);
    }

    const passed = failures.length === 0;
    datasetResults.push({
      id: ds.id,
      visibility: ds.visibility,
      label: ds.label,
      passed,
      error: passed
        ? undefined
        : ds.visibility === "visible"
          ? failures.join(" · ")
          : "No cumplió el criterio de verificación oculto.",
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

export async function runPatternContentGate(exercise: ApprovedGymExercise): Promise<ContentGateReport> {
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

  const refRun = await runPatternExerciseDeterministic(exercise, exercise.referenceSolution);
  const bugRun = await runPatternExerciseDeterministic(exercise, exercise.buggyVariant);
  const visibleDs = exercise.datasets.find((d) => d.visibility === "visible")!;
  const hiddenDs = exercise.datasets.find((d) => d.visibility === "hidden")!;
  const hardcodedVisibleRejected = visibleDs.seedSql !== hiddenDs.seedSql;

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
