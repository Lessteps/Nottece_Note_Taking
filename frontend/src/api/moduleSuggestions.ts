// What the user answered about the modules on this computer: the ones they do not want to be offered, and the first-time question.

import * as path from "node:path";
import { dumpJson, loadJson, writeText } from "../core/store.js";
import { isOfficialModuleId, type OfficialModuleId } from "../lib/moduleCatalog.js";
import { APP_DATA_DIR } from "./appConfig.js";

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
