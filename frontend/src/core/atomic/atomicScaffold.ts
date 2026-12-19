/**
 * Deterministic scaffolding for Atomic Learning Phases, Atoms, and starter exercises.
 * Everything is written in English by default with zero AI dependency.
 */

const RESERVED_WIN_NAMES = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;

export function sanitizeFolderSegment(name: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex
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

export function formatRemediationFolder(order: number, title: string): string {
  const num = String(Math.max(1, Math.trunc(order))).padStart(2, "0");
  return `R${num} - ${sanitizeFolderSegment(title)}`;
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
