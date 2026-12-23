// The trash of the vault: putting back the data of a module that was uninstalled with it, and deleting for good.

import * as fs from "node:fs";
import * as path from "node:path";
import { ApiError } from "../core/errors.js";
import { trashDir } from "../core/store.js";
import { isOfficialModuleId, OFFICIAL_MODULES, type ModuleDataId, type VaultTrash } from "../lib/moduleCatalog.js";
import type { AppState } from "./appState.js";
import { isCommunityId } from "./communityCatalog.js";
import { communityDataDir, dataFolders, measure, moduleTrashDir, moveToTrashAnd, pruneEmpty, subfolders } from "./moduleData.js";

export function readTrash(app: AppState): VaultTrash {
  const community = subfolders(path.join(trashDir(app.root), "modulos")).filter(isCommunityId);
  const modules = [...OFFICIAL_MODULES.map((m) => m.id), ...community].flatMap((id) => {
    const dir = moduleTrashDir(app.root, id);
    return subfolders(dir).filter((stamp) => isOfficialModuleId(id) || fs.existsSync(path.join(dir, stamp, communityDataDir(id)))).map((stamp) => ({ id, stamp, ...measure(path.join(dir, stamp)) }));
  }).sort((a, b) => (a.stamp < b.stamp ? 1 : -1));
  const all = measure(trashDir(app.root));
  const sum = (key: "files" | "bytes"): number => all[key] - modules.reduce((total, m) => total + m[key], 0);
  return { vault: app.root, modules, other: { files: sum("files"), bytes: sum("bytes") } };
}

/** The folder of one copy. Only what is in the list: the name comes from the interface. */
function copyDir(app: AppState, id: ModuleDataId, stamp: string): string {
  const dir = moduleTrashDir(app.root, id);
  if (!subfolders(dir).includes(stamp)) throw new ApiError("Esos datos ya no están en la papelera.");
  return path.join(dir, stamp);
}

/** Which folders of the vault a copy holds. The English space may have been another one when it was removed. */
function foldersInCopy(app: AppState, id: ModuleDataId, copy: string): string[] {
  const spaces = id === "player" ? subfolders(copy).map((space) => `${space}/Fuentes`) : [];
  return [...new Set([...dataFolders(app, id), ...spaces])].filter((rel) => fs.existsSync(path.join(copy, rel)));
}

/** Puts a copy back in its place. The data there is now, if any, takes its place in the trash. All or nothing. */
export function restoreTrashed(app: AppState, id: ModuleDataId, stamp: string, now = new Date()): void {
  const copy = copyDir(app, id, stamp);
  const folders = foldersInCopy(app, id, copy);
  if (!folders.length) throw new ApiError("No hay nada que restaurar en esa copia.");
  moveToTrashAnd(app, id, now, [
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

/** Nothing is deleted through a link: it would be somebody else's folder. */
function refuseLinks(...dirs: string[]): void {
  if (dirs.some((dir) => fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink())) {
    throw new ApiError("La papelera es un enlace a otra carpeta. Por seguridad, bórrala desde tu gestor de archivos.");
  }
}

/** Deletes one copy for good. */
export function deleteTrashed(app: AppState, id: ModuleDataId, stamp: string): void {
  const top = trashDir(app.root);
  refuseLinks(top, path.join(top, "modulos"), moduleTrashDir(app.root, id));
  const copy = copyDir(app, id, stamp);
  fs.rmSync(copy, { recursive: true, force: true });
  pruneEmpty(path.dirname(copy), trashDir(app.root));
}

/** Deletes the whole trash for good, only if it still holds the files the user was told. */
export function emptyTrash(app: AppState, shownFiles: number): void {
  const dir = trashDir(app.root);
  refuseLinks(dir);
  if (measure(dir).files !== shownFiles) throw new ApiError("La papelera cambió. Revísala y vuelve a intentarlo.");
  for (const name of fs.readdirSync(dir)) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
}
