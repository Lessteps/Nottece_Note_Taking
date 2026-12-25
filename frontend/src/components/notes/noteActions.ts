import { api } from "../../lib/bridge";
import type { TreeEntry } from "../../lib/types";
import { useApp } from "../../store/app";
import { askText } from "../ui";

/** What is being dragged from the explorer: a path of the vault. */
export const DRAG_MIME = "application/x-notevault-path";

export async function newNoteIn(folder: string): Promise<void> {
  const title = await askText("Nueva nota", "", "Crear");
  if (!title) return;
  const s = useApp.getState();
  try {
    const { path } = await api.createNote(title, folder);
    s.refreshTree();
    await s.openNote(path);
    s.setMode("edit");
  } catch (e) {
    s.toast("error", (e as Error).message);
  }
}

export async function newCanvasIn(folder: string): Promise<void> {
  const title = await askText("Nuevo canvas", "", "Crear");
  if (!title) return;
  const s = useApp.getState();
  try {
    const { path } = await api.canvasCreate(title, folder);
    s.refreshTree();
    s.openTab({ kind: "canvas", path });
  } catch (e) {
    s.toast("error", (e as Error).message);
  }
}

export async function newFolderIn(parent: string): Promise<void> {
  const name = await askText("Nueva carpeta", "", "Crear");
  if (!name) return;
  const s = useApp.getState();
  try {
    await api.createFolder(name, parent);
    s.refreshTree();
  } catch (e) {
    s.toast("error", (e as Error).message);
  }
}

export async function renameEntry(entry: TreeEntry) {
  const current = entry.type === "note" && entry.kind === "note" ? entry.name : entry.path.split("/").pop()!;
  const name = await askText("Renombrar", current, "Renombrar");
  if (!name || name === current) return;
  const s = useApp.getState();
  try {
    const { path } = await api.rename(entry.path, name);
    s.pathRenamed(entry.path, path);
  } catch (e) {
    s.toast("error", (e as Error).message);
  }
}
