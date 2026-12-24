/**
 * What people say about a task: a file each, that go to the trash with it.
 *
 *     .notevault/proyectos/<project-id>/comentarios/<issue-id>/<comment-id>.md
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type { ProjectManager } from "./projectManager";
import { me } from "./projectPeople";
import { dumpDoc, newId, readDoc, toTrash, writeText } from "./store";
import { COMMENT_FIELDS, formatLayout, isSyncConflict, LAYOUT } from "./vaultFormat";

export interface Comment {
  id: string;
  /** Id and name of who wrote it. */
  by: string;
  name: string;
  /** ISO, in UTC. */
  at: string;
  edited: string;
  text: string;
}

export const commentsDir = (pm: ProjectManager, pid: string, xid: string): string =>
  path.join(pm.vaultRoot, formatLayout(LAYOUT.project_comments_dir, { id: pid }), xid);
const fileOf = (pm: ProjectManager, pid: string, xid: string, cid: string): string => path.join(commentsDir(pm, pid, xid), `${cid}.md`);

/** Oldest first. */
export function commentsOf(pm: ProjectManager, pid: string, xid: string): Comment[] {
  const dir = commentsDir(pm, pid, xid);
  if (!fs.existsSync(dir)) return [];
  const out: Comment[] = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".md") || isSyncConflict(file)) continue;
    const doc = readDoc(path.join(dir, file), COMMENT_FIELDS);
    if (!doc) continue;
    const [v, , body] = doc;
    out.push({ id: path.parse(file).name, by: String(v.by ?? ""), name: String(v.name ?? ""), at: String(v.at ?? ""), edited: String(v.edited ?? ""), text: body });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** Writes a comment, or changes the text of the one with that id. */
export function saveComment(pm: ProjectManager, pid: string, xid: string, { id, text }: { id?: string; text: string }): Comment {
  const said = commentsOf(pm, pid, xid);
  const old = id ? said.find((c) => c.id === id) : undefined;
  let time = Date.now();
  // The date is what keeps them in order: no two are of the same instant.
  while (said.some((c) => c.at === new Date(time).toISOString())) time++;
  const now = new Date(time).toISOString();
  const who = me(pm);
  const comment: Comment = old ? { ...old, edited: now, text } : { id: newId("k"), by: who?.id ?? "", name: who?.name ?? "", at: now, edited: "", text };
  const file = fileOf(pm, pid, xid, comment.id);
  writeText(file, dumpDoc(COMMENT_FIELDS, { ...comment }, readDoc(file, COMMENT_FIELDS)?.[1], text));
  return comment;
}

export function removeComment(pm: ProjectManager, pid: string, xid: string, cid: string): void {
  toTrash(pm.vaultRoot, fileOf(pm, pid, xid, cid), `proyectos/${pid}`);
}
