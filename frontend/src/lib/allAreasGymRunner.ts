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
      let re: RegExp;
      try {
        re = new RegExp(req.pattern, req.flags ?? "i");
      } catch (err) {
        failures.push(`Patrón inválido (${req.label}): ${(err as Error).message}`);
        continue;
      }
      if (!re.test(trimmed)) failures.push(`Falta: ${req.label}`);
    }
    for (const forb of spec.forbidden ?? []) {
      let re: RegExp;
      try {
        re = new RegExp(forb.pattern, forb.flags ?? "i");
      } catch (err) {
        failures.push(`Patrón inválido (${forb.label}): ${(err as Error).message}`);
        continue;
      }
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

/**
 * Generates a strict JSON-only prompt for Logic (JS/TS) or Pattern-verified categories
 * (Frontend HTML/CSS, Backend HTTP, Tooling Git) across all 3 channels (Agent, Web Chat, API Key).
 */
export function buildV3NonSqlGeneratePrompt(params: {
  categoryId: ApprovedGymExercise["categoryId"];
  skillId: string;
  skillName: string;
  subcategoryId: string;
  engine: ApprovedGymExercise["engine"];
  rank: ApprovedGymExercise["rank"];
  sublevel: 1 | 2 | 3;
  existingTitles: string[];
  channel: "agent" | "web" | "api";
}): string {
  const { categoryId, skillId, skillName, subcategoryId, engine, rank, sublevel, existingTitles, channel } = params;
  const avoidList = existingTitles.slice(-10).join(" | ") || "(ninguno)";
  const channelNote =
    channel === "agent"
      ? "Modo Agente: devuelve SOLO el bloque JSON válido listo para importar."
      : channel === "web"
        ? "Modo Chat Web (ChatGPT/Claude/Gemini): devuelve SOLO el objeto JSON sin texto extra."
        : "Modo API Key: devuelve estrictamente JSON válido.";

  const datasetFormat =
    categoryId === "logic"
      ? `Cada dataset en "datasets" lleva "seedSql" como string JSON: "{\\"fnName\\":\\"solve\\",\\"args\\":[...],\\"expected\\":...}". Los valores de "expected" en visible y hidden DEBEN ser distintos.`
      : `Cada dataset en "datasets" lleva "seedSql" como string JSON: "{\\"required\\":[{\\"label\\":\\"...\\",\\"pattern\\":\\"...\\"}],\\"forbidden\\":[{\\"label\\":\\"...\\",\\"pattern\\":\\"...\\"}]}". Visible y hidden DEBEN tener criterios distintos.`;

  return [
    `Eres un diseñador de micro-ejercicios deterministas para Nottece Skill Gym v3.1.`,
    channelNote,
    `Categoría: ${categoryId} · Skill: ${skillName} (${skillId}) · Subcategoría: ${subcategoryId} · Motor: ${engine} · Rango: ${rank} · S${sublevel}.`,
    `Reglas obligatorias (verificadas por compuerta automática):`,
    `1. Micro-problema enfocado en UNA skill concreta.`,
    `2. Incluye 2 datasets ("visible" y "hidden"). ${datasetFormat}`,
    `3. "referenceSolution" DEBE pasar ambos datasets; "buggyVariant" DEBE fallar al menos 1.`,
    `4. No repitas títulos existentes: ${avoidList}`,
    ``,
    `Devuelve SOLO este JSON:`,
    `{`,
    `  "title": "Título corto e inédito",`,
    `  "statement": "Enunciado claro con requisitos y casos borde.",`,
    `  "starterCode": "// Código inicial",`,
    `  "referenceSolution": "// Solución correcta",`,
    `  "buggyVariant": "// Solución con bug realista",`,
    `  "hints": ["Pista 1"],`,
    `  "datasets": [`,
    `    { "id": "v", "visibility": "visible", "label": "Dataset visible", "seedSql": "..." },`,
    `    { "id": "h", "visibility": "hidden", "label": "Dataset oculto", "seedSql": "..." }`,
    `  ]`,
    `}`,
  ].join("\n");
}

export function parseCustomNonSqlExerciseJson(params: {
  raw: string;
  categoryId: ApprovedGymExercise["categoryId"];
  skillId: string;
  subcategoryId: string;
  engine: ApprovedGymExercise["engine"];
  rank: ApprovedGymExercise["rank"];
  sublevel: 1 | 2 | 3;
}): { exercise?: ApprovedGymExercise; error?: string } {
  const { raw, categoryId, skillId, subcategoryId, engine, rank, sublevel } = params;
  const trimmed = raw.trim();
  if (!trimmed) return { error: "Pega un JSON válido primero." };

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonText = (fenceMatch?.[1] ?? trimmed).trim();
  const start = jsonText.indexOf("{");
  const end = jsonText.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return { error: "No se encontró un objeto JSON válido." };
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonText.slice(start, end + 1)) as Record<string, unknown>;
  } catch (err) {
    return { error: `JSON inválido: ${err instanceof Error ? err.message : String(err)}` };
  }

  const title = String(parsed.title ?? "").trim();
  const statement = String(parsed.statement ?? parsed.prompt ?? "").trim();
  const starterCode = String(parsed.starterCode ?? "").trim();
  const referenceSolution = String(parsed.referenceSolution ?? "").trim();
  const buggyVariant = String(parsed.buggyVariant ?? "").trim();
  const rawDatasets = Array.isArray(parsed.datasets) ? parsed.datasets : [];
  const hints = Array.isArray(parsed.hints)
    ? parsed.hints.map((h) => String(h).trim()).filter(Boolean)
    : ["Revisa los requisitos del enunciado."];

  if (!title || !statement || !referenceSolution || !buggyVariant) {
    return { error: "Faltan campos obligatorios (title, statement, referenceSolution o buggyVariant)." };
  }
  if (rawDatasets.length < 2) {
    return { error: "Se requieren al menos 2 datasets (1 visible y 1 oculto)." };
  }

  const customId = `custom_${categoryId}_${skillId.replace(/\./g, "_")}_${Date.now().toString(36)}`;
  const baseScore = rank === "R0" ? 7 : rank === "R1" ? 10 : rank === "R2" ? 14 : 18;
  return {
    exercise: {
      id: customId,
      fingerprintKey: customId,
      categoryId,
      subcategoryId,
      skillIds: [skillId],
      engine,
      rank,
      sublevel,
      scaffoldingKind: rank === "R0" ? "fill_blanks" : "from_scratch",
      difficulty: {
        conceptsCombined: rank === "R0" ? 1 : 2,
        solutionSize: 1,
        edgeCases: 2,
        scaffolding: 2,
        ambiguity: 1,
      },
      difficultyTotal: baseScore,
      title,
      statement,
      starterCode,
      hints,
      datasets: rawDatasets.map((d, idx) => {
        const obj = (d ?? {}) as Record<string, unknown>;
        return {
          id: String(obj.id ?? (idx === 0 ? "v" : `h_${idx}`)),
          visibility: obj.visibility === "hidden" ? "hidden" : idx === 0 ? "visible" : "hidden",
          label: String(obj.label ?? (idx === 0 ? "Dataset visible" : "Dataset oculto")),
          seedSql: typeof obj.seedSql === "string" ? obj.seedSql : JSON.stringify(obj.seedSql ?? {}),
        };
      }),
      referenceSolution,
      buggyVariant,
    },
  };
}
