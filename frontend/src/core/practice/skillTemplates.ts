/**
 * The vault's own `_skills/` guidance notes: how a theory note, a practice file or
 * a canvas is shaped. They live in `<vault>/_skills` and in `<vault>/<subject>/_skills`
 * and are handed to the AI so what it writes follows the vault's conventions.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { INSTRUCTION_LIMITS, OWN_INSTRUCTIONS_LIMIT } from "../../lib/instructionLimits.js";

export interface SkillTemplate {
  /** vault-relative path, POSIX */
  rel: string;
  /** file name without `.md` */
  title: string;
  content: string;
}

const subjectOf = (folderRel: string): string => {
  const first = folderRel.replace(/\\/g, "/").split("/").filter(Boolean)[0] ?? "";
  return first.startsWith("_") ? "" : first;
};

/** Where the person's own instructions for a subject are kept. */
export const ownInstructionsDir = (rootAbs: string, subject: string): string => path.join(rootAbs, ".notevault", "skills", subject);

/** Templates from the subject folder of `folderRel` and from the vault root (whichever exist): the subject's come first, so they win. */
export function readSkillTemplates(rootAbs: string, folderRel: string): SkillTemplate[] {
  const subject = subjectOf(folderRel);
  const dirs = [path.join(rootAbs, "_skills")];
  if (subject) dirs.unshift(path.join(rootAbs, subject, "_skills"));
  if (subject) dirs.push(ownInstructionsDir(rootAbs, subject));
  return dirs.flatMap((dir) => readDir(rootAbs, dir));
}

/** What the person added for this subject, ready for a prompt; empty when there is nothing. */
export function ownInstructions(rootAbs: string, folderRel: string): string {
  const subject = subjectOf(folderRel);
  const own = subject ? readDir(rootAbs, ownInstructionsDir(rootAbs, subject)).sort((a, b) => a.title.localeCompare(b.title)) : [];
  const text = own.map((s) => `### ${s.title}\n${s.content.trim()}`).join("\n\n").slice(0, OWN_INSTRUCTIONS_LIMIT);
  return text && `\n\n## The student's own instructions for this subject (follow them; the required headings, fields and output format stay as they are)\n\n${text}`;
}

/** What practice plans and exercises follow: the practice and exercise instructions of the subject, and the person's own. */
export function practiceGuidance(rootAbs: string, folderRel: string): string {
  const all = readSkillTemplates(rootAbs, folderRel);
  const parts = (["practica_skill", "ejercicios_skill"] as const).flatMap((name) => {
    const found = all.find((s) => s.title === name);
    return found?.content.trim() ? [`### ${name}\n${found.content.slice(0, INSTRUCTION_LIMITS[name]).trim()}`] : [];
  });
  return (parts.join("\n\n") + ownInstructions(rootAbs, folderRel)).trim();
}

function readDir(rootAbs: string, dir: string): SkillTemplate[] {
  const out: SkillTemplate[] = [];
  let files: fs.Dirent[];
  try {
    files = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const f of files) {
    if (!f.isFile() || !f.name.toLowerCase().endsWith(".md")) continue;
    try {
      const full = path.join(dir, f.name);
      out.push({
        rel: path.relative(rootAbs, full).split(path.sep).join("/"),
        title: f.name.replace(/\.md$/i, ""),
        content: fs.readFileSync(full, "utf-8"),
      });
    } catch {
      /* unreadable template: skip it */
    }
  }
  return out;
}
