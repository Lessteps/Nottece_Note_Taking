/**
 * The vault's own `_skills/` guidance notes: how a theory note, a practice file or
 * a canvas is shaped. They live in `<vault>/_skills` and in `<vault>/<subject>/_skills`
 * and are handed to the AI so what it writes follows the vault's conventions.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { INSTRUCTION_LIMITS, joinOwnInstructions, OWN_INSTRUCTION_LIMIT, OWN_INSTRUCTIONS_LIMIT } from "../../lib/instructionLimits.js";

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

/** The `_skills` of the subject of `folderRel`, and those of the vault root that the subject does not have. */
function sharedTemplates(rootAbs: string, subject: string): SkillTemplate[] {
  const own = subject ? readDir(rootAbs, path.join(rootAbs, subject, "_skills")) : [];
  return [...own, ...readDir(rootAbs, path.join(rootAbs, "_skills")).filter((g) => !own.some((s) => s.title === g.title))];
}

/** Everything that guides the AI in the subject of `folderRel`: its `_skills`, the vault's, and what the person added. */
export function readSkillTemplates(rootAbs: string, folderRel: string): SkillTemplate[] {
  const subject = subjectOf(folderRel);
  return [...sharedTemplates(rootAbs, subject), ...(subject ? readDir(rootAbs, ownInstructionsDir(rootAbs, subject)) : [])];
}

/** What the person added for this subject, ready for a prompt; empty when there is nothing. */
export function ownInstructions(rootAbs: string, folderRel: string): string {
  const subject = subjectOf(folderRel);
  const own = subject ? readDir(rootAbs, ownInstructionsDir(rootAbs, subject)).sort((a, b) => a.title.localeCompare(b.title)) : [];
  const text = joinOwnInstructions(own.map((s) => ({ name: s.title, text: s.content }))).slice(0, OWN_INSTRUCTIONS_LIMIT);
  return text && `\n\n## The student's own instructions for this subject (follow them; the required headings, fields and output format stay as they are)\n\n${text}`;
}

/** Files that guide something other than practice. */
const NOT_PRACTICE = new Set(["resumen_teorico_skill", "mapa_skill", "canvas_skill", "temario_skill", "subtemas_skill", "atomic_skill", "atomic_practice_skill"]);
/** The exercise instructions, under every name they have had. */
const EXERCISE_NAMES = ["ejercicios_skill", "ejercicio_skill", "exercises_skill"];

/** What practice plans and exercises follow: the practice and exercise instructions, any other note left in `_skills`, and the person's own. */
export function practiceGuidance(rootAbs: string, folderRel: string): string {
  const all = sharedTemplates(rootAbs, subjectOf(folderRel)).filter((s) => s.content.trim() && !NOT_PRACTICE.has(s.title));
  const exercises = EXERCISE_NAMES.flatMap((name) => all.find((s) => s.title === name) ?? [])[0];
  const part = (s: SkillTemplate | undefined, limit: number): string[] => (s ? [`### ${s.title}\n${s.content.slice(0, limit).trim()}`] : []);
  const parts = [
    ...part(all.find((s) => s.title === "practica_skill"), INSTRUCTION_LIMITS.practica_skill),
    ...part(exercises, INSTRUCTION_LIMITS.ejercicios_skill),
    ...all.filter((s) => s.title !== "practica_skill" && !EXERCISE_NAMES.includes(s.title)).flatMap((s) => part(s, OWN_INSTRUCTION_LIMIT)),
  ];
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
