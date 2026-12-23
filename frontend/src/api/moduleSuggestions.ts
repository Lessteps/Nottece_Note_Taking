// Modules that are not installed but whose data is in the vault: somebody who comes from a version that
// had every module built in, or who opens the same vault on another computer.

import * as fs from "node:fs";
import * as path from "node:path";
import { sourcesDir } from "../core/english/sources.js";
import { dumpJson, loadJson, writeText } from "../core/store.js";
import { LAYOUT } from "../core/vaultFormat.js";
import { isOfficialModuleId, OFFICIAL_MODULES, type OfficialModuleId } from "../lib/moduleCatalog.js";
import { APP_DATA_DIR } from "./appConfig.js";
import type { AppState } from "./appState.js";
import { englishSpaceFolder } from "./modules/study.js";

/** Deeper than any module layout (year/month/day): it also ends a folder linked to its own parent. */
const MAX_DEPTH = 6;

/** True when `dir` holds, at any depth, a visible file that `counts` accepts. Links are followed. */
function hasFile(dir: string, counts: (file: string) => boolean = () => true, depth = 0): boolean {
  if (depth > MAX_DEPTH) return false;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false; // missing or unreadable: nothing to offer
  }
  return entries.some((entry) => {
    if (entry.name.startsWith(".")) return false;
    const file = path.join(dir, entry.name);
    let kind: fs.Dirent | fs.Stats = entry;
    if (entry.isSymbolicLink()) {
      try {
        kind = fs.statSync(file);
      } catch {
        return false; // broken link
      }
    }
    return kind.isDirectory() ? hasFile(file, counts, depth + 1) : kind.isFile() && counts(file);
  });
}

function hasExercises(file: string): boolean {
  try {
    const data: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    return !Array.isArray(data) || data.length > 0;
  } catch {
    return true; // damaged, but somebody's
  }
}

/** The modules this vault has the user's data for. What the app writes by itself on a first visit does not count. */
export function modulesWithData(app: AppState): OfficialModuleId[] {
  const at = (rel: string): string => path.join(app.root, rel);
  const used: Record<OfficialModuleId, () => boolean> = {
    // The first visit writes an empty routine.
    ejercicio: () => hasFile(at(LAYOUT.exercise_dir), (file) => file !== at(LAYOUT.exercises) || hasExercises(file)),
    finanzas: () => hasFile(at(LAYOUT.finance_dir)),
    // The first visit writes the default foods.
    alimentacion: () => hasFile(at(LAYOUT.nutrition_dir), (file) => file !== at(LAYOUT.nutrition_foods)),
    proyectos: () => hasFile(at(LAYOUT.projects_dir)),
    // The library, and the transcripts and recordings, which are visible notes and files.
    player: () => hasFile(sourcesDir(app.root)) || hasFile(path.join(app.root, englishSpaceFolder(app) ?? "Inglés", "Fuentes")),
  };
  return OFFICIAL_MODULES.map((m) => m.id).filter((id) => used[id]());
}

/** What the user answered on this computer. */
interface Answers {
  declined?: unknown;
  welcomeSkipped?: unknown;
}

const answersFile = (dataDir: string): string => path.join(dataDir, "module-suggestions.json");
const readAnswers = (dataDir: string): Answers => loadJson<Answers>(answersFile(dataDir)) ?? {};
const saveAnswers = (dataDir: string, change: Answers): void => writeText(answersFile(dataDir), dumpJson({ ...readAnswers(dataDir), ...change }));

/** Modules the user chose not to have: they are not offered again. */
export function declinedModules(dataDir = APP_DATA_DIR): OfficialModuleId[] {
  const { declined } = readAnswers(dataDir);
  return Array.isArray(declined) ? declined.filter(isOfficialModuleId) : [];
}

export function declineModules(ids: readonly OfficialModuleId[], dataDir = APP_DATA_DIR): void {
  saveAnswers(dataDir, { declined: [...new Set([...declinedModules(dataDir), ...ids])] });
}

/** The first-time question was answered with "not now". */
export const welcomeSkipped = (dataDir = APP_DATA_DIR): boolean => readAnswers(dataDir).welcomeSkipped === true;

export const skipWelcome = (dataDir = APP_DATA_DIR): void => saveAnswers(dataDir, { welcomeSkipped: true });
