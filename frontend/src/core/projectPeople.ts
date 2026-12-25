/**
 * Who works in a project. There are no accounts: a person is a name and a
 * colour, one file each, so two devices that add someone never write the same one.
 *
 *     .notevault/proyectos/<project-id>/personas/<person-id>.md
 *     .notevault/proyectos/perfil.json                          who uses this vault
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { PALETTE, type ProjectManager } from "./projectManager";
import { dumpDoc, newId, readDoc, toTrash, writeJson, writeText } from "./store";
import { formatLayout, isSyncConflict, LAYOUT, PERSON_FIELDS } from "./vaultFormat";
import { tidyRules } from "./projectRules";

export interface Person { id: string; name: string; colour: string }

const mePath = (pm: ProjectManager): string => path.join(pm.vaultRoot, LAYOUT.project_profile);
const dirOf = (pm: ProjectManager, pid: string): string => path.join(pm.vaultRoot, formatLayout(LAYOUT.project_people_dir, { id: pid }));
const fileOf = (pm: ProjectManager, pid: string, id: string): string => path.join(dirOf(pm, pid), `${id}.md`);

/** Who uses this vault: the same id in every project. Null until a name is given. */
export function me(pm: ProjectManager): { id: string; name: string } | null {
  try {
    const { id, name } = JSON.parse(fs.readFileSync(mePath(pm), "utf-8")) as Record<string, unknown>;
    return id && name ? { id: String(id), name: String(name) } : null;
  } catch {
    return null;
  }
}

export function saveMe(pm: ProjectManager, name: string): { id: string; name: string } {
  const mine = { id: me(pm)?.id ?? newId("u"), name };
  writeJson(mePath(pm), mine);
  return mine;
}

/** By name. */
export function peopleOf(pm: ProjectManager, pid: string): Person[] {
  const dir = dirOf(pm, pid);
  if (!fs.existsSync(dir)) return [];
  const out: Person[] = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".md") || isSyncConflict(file)) continue;
    const v = readDoc(path.join(dir, file), PERSON_FIELDS)?.[0];
    if (v?.name) out.push({ id: path.parse(file).name, name: String(v.name), colour: String(v.colour || PALETTE[0]) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** Adds a person, or changes the one with that id. */
export function savePerson(pm: ProjectManager, pid: string, fields: { id?: string; name: string; colour?: string }): Person {
  const people = peopleOf(pm, pid);
  const id = fields.id || newId("u");
  const [, extra, body] = readDoc(fileOf(pm, pid, id), PERSON_FIELDS) ?? [{}, {}, ""];
  const person = {
    id, name: fields.name,
    colour: fields.colour || people.find((p) => p.id === id)?.colour || PALETTE.find((c) => !people.some((p) => p.colour === c)) || PALETTE[people.length % PALETTE.length]!,
  };
  writeText(fileOf(pm, pid, id), dumpDoc(PERSON_FIELDS, person, extra, body));
  return person;
}

/** Their tasks stay, without a person; the rules that gave them tasks go away. */
export function removePerson(pm: ProjectManager, pid: string, id: string): void {
  for (const i of pm.issues(pid)) if (i.assignee === id) pm.updateIssue(pid, i.id, { assignee: "" });
  toTrash(pm.vaultRoot, fileOf(pm, pid, id), `proyectos/${pid}`);
  tidyRules(pm, pid);
}
