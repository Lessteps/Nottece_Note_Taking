/**
 * Pure deterministic prompt generator for creating missing Atomic Learning topics (single or batch).
 * Used directly inside the unified Atomic Learning interface (planning + execution in one view).
 */

export interface AtomicTopicPromptTarget {
  space: string;
  area: string;
  phaseOrder: number;
  phaseTitle: string;
  atomOrder: number;
  title: string;
  /** Optional prerequisite topic titles taught earlier in the same area/phase. */
  prerequisites?: string[];
  language?: string;
}

function sanitizeSegment(name: string): string {
  return name
    .replace(/[<>:"/\\|?*]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72);
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "item";
}

export function atomicTargetPaths(t: AtomicTopicPromptTarget): {
  phaseFolder: string;
  atomFolder: string;
  atomFile: string;
  exercisesDir: string;
  phaseId: string;
  atomId: string;
} {
  const pNum = String(Math.max(1, Math.trunc(t.phaseOrder))).padStart(2, "0");
  const aNum = String(Math.max(1, Math.trunc(t.atomOrder))).padStart(2, "0");
  const areaSeg = sanitizeSegment(t.area);
  const phaseSeg = `Phase ${pNum} - ${sanitizeSegment(t.phaseTitle)}`;
  const atomSeg = `A${aNum} - ${sanitizeSegment(t.title)}`;
  const phaseFolder = `${t.space}/_atomic/${areaSeg}/${phaseSeg}`;
  const atomFolder = `${phaseFolder}/${atomSeg}`;
  const phaseId = slug(`${areaSeg}-${phaseSeg}`);
  const atomId = slug(`${phaseId}-a${aNum}-${t.title}`);
  return {
    phaseFolder,
    atomFolder,
    atomFile: `${atomFolder}/atom.md`,
    exercisesDir: `${atomFolder}/Ejercicios`,
    phaseId,
    atomId,
  };
}

/**
 * Generates a self-contained English prompt to generate 1 or N missing Atomic Learning topics
 * strictly under `<Space>/_atomic/` following `atomic_skill.md` and `atomic_practice_skill.md`.
 */
export function buildAtomicGenerationPrompt(targets: readonly AtomicTopicPromptTarget[]): string {
  if (targets.length === 0) return "";
  const count = targets.length;
  const header =
    count === 1
      ? `# NoteVault Atomic Learning — Generate 1 Atomic Topic`
      : `# NoteVault Atomic Learning — Generate ${count} Atomic Topics (Batch)`;

  const rows = targets.map((t, idx) => {
    const p = atomicTargetPaths(t);
    const prereqs = t.prerequisites?.length ? t.prerequisites.join(", ") : "None (entry atom)";
    const lang = t.language || "python";
    return [
      `### ${idx + 1}. ${t.title}`,
      `- **Area:** ${t.area}`,
      `- **Phase:** Phase ${String(t.phaseOrder).padStart(2, "0")} — ${t.phaseTitle}`,
      `- **Language:** ${lang}`,
      `- **Allowed prerequisites:** ${prereqs}`,
      `- **Atom file:** \`${p.atomFile}\``,
      `- **Exercises folder:** \`${p.exercisesDir}/<mode>/ej_<mode>_${p.atomId}_<n>.md\``,
      `- **IDs:** \`phase_id: "${p.phaseId}"\`, \`atom_id: "${p.atomId}"\`, \`order: ${t.atomOrder}\``,
    ].join("\n");
  });

  return [
    header,
    "",
    "Create the following **Atomic Learning** topic(s) in the NoteVault vault, written 100% in **English**.",
    "Do NOT modify or delete any existing Note (`.md`) or Canvas (`.canvas`) folders — write ONLY inside `<Space>/_atomic/`.",
    "",
    "## Rules (atomic_skill + atomic_practice_skill)",
    "1. **One Atom = One Micro-Concept:** `atom.md` must have YAML frontmatter (`learning_system: atomic`, `atom_id`, `phase_id`, `order`, `title`, `area`, `subject: programming`, `language`, `prerequisites`, `mastery_score: 100`) and exactly four sections:",
    "   - `## Concept` (<= 120 words, plain English, zero untaught syntax/functions)",
    "   - `## Example` (ONE runnable fenced code block + 1–2 sentences explaining why it works)",
    "   - `## Expected Output` (exact verified output in a ```text block)",
    "   - `## Common Pitfall` (one realistic mistake and how to avoid it)",
    "2. **2–3 Strictly Scoped Exercises per Atom:**",
    "   - Store under `Ejercicios/<mode>/` with frontmatter `type: exercise`, `learning_system: atomic`, `id`, `atom_id`, `phase_id`, `title`, `mode`, `discipline`, `difficulty: 1`, `assistance: nohelp`, `topic`.",
    "   - Recommended sequence: (1) `trace` or `pg_true_false`/`pg_quiz` recognition check, (2) focused `implement` or `cloze` exercise mirroring the worked example with fresh concrete values, (3) optional pitfall check.",
    "   - **Zero scope leakage:** NEVER use functions, operators, lists, or control flow not taught in this Atom or its listed prerequisites.",
    "3. **Strict 100/100 Mastery Rubric:**",
    "   - Every exercise must have 2–4 unambiguous, binary, verifiable `- [ ]` rubric items so the AI judge can award `100/100` objectively.",
    "   - Verify every code example and solution by running it before finishing.",
    "",
    "## Topics to Generate",
    "",
    rows.join("\n\n"),
    "",
    "When finished, report the created file paths and confirm all code examples and solutions ran with exit code 0.",
  ].join("\n");
}
