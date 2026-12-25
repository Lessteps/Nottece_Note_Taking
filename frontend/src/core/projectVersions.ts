/**
 * Versions of a software project: what goes out together, and when.
 *
 *     .notevault/proyectos/<project-id>/versiones/<version-id>.md
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { parseIsoDate } from "./dates";
import type { ProjectManager } from "./projectManager";
import { dumpDoc, newId, readDoc, toTrash, writeText } from "./store";
import { formatLayout, isSyncConflict, LAYOUT, VERSION_FIELDS } from "./vaultFormat";

export interface Version {
  id: string;
  name: string;
  /** When it should go out. */
  date: Date | null;
  /** When it did. */
  released: Date | null;
  description: string;
}

const dirOf = (pm: ProjectManager, pid: string): string => path.join(pm.vaultRoot, formatLayout(LAYOUT.project_versions_dir, { id: pid }));
const fileOf = (pm: ProjectManager, pid: string, id: string): string => path.join(dirOf(pm, pid), `${id}.md`);

/** The ones that went out first, and then by their date. */
export function versionsOf(pm: ProjectManager, pid: string): Version[] {
  const dir = dirOf(pm, pid);
  if (!fs.existsSync(dir)) return [];
  const out: Version[] = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".md") || isSyncConflict(file)) continue;
    const doc = readDoc(path.join(dir, file), VERSION_FIELDS);
    if (!doc?.[0].name) continue;
    const [v, , description] = doc;
    out.push({ id: path.parse(file).name, name: String(v.name), date: parseIsoDate(v.date), released: parseIsoDate(v.released), description });
  }
  const when = (v: Version): number => (v.released ?? v.date)?.getTime() ?? Infinity;
  return out.sort((a, b) => Number(!a.released) - Number(!b.released) || (when(a) === when(b) ? 0 : when(a) - when(b)) || a.name.localeCompare(b.name, "es", { numeric: true }));
}

export function saveVersion(pm: ProjectManager, pid: string, version: Omit<Version, "id"> & { id?: string }): Version {
  const saved = { ...version, id: version.id || newId("v") };
  const file = fileOf(pm, pid, saved.id);
  writeText(file, dumpDoc(VERSION_FIELDS, { ...saved }, readDoc(file, VERSION_FIELDS)?.[1], saved.description));
  return saved;
}

/** What is not finished goes to another version, or to none. */
export function releaseVersion(pm: ProjectManager, pid: string, version: Version, day: Date, to: string): void {
  for (const i of pm.issues(pid)) if (i.version === version.id && !i.is_done) pm.updateIssue(pid, i.id, { version: to });
  saveVersion(pm, pid, { ...version, released: day });
}

/** Its tasks stay, without a version. */
export function removeVersion(pm: ProjectManager, pid: string, id: string): void {
  for (const i of pm.issues(pid)) if (i.version === id) pm.updateIssue(pid, i.id, { version: "" });
  toTrash(pm.vaultRoot, fileOf(pm, pid, id), `proyectos/${pid}`);
}
