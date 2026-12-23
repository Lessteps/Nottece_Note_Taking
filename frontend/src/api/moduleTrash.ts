// The trash of the vault: putting back the data of a module that was uninstalled with it, and deleting for good.

import * as fs from "node:fs";
import * as path from "node:path";
import { ApiError } from "../core/errors.js";
import { trashDir } from "../core/store.js";
import { OFFICIAL_MODULES, type OfficialModuleId, type VaultTrash } from "../lib/moduleCatalog.js";
import type { AppState } from "./appState.js";
import { dataFolders, measure, moduleTrashDir, movesToTrash, moveAll } from "./moduleData.js";

/** The names of the real folders inside; links do not count. */
function subfolders(dir: string): string[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

export function readTrash(app: AppState): VaultTrash {
  const modules = OFFICIAL_MODULES.flatMap(({ id }) => {
    const dir = moduleTrashDir(app.root, id);
    return subfolders(dir).map((stamp) => ({ id, stamp, ...measure(path.join(dir, stamp)) }));
  }).sort((a, b) => (a.stamp < b.stamp ? 1 : -1));
  const all = measure(trashDir(app.root));
  const sum = (key: "files" | "bytes"): number => all[key] - modules.reduce((total, m) => total + m[key], 0);
  return { vault: app.root, modules, other: { files: sum("files"), bytes: sum("bytes") } };
}

/** The folder of one copy. Only what is in the list: the name comes from the interface. */
function copyDir(app: AppState, id: OfficialModuleId, stamp: string): string {
  const dir = moduleTrashDir(app.root, id);
  if (!subfolders(dir).includes(stamp)) throw new ApiError("Esos datos ya no están en la papelera.");
  return path.join(dir, stamp);
}

/** Which folders of the vault a copy holds. The English space may have been another one when it was removed. */
function foldersInCopy(app: AppState, id: OfficialModuleId, copy: string): string[] {
  const spaces = id === "player" ? subfolders(copy).map((space) => `${space}/Fuentes`) : [];
  return [...new Set([...dataFolders(app, id), ...spaces])].filter((rel) => fs.existsSync(path.join(copy, rel)));
}

/** Removes the folders left empty from `dir` up to the trash. */
function pruneEmpty(dir: string, top: string): void {
  for (const name of subfolders(dir)) pruneEmpty(path.join(dir, name), dir);
  for (let d = dir; d !== top; d = path.dirname(d)) {
    try {
      fs.rmdirSync(d); // fails when something is inside
    } catch {
      return;
    }
  }
}

/** Puts a copy back in its place. The data there is now, if any, takes its place in the trash. All or nothing. */
export function restoreTrashed(app: AppState, id: OfficialModuleId, stamp: string, now = new Date()): void {
  const copy = copyDir(app, id, stamp);
  const folders = foldersInCopy(app, id, copy);
  if (!folders.length) throw new ApiError("No hay nada que restaurar en esa copia.");
  moveAll([
    ...movesToTrash(app, id, now),
    ...folders.map((rel) => (): [string, string] => {
      const from = path.join(copy, rel);
      const to = path.join(app.root, rel);
      if (fs.existsSync(to)) throw new ApiError(`Ya existe la carpeta ${rel}. Cámbiale el nombre y vuelve a intentarlo.`);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      return [from, to];
    }),
  ]);
  pruneEmpty(copy, trashDir(app.root));
}

/** Deletes one copy for good. */
export function deleteTrashed(app: AppState, id: OfficialModuleId, stamp: string): void {
  const copy = copyDir(app, id, stamp);
  fs.rmSync(copy, { recursive: true, force: true });
  pruneEmpty(path.dirname(copy), trashDir(app.root));
}

/** Deletes the whole trash for good, only if it still holds the files the user was told. */
export function emptyTrash(app: AppState, shownFiles: number): void {
  const dir = trashDir(app.root);
  if (measure(dir).files !== shownFiles) throw new ApiError("La papelera cambió. Revísala y vuelve a intentarlo.");
  for (const name of fs.readdirSync(dir)) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
}
