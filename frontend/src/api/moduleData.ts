// The user's data of each module: what is in the vault, and how it leaves when they uninstall with it.

import * as fs from "node:fs";
import * as path from "node:path";
import { sourcesDir } from "../core/english/sources.js";
import { keepExerciseSchedules } from "../core/exerciseSchedules.js";
import { DEFAULT_HABITS } from "../core/habitDefaults.js";
import { toTrash, trashDir } from "../core/store.js";
import { DATA_DIR, LAYOUT } from "../core/vaultFormat.js";
import { isOfficialModuleId, OFFICIAL_MODULES, type ModuleDataId, type ModuleDataSummary, type OfficialModuleId, type ShownModuleData } from "../lib/moduleCatalog.js";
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

function hasOwnHabits(file: string): boolean {
  try {
    const { habits } = JSON.parse(fs.readFileSync(file, "utf8")) as { habits?: unknown };
    return !Array.isArray(habits) || (habits.length > 0 && JSON.stringify(habits) !== JSON.stringify(DEFAULT_HABITS));
  } catch {
    return true; // damaged, but somebody's
  }
}

/** Where a community module keeps its data. Its id is already a safe folder name (communityCatalog.ts). */
export const communityDataDir = (id: string): string => `${DATA_DIR}/comunidad/${id}`;

/** The folders where a module keeps the user's data, relative to the vault. Only the module writes in them. */
export function dataFolders(app: AppState, id: ModuleDataId): string[] {
  if (!isOfficialModuleId(id)) return [communityDataDir(id)];
  switch (id) {
    case "ejercicio": return [LAYOUT.exercise_dir];
    case "finanzas": return [LAYOUT.finance_dir];
    case "alimentacion": return [LAYOUT.nutrition_dir];
    case "proyectos": return [LAYOUT.projects_dir];
    case "metas": return [LAYOUT.goals_dir];
    case "habits": return [LAYOUT.habits_dir];
    case "tareas": return [LAYOUT.tasks_dir];
    case "mentor": return [LAYOUT.mentor_dir];
    // The library, and the transcripts and recordings, which are visible notes and files.
    case "player": return [path.relative(app.root, sourcesDir(app.root)).split(path.sep).join("/"), `${englishSpaceFolder(app) ?? "Inglés"}/Fuentes`];
    case "web": return [LAYOUT.web_dir];
    case "dictado": return []; // what is said is not kept
    case "notas": return []; // the notes are the vault: they never leave with the module
  }
}

/** The modules this vault has the user's data for. What the app writes by itself on a first visit does not count. */
export function modulesWithData(app: AppState): OfficialModuleId[] {
  const at = (rel: string): string => path.join(app.root, rel);
  const counts: Partial<Record<OfficialModuleId, (file: string) => boolean>> = {
    // The first visit writes an empty routine.
    ejercicio: (file) => file !== at(LAYOUT.exercises) || hasExercises(file),
    // The first visit writes the default habits.
    habits: (file) => file !== at(LAYOUT.habits_config) || hasOwnHabits(file),
    // The app keeps its index of topics there.
    mentor: (file) => file !== at(`${LAYOUT.mentor_dir}/topic_id_index.json`),
    // The first visit writes the default foods.
    alimentacion: (file) => file !== at(LAYOUT.nutrition_foods),
  };
  return OFFICIAL_MODULES.map((m) => m.id).filter((id) => dataFolders(app, id).some((rel) => hasFile(at(rel), counts[id])));
}

function sizeOf(file: string): number {
  try {
    return fs.lstatSync(file).size;
  } catch {
    return 0; // no permission, or gone meanwhile
  }
}

/** Files and bytes inside a folder. A link counts as one file: it is what would be moved. What cannot be read is left out. */
export function measure(dir: string): { files: number; bytes: number } {
  const total = { files: 0, bytes: 0 };
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    /* no permission, or gone meanwhile */
  }
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    const { files, bytes } = entry.isDirectory() ? measure(file) : { files: 1, bytes: sizeOf(file) };
    total.files += files;
    total.bytes += bytes;
  }
  return total;
}

const presentFolders = (app: AppState, id: ModuleDataId): string[] =>
  dataFolders(app, id).filter((rel) => fs.existsSync(path.join(app.root, rel)));

/** Whether what would be moved now is what the user was shown: the same vault and the same folders. */
export function isSameData(app: AppState, id: ModuleDataId, shown: unknown): boolean {
  const { vault, paths } = (shown ?? {}) as Partial<ShownModuleData>;
  return vault === app.root && JSON.stringify(paths) === JSON.stringify(presentFolders(app, id));
}

/** What would leave the vault with the module; null when there is nothing of the user's. */
export function moduleDataSummary(app: AppState, id: ModuleDataId): ModuleDataSummary | null {
  if (isOfficialModuleId(id) ? !modulesWithData(app).includes(id) : !hasFile(path.join(app.root, communityDataDir(id)))) return null;
  const items = presentFolders(app, id).map((rel) => ({ path: rel, ...measure(path.join(app.root, rel)) }));
  return { vault: app.root, items };
}

/** The names of the real folders inside; links do not count. */
export function subfolders(dir: string): string[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

/** Removes the folders left empty from `dir` up to the trash. */
export function pruneEmpty(dir: string, top: string): void {
  for (const name of subfolders(dir)) pruneEmpty(path.join(dir, name), dir);
  for (let d = dir; d !== top; d = path.dirname(d)) {
    try {
      fs.rmdirSync(d); // fails when something is inside
    } catch {
      return;
    }
  }
}

/** Moves every folder, or none: if one cannot be moved, the ones already moved return to their place. */
export function moveAll(moves: readonly (() => [from: string, to: string] | null)[]): void {
  const moved: [from: string, to: string][] = [];
  try {
    for (const move of moves) {
      const done = move();
      if (done) moved.push(done);
    }
  } catch (error) {
    for (const [from, to] of moved.reverse()) {
      try {
        fs.renameSync(to, from);
      } catch (undo) {
        console.warn("module data left at:", to, undo); // the others still go back
      }
    }
    throw error;
  }
}

export const moduleTrashDir = (root: string, id: ModuleDataId): string => path.join(trashDir(root), "modulos", id);

/** The moves that take the data of a module to the trash of the vault, with its same folders inside, so it can be put back. */
export function movesToTrash(app: AppState, id: ModuleDataId, now: Date): (() => [from: string, to: string] | null)[] {
  const two = (n: number): string => String(n).padStart(2, "0");
  const time = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`;
  let stamp = time;
  for (let n = 2; fs.existsSync(path.join(moduleTrashDir(app.root, id), stamp)); n++) stamp = `${time} (${n})`;
  return dataFolders(app, id).map((rel) => () => {
    const from = path.join(app.root, rel);
    const to = toTrash(app.root, from, path.join("modulos", id, stamp, path.dirname(rel)));
    return to ? [from, to] : null;
  });
}

/** Takes the data to the trash and then does the other moves, all or nothing. A failed attempt leaves no empty copy. */
export function moveToTrashAnd(app: AppState, id: ModuleDataId, now: Date, more: readonly (() => [from: string, to: string])[]): void {
  if (id === "habits") keepExerciseSchedules(app.root);
  const dir = moduleTrashDir(app.root, id);
  const before = subfolders(dir);
  try {
    moveAll([...movesToTrash(app, id, now), ...more]);
  } catch (error) {
    for (const stamp of subfolders(dir)) if (!before.includes(stamp)) pruneEmpty(path.join(dir, stamp), trashDir(app.root));
    throw error;
  }
}

export function trashModuleData(app: AppState, id: ModuleDataId, now = new Date()): void {
  moveToTrashAnd(app, id, now, []);
}
