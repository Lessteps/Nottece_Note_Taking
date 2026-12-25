// What a software project has that others do not: its words, its scales and the form of its stories and bugs. Pure.

import type { Criterion, Issue, OwnType, Project } from "./types";

export const SOFTWARE = "software";
export const PROJECT_MODES = ["", SOFTWARE] as const;
export const POINTS = [1, 2, 3, 5, 8, 13, 21] as const;
export const MAX_POINTS = 100;
export const SEVERITIES = ["Baja", "Media", "Alta", "Crítica"] as const;
export const SEVERITY_COLOURS: Record<string, string> = { Baja: "#8b8b96", Media: "#facc15", Alta: "#ff9632", Crítica: "#f2555a" };

const [GOAL, STORY, BUG] = ["Submeta", "Historia", "Error"];
type Kind = Pick<Project, "kind">;

export const isSoftware = (p: Kind): boolean => p.kind === SOFTWARE;

/** The epic is the submeta of any project: only its name changes. */
export const typeName = (type: string, p: Kind): string => (type === GOAL && isSoftware(p) ? "Épica" : type);

export const groupWords = (p: Kind): { one: string; many: string } => (isSoftware(p) ? { one: "épica", many: "épicas" } : { one: "submeta", many: "submetas" });

export const noGroups = (p: Kind): string => (isSoftware(p)
  ? "Sin épicas. Una épica reúne las historias de una misma parte del producto."
  : "Sin submetas. Una submeta agrupa las tareas que llevan a un objetivo.");

export const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

export const typeIcon = (type: string, meta: { type_icons: Record<string, string> } | null, p: { types: OwnType[] }): string =>
  meta?.type_icons[type] ?? p.types.find((t) => t.name === type)?.icon ?? "";

/** The types to choose from, with the ones of the project and the one a task already has. */
export function typesOf(types: readonly string[], p: Kind & { types: OwnType[] }, own?: string): string[] {
  const rest = [...types.filter((t) => t !== STORY), ...p.types.map((t) => t.name)];
  if (own && own !== STORY && !rest.includes(own)) rest.push(own);
  return isSoftware(p) || own === STORY ? [rest[0]!, STORY, ...rest.slice(1)] : rest;
}

export function storyText({ who, want, so }: { who: string; want: string; so: string }): string {
  return [["Como", who], ["quiero", want], ["para", so]].filter(([, text]) => text!.trim()).map(([word, text]) => `**${word}** ${text!.trim()}`).join("\n");
}

export function bugText({ steps, expected, actual }: { steps: string; expected: string; actual: string }): string {
  const numbered = steps.split("\n").map((s) => s.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean).map((s, n) => `${n + 1}. ${s}`).join("\n");
  return [["Pasos para repetirlo", numbered], ["Qué se esperaba", expected.trim()], ["Qué pasó", actual.trim()]]
    .filter(([, text]) => text).map(([title, text]) => `### ${title}\n${text}`).join("\n\n");
}

/** What to fill in when the description is still empty. */
export function descriptionTemplate(type: string): string {
  if (type === STORY) return "**Como** …\n**quiero** …\n**para** …";
  return type === BUG ? "### Pasos para repetirlo\n1. …\n\n### Qué se esperaba\n…\n\n### Qué pasó\n…" : "";
}

/** Each one is stored as «[x] text», the way a checklist is written. */
export const dumpCriteria = (list: Criterion[]): string[] => list.map((c) => `[${c.done ? "x" : " "}] ${c.text}`);

export function parseCriteria(raw: unknown): Criterion[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((line): line is string => typeof line === "string").map((line) => {
    const box = /^\s*\[([ xX])\]\s*/.exec(line);
    return { text: line.slice(box?.[0].length ?? 0).trim(), done: box !== null && box[1] !== " " };
  }).filter((c) => c.text);
}

export const criteriaDone = (list: Criterion[]): string => `${list.filter((c) => c.done).length}/${list.length}`;

export const pointsText = (n: number): string => `${n} ${n === 1 ? "punto" : "puntos"}`;

/** Finishing with something left to check is allowed, but never goes unnoticed. */
export function pendingNotice({ key, criteria }: Pick<Issue, "key" | "criteria">): string {
  const left = criteria.filter((c) => !c.done).length;
  return left ? `${key} se terminó con ${left} ${left === 1 ? "criterio" : "criterios"} sin marcar.` : "";
}

export const epicColour = (epic: Issue): string => epic.colour || epic.type_colour;

/** The epic each task is in, by the id of the task. */
export function epicsOf(issues: Issue[]): Map<string, Issue> {
  const byId = new Map(issues.map((i) => [i.id, i]));
  const out = new Map<string, Issue>();
  for (const i of issues) {
    if (i.type === GOAL) continue;
    const seen = new Set<string>();
    let up = byId.get(i.parent);
    while (up && up.type !== GOAL && !seen.has(up.id)) {
      seen.add(up.id);
      up = byId.get(up.parent);
    }
    if (up?.type === GOAL) out.set(i.id, up);
  }
  return out;
}
