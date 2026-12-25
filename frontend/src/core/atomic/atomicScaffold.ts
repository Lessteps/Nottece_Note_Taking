/**
 * Deterministic scaffolding for Atomic Learning Phases, Atoms, and starter exercises.
 * Everything is written in English by default with zero AI dependency.
 */

const RESERVED_WIN_NAMES = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;

export function sanitizeFolderSegment(name: string): string {
  const cleaned = name
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(/[<>:"/\\|?*]/g, "")
    .replace(/\.{2,}/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[. ]+|[. ]+$/g, "")
    .slice(0, 72)
    .replace(/[. ]+$/g, "");
  if (!cleaned || cleaned === "." || cleaned === ".." || RESERVED_WIN_NAMES.test(cleaned)) {
    return "";
  }
  return cleaned;
}

export function slugId(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "item";
}

export function formatPhaseFolder(order: number, title: string): string {
  const num = String(Math.max(1, Math.trunc(order))).padStart(2, "0");
  return `Phase ${num} - ${sanitizeFolderSegment(title)}`;
}

export function formatAtomFolder(order: number, title: string): string {
  const num = String(Math.max(1, Math.trunc(order))).padStart(2, "0");
  return `A${num} - ${sanitizeFolderSegment(title)}`;
}

export const MAX_WIN_PATH = 235;
export const RESERVED_REMEDIATION_TAIL = "/Ejercicios/implement/ej_imp_r99_9/intento-999/entrega.json".length;

function shortModeTag(mode: string): string {
  const m = sanitizeFolderSegment(mode || "implement").toLowerCase();
  if (m === "implement") return "imp";
  if (m === "trace") return "trc";
  if (m === "debug") return "dbg";
  if (m === "cloze") return "clz";
  if (m === "refactor") return "ref";
  if (m === "pg_true_false") return "tf";
  if (m === "pg_classify") return "cls";
  return m.slice(0, 4) || "ex";
}

/** Compact 4-char base36 hash so remediation/mastery IDs are unique per Atom while keeping Windows paths short. */
function shortScopeHash(scopeKey?: string): string {
  const s = String(scopeKey || "").trim();
  if (!s) return "";
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).slice(0, 4).padStart(4, "0");
}

export function compactRemediationNoteId(
  mode: string,
  order: number,
  index: number,
  scopeKey?: string,
): string {
  const num = String(Math.max(1, Math.trunc(order))).padStart(2, "0");
  const tag = shortScopeHash(scopeKey);
  return tag
    ? `ej_${shortModeTag(mode)}_${tag}_r${num}_${Math.max(1, Math.trunc(index))}`
    : `ej_${shortModeTag(mode)}_r${num}_${Math.max(1, Math.trunc(index))}`;
}

export function compactMasteryNoteId(mode: string, index: number, scopeKey?: string): string {
  const tag = shortScopeHash(scopeKey);
  return tag
    ? `ej_${shortModeTag(mode)}_${tag}_m_${Math.max(1, Math.trunc(index))}`
    : `ej_${shortModeTag(mode)}_m_${Math.max(1, Math.trunc(index))}`;
}

export function formatRemediationFolder(
  order: number,
  title: string,
  opts?: { parentAbs?: string; maxSlugLen?: number },
): string {
  const num = String(Math.max(1, Math.trunc(order))).padStart(2, "0");
  const prefix = `R${num}`;
  let maxSlug = opts?.maxSlugLen ?? 18;
  if (opts?.parentAbs) {
    // Budget: MAX_WIN_PATH - parentAbs - "/" - "R01 - " - reservedTail
    const remaining = MAX_WIN_PATH - opts.parentAbs.length - 1 - prefix.length - 3 - RESERVED_REMEDIATION_TAIL;
    maxSlug = Math.min(maxSlug, remaining);
  }
  if (maxSlug < 4) return prefix;
  const slug = sanitizeFolderSegment(title).slice(0, maxSlug).trim().replace(/[-–—.,;:]+$/, "").trim();
  return slug ? `${prefix} - ${slug}` : prefix;
}

export interface AtomScaffoldInput {
  atomId: string;
  phaseId: string;
  order: number;
  title: string;
  area: string;
  language: string;
  prerequisites?: string[];
  concept: string;
  exampleCode: string;
  exampleOutput: string;
  exampleExplanation: string;
  pitfall?: string;
  sourceErrorIds?: string[];
}

export function buildAtomMarkdown(input: AtomScaffoldInput): string {
  const prereqs = input.prerequisites?.length
    ? `[${input.prerequisites.map((p) => JSON.stringify(p)).join(", ")}]`
    : "[]";
  const srcErrs = input.sourceErrorIds?.length
    ? [`source_error_ids: [${input.sourceErrorIds.map((id) => JSON.stringify(id)).join(", ")}]`]
    : [];
  const lang = input.language || "python";

  return [
    "---",
    "learning_system: atomic",
    `atom_id: ${JSON.stringify(input.atomId)}`,
    `phase_id: ${JSON.stringify(input.phaseId)}`,
    `order: ${Math.max(1, Math.trunc(input.order))}`,
    `title: ${JSON.stringify(input.title)}`,
    `area: ${JSON.stringify(input.area)}`,
    "subject: programming",
    `language: ${lang}`,
    `prerequisites: ${prereqs}`,
    ...srcErrs,
    "mastery_score: 100",
    "---",
    "",
    `# ${input.title}`,
    "",
    "## Concept",
    input.concept.trim() || `Learn **${input.title}** as one focused, self-contained idea.`,
    "",
    "## Example",
    `\`\`\`${lang}`,
    input.exampleCode.trim() || `# Example for ${input.title}`,
    "```",
    "",
    input.exampleExplanation.trim() || "Read each line top to bottom and verify why it produces the exact output below.",
    "",
    "## Expected Output",
    "```text",
    input.exampleOutput.trim() || "(expected output)",
    "```",
    ...(input.pitfall?.trim()
      ? ["", "## Common Pitfall", input.pitfall.trim()]
      : []),
    "",
  ].join("\n");
}

export interface AtomicExerciseScaffoldInput {
  noteId: string;
  title: string;
  mode: string;
  discipline: string;
  difficulty: number;
  atomId: string;
  phaseId: string;
  topicLabel: string;
  statement: string;
  hints: string[];
  solution: string;
  rubric: string[];
}

export function buildAtomicExerciseMarkdown(input: AtomicExerciseScaffoldInput): string {
  const hintsBlock = (input.hints.length ? input.hints : ["Review the Concept and Worked Example for this atom."])
    .map((h) => `- ${h}`)
    .join("\n");
  const rubricBlock = (input.rubric.length ? input.rubric : ["Satisfies all requirements of the statement with exact output."])
    .map((r) => `- [ ] ${r}`)
    .join("\n");

  return [
    "---",
    "type: exercise",
    "learning_system: atomic",
    "subject: programming",
    `id: ${JSON.stringify(input.noteId)}`,
    `atom_id: ${JSON.stringify(input.atomId)}`,
    `phase_id: ${JSON.stringify(input.phaseId)}`,
    `title: ${JSON.stringify(input.title)}`,
    `mode: ${input.mode}`,
    `discipline: ${input.discipline}`,
    `difficulty: ${Math.max(1, Math.min(3, Math.trunc(input.difficulty)))}`,
    "assistance: nohelp",
    `topic: ${JSON.stringify(input.topicLabel)}`,
    "---",
    "",
    `# ${input.title}`,
    "",
    "## Statement",
    input.statement.trim(),
    "",
    "## Hints",
    hintsBlock,
    "",
    "## Solution",
    input.solution.trim(),
    "",
    "## Rubric",
    rubricBlock,
    "",
  ].join("\n");
}
