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
  /** True when generating an end-of-phase Capstone combining every topic in the phase. */
  isCapstone?: boolean;
}

const RESERVED_WIN_NAMES = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;

function sanitizeSegment(name: string): string {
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
  const spaceSeg = sanitizeSegment(t.space) || "Programación";
  const areaSeg = sanitizeSegment(t.area);
  const phaseSeg = `Phase ${pNum} - ${sanitizeSegment(t.phaseTitle)}`;
  const atomSeg = `A${aNum} - ${sanitizeSegment(t.title)}`;
  const phaseFolder = `${spaceSeg}/_atomic/${areaSeg}/${phaseSeg}`;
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
      `### ${idx + 1}. ${t.title}${t.isCapstone ? " (PHASE CAPSTONE — SYNTHESIS)" : ""}`,
      `- **Area:** ${t.area}`,
      `- **Phase:** Phase ${String(t.phaseOrder).padStart(2, "0")} — ${t.phaseTitle}`,
      `- **Language:** ${lang}`,
      `- **${t.isCapstone ? "Topics to combine (ALL required in practice)" : "Allowed prerequisites"}:** ${prereqs}`,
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
    "## Rules (Canonical Atomic Template — atomic_skill + atomic_practice_skill)",
    "1. **One Atom = One Micro-Concept:** `atom.md` must have YAML frontmatter (`learning_system: atomic`, `atom_id`, `phase_id`, `order`, `title`, `area`, `subject: programming`, `language`, `prerequisites`, `mastery_score: 100`) and exactly four sections:",
    "   - **Clean human `title`:** Do NOT include leading syllabus numbers like `0.1 `, `5.3.0.5 `, or `9.16.1 ` in `title` (the map node already displays sequence order).",
    "   - `## Concept` (<= 120 words, plain English, complete sentences ending in `.`, `!`, or `?`, zero filler phrases like 'establishes a core invariant' or 'es un concepto fundamental')",
    "   - `## Example` (ONE real, topic-specific runnable fenced code block — NEVER generic `checkTopic()`/`verifyConcept()` placeholders — plus 1–2 sentences explaining why it works)",
    "   - `## Expected Output` (exact verified output in a ```text block — NEVER 'Verified execution...')",
    "   - `## Common Pitfall` (one concrete, realistic mistake and how to avoid it)",
    "2. **2–6 Strictly Scoped Progressive Exercises per Atom (at least 2 DISTINCT modes, D1 → D2 → D3):**",
    "   - Store under `Ejercicios/<mode>/ej_<mode>_<atom_id>_<n>.md` with **mandatory YAML frontmatter**: `type: exercise`, `learning_system: atomic`, `id`, `atom_id`, `phase_id`, `order`, **`title` (descriptive action-oriented human title — NEVER `ex01`, `ex02`, `ex_gold_implement`, or `Aplicar y explicar:`)**, `mode`, `discipline`, `difficulty: 1|2|3`, `assistance: nohelp`, `topic`.",
    "   - Match `topic_type` (`theoretical` → concept skills only: `pg_true_false`, `pg_classify`, `pg_compare`, `pg_quiz`, `explain`, `find_error`; `procedural` → code/execution skills: `trace`, `cloze`, `implement`, `debug`, `test`, `commands`, `project_structure`, `query`; `mixed` → 1–2 concept skills first, then code skills).",
    "   - Mastery ladder: (1) D1 recognition/trace check, (2) D1 guided implementation/cloze mirroring the example with fresh domain values, (3) D2 independent applied task, (4) D2 behavioural pitfall/debug check, (5–6) D3 edge-case/mastery boss.",
    "   - **Zero scope leakage:** NEVER use functions, operators, lists, or control flow not taught in this Atom or its listed prerequisites.",
    "   - **Clear, congruent instructions (no ambiguous placeholders):** Every `## Statement` must map 1-to-1 to its `## Rubric`. Whenever an exercise uses `input()` or variables, include a concrete **Sample Input → Sample Output** block (and explicitly state to print variable values without quotes, never literal `<placeholder>` text).",
    "   - **Strict structural diversity (NO cloned templates):** NEVER reuse the same script skeleton or output layout across the Worked Example and exercises with just renamed strings/variables. Each exercise must use a distinct automation scenario, output shape, and code structure.",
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

export interface AtomicAutoGeneratedExercise {
  title: string;
  mode: string;
  difficulty: number;
  statement: string;
  hints: string[];
  solution: string;
  rubric: string[];
}

export interface AtomicAutoGeneratedPayload {
  concept: string;
  exampleCode: string;
  exampleOutput: string;
  exampleExplanation: string;
  pitfall: string;
  exercises: AtomicAutoGeneratedExercise[];
}

const ALLOWED_ATOMIC_MODES = new Set([
  "implement",
  "trace",
  "debug",
  "cloze",
  "pg_quiz",
  "pg_true_false",
  "pg_classify",
  "pg_compare",
  "explain",
  "find_error",
  "commands",
  "project_structure",
  "test",
  "review",
  "query",
]);

/**
 * Builds system + user chat messages for in-app automated Atomic Learning generation.
 * Returns strict JSON so Nottece can validate and scaffold files deterministically under `<Space>/_atomic/`.
 */
export function buildAtomicAutoMessages(
  target: AtomicTopicPromptTarget,
  skills?: { atomicSkill?: string; atomicPracticeSkill?: string },
): Array<{ role: "system" | "user"; content: string }> {
  const lang = target.language || "python";
  const prereqs = target.prerequisites?.length ? target.prerequisites.join(", ") : "None (entry atom)";
  const skillHints: string[] = [];
  if (skills?.atomicSkill?.trim()) {
    skillHints.push(`Vault atomic_skill excerpt:\n${skills.atomicSkill.trim().slice(0, 1400)}`);
  }
  if (skills?.atomicPracticeSkill?.trim()) {
    skillHints.push(`Vault atomic_practice_skill excerpt:\n${skills.atomicPracticeSkill.trim().slice(0, 1400)}`);
  }

  const system = [
    "You are NoteVault's Atomic Learning curriculum author.",
    "Write 100% in English. Produce ONE self-contained micro-concept lesson + 4 to 6 strictly scoped progressive practice exercises (D1 -> D2 -> D3).",
    "Rules:",
    "1. One Atom = One Micro-Concept (concept <= 120 words, plain English, zero untaught syntax or functions).",
    "2. Worked example must be ONE short runnable code block with exact expected output and a 1-2 sentence explanation.",
    "3. Zero scope leakage: NEVER use functions, operators, collections, or control flow not taught in this Atom or its listed prerequisites.",
    "4. Match topic type: theoretical topics use concept skills only (pg_true_false, pg_classify, pg_compare, pg_quiz, explain, find_error); procedural topics use trace/cloze/implement/debug/test/commands/query; mixed topics start with 1-2 concept checks then code.",
    "5. Produce 4 to 6 progressive exercises (D1 recognition/trace -> D1 guided implement/cloze -> D2 applied automation task -> D2 behavioural pitfall/debug -> D3 edge-case boss) with 2 to 4 unambiguous binary rubric items each for 100/100 grading.",
    "6. NO HIDDEN RUBRIC REQUIREMENTS: Every exercise statement MUST include a short '**What your answer must include:**' (or '**Requirements:**') bullet list that tells the learner EVERY concept, output, or mechanism the rubric checks — without spoiling the answer or True/False verdict.",
    "7. CLEAR, CONGRUENT INSTRUCTIONS: Each numbered step in the statement must match the rubric 1-to-1. For interactive (`input()`) or variable-based exercises, NEVER rely on bare `<placeholder>` tokens alone — always include a concrete **Sample Input** and **Sample Output** block and note explicitly that variables are printed unquoted (not as literal `<name>` text).",
    "8. STRICT STRUCTURAL DIVERSITY (NO CLONED TEMPLATES): NEVER reuse the same script skeleton, line layout, or 'banner + 2 key-value lines + blank line + footer' template across the Worked Example and exercises with swapped variable names or strings. Every exercise must have a genuinely different automation domain, output shape, and code structure.",
    "9. Reply with ONLY ONE valid JSON object (no markdown fences, no commentary before or after).",
    ...skillHints,
  ].join("\n\n");

  const user = [
    target.isCapstone
      ? `Generate an INTEGRATIVE PHASE CAPSTONE Atomic lesson and 4 to 6 synthesis exercises that combine ALL topics taught in this phase (never introduce untaught future topics):`
      : `Generate the Atomic Learning lesson and exercises for:`,
    `- Area: ${target.area}`,
    `- Phase ${String(target.phaseOrder).padStart(2, "0")}: ${target.phaseTitle}`,
    `- Atom Title: ${target.title}`,
    `- Language / Discipline: ${lang}`,
    `- ${target.isCapstone ? "Topics to Combine (combine ALL of these across the exercises)" : "Allowed Prerequisites"}: ${prereqs}`,
    "",
    "Return ONLY one valid JSON object with this exact shape:",
    "{",
    '  "concept": "Short <=120-word explanation of this single micro-concept in English.",',
    `  "exampleCode": "Short runnable ${lang} code snippet (plain code, no markdown fences).",`,
    '  "exampleOutput": "Exact terminal/output produced by exampleCode.",',
    '  "exampleExplanation": "1-2 sentences explaining why exampleCode produces exampleOutput.",',
    '  "pitfall": "One realistic beginner mistake for this concept and how to avoid it.",',
    '  "exercises": [',
    "    {",
    '      "title": "Concrete exercise title",',
    '      "mode": "trace | implement | debug | cloze | pg_quiz | pg_true_false",',
    '      "difficulty": 1,',
    '      "statement": "Clear self-contained task statement in English.",',
    '      "hints": ["Hint 1 without giving away the full answer", "Hint 2"],',
    '      "solution": "Model solution (fenced code block or exact expected output).",',
    '      "rubric": ["Binary verifiable check 1", "Binary verifiable check 2", "Binary verifiable check 3"]',
    "    }",
    "  ]",
    "}",
  ].join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

export function buildAtomicAutoFixMessage(error: string): string {
  return [
    `Your previous JSON reply failed validation: ${error}`,
    "Return ONLY ONE corrected, valid JSON object matching the exact schema, with non-empty concept, exampleCode, exampleExplanation, and 2 to 3 exercises (each having title, statement, solution, and at least 2 rubric items). No markdown fences or extra prose.",
  ].join("\n\n");
}

function cleanWebPastedJson(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\\\r?\n/g, "\n");
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) return trimmed;
  const outerFence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = (outerFence ? outerFence[1]! : trimmed).trim();
  const first = candidate.indexOf("{");
  const last = candidate.lastIndexOf("}");
  if (first >= 0 && last > first) return candidate.slice(first, last + 1);
  return candidate;
}

export interface ErrorRemediationTarget {
  atomTitle: string;
  atomFolder: string;
  area: string;
  language: string;
  branchOrder: number;
  errors: Array<{
    id: string;
    category: string;
    description: string;
    repeatCount: number;
    anchor?: string;
  }>;
}

/**
 * Builds system + user chat messages to generate a targeted error-remediation sub-branch
 * (e.g. 1.1, 1.2) that cures the learner's recorded mistakes using NEW exercises
 * instead of repeating the original failed exercise.
 */
export function buildErrorRemediationMessages(
  target: ErrorRemediationTarget,
): Array<{ role: "system" | "user"; content: string }> {
  const lang = target.language || "python";
  const errLines = target.errors
    .map(
      (e, idx) =>
        `${idx + 1}. [${e.category}${e.repeatCount > 1 ? ` · repeated x${e.repeatCount}` : ""}${e.anchor ? ` · anchor: ${e.anchor}` : ""}] ${e.description}`,
    )
    .join("\n");

  const system = [
    "You are NoteVault's Atomic Error Remediation Coach.",
    "Write 100% in English. Your job is to create a focused remediation sub-branch (e.g., 1.1) that permanently cures the learner's recorded mistake(s).",
    "Rules:",
    "1. NEVER repeat the original failed exercise wording or values. Design 2 brand-new, concrete micro-exercises (D1 diagnostic + D2 applied automation task) with genuinely DIFFERENT structures, layouts, and scenarios so the learner cannot copy-paste one template into the other.",
    "2. Zero scope leakage: ONLY use syntax and concepts already taught in this Atom or earlier.",
    "3. NO HIDDEN RUBRIC REQUIREMENTS: every exercise statement MUST explicitly state what the answer must produce or explain (without spoiling the answer).",
    "4. Prefer deterministic fixed-output code/trace exercises (with exact expected ```text output blocks) when possible so NoteVault can grade them locally in <200ms.",
    "5. Reply with ONLY ONE valid JSON object (no markdown fences, no commentary before or after).",
  ].join("\n\n");

  const user = [
    `Generate a targeted error-remediation sub-branch (R${String(target.branchOrder).padStart(2, "0")}) for:`,
    `- Area: ${target.area}`,
    `- Parent Atom: ${target.atomTitle}`,
    `- Language: ${lang}`,
    "",
    "Recorded errors to cure (design NEW exercises specifically targeting these mistakes):",
    errLines || "1. [conceptual] General mastery reinforcement for this concept.",
    "",
    "Return ONLY one valid JSON object with this exact shape:",
    "{",
    '  "title": "Short targeted drill title (3-6 words, e.g. Fix print() Separator Spacing)",',
    '  "concept": "Short <=100-word clarification laser-focused on the exact rule that caused the error.",',
    `  "exampleCode": "Short runnable ${lang} contrast example showing the right way vs the trap.",`,
    '  "exampleOutput": "Exact terminal output produced by exampleCode.",',
    '  "exampleExplanation": "1-2 sentences explaining why the output looks like this.",',
    '  "pitfall": "The exact mistake being cured and a 1-line mental check to avoid repeating it.",',
    '  "exercises": [',
    "    {",
    '      "title": "New targeted drill title",',
    '      "mode": "implement | trace | debug | cloze | pg_true_false",',
    '      "difficulty": 1,',
    '      "statement": "Clear self-contained task statement in English with exact expected output or requirements.",',
    '      "hints": ["Hint 1", "Hint 2"],',
    '      "solution": "Model solution (fenced code block or exact expected output).",',
    '      "rubric": ["Binary verifiable check 1", "Binary verifiable check 2"]',
    "    }",
    "  ]",
    "}",
  ].join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/**
 * Single copy-pasteable prompt for Web AI (ChatGPT, Claude, Gemini) or local Agent Handoff
 * to generate an error-remediation sub-branch (1.1, 1.2).
 */
export function buildErrorRemediationPrompt(
  target: ErrorRemediationTarget,
  mode: "web" | "agent",
): string {
  const [sys, usr] = buildErrorRemediationMessages(target);
  const remCode = `R${String(target.branchOrder).padStart(2, "0")}`;
  const subFolder = `${target.atomFolder}/_remediation/${remCode} - <ShortSlug>`;
  if (mode === "agent") {
    const agentSys = sys!.content.replace(
      /7\. Reply with ONLY ONE valid JSON object.*$/m,
      "7. Create the files directly in the vault using your file tools (do NOT reply with raw JSON).",
    );
    const footer = [
      "---",
      "AGENT HANDOFF INSTRUCTIONS (OVERRIDE: DO NOT OUTPUT RAW JSON):",
      `Create the remediation sub-branch directly on disk inside "${subFolder}" with:`,
      "1. `atom.md` (with `source_error_ids` in frontmatter listing: " +
        JSON.stringify(target.errors.map((e) => e.id)) +
        ")",
      `2. Short UNIQUE exercise IDs including the parent atom tag (never reuse bare \`ej_trc_r01_1\` across different atoms) under \`Ejercicios/<mode>/ej_<short>_<atom>_r${String(target.branchOrder).padStart(2, "0")}_<n>.md\`.`,
      "3. Keep the folder slug short (<=15 chars, or just `" + remCode + "`) so every full Windows path stays well under 235 characters.",
    ].join("\n");
    return `${agentSys}\n\n${usr!.content}\n\n${footer}`;
  }
  const footer = [
    "---",
    "WEB AI INSTRUCTIONS:",
    "Return ONLY the single JSON object above (no prose before or after) so I can paste it directly into Nottece to create my error-practice sub-path.",
  ].join("\n");

  return `${sys!.content}\n\n${usr!.content}\n\n${footer}`;
}

export interface PurpleMasteryTarget {
  atomTitle: string;
  atomFolder: string;
  area: string;
  phaseTitle: string;
  language: string;
  chapterTopics: string[];
}

/**
 * Builds messages to generate a Level-2 Purple Mastery challenge (`<AtomFolder>/_mastery/`):
 * contextual group exercises applying THIS Atom's concept combined with earlier concepts from
 * the same chapter/phase in a realistic scenario.
 */
export function buildPurpleMasteryMessages(
  target: PurpleMasteryTarget,
): Array<{ role: "system" | "user"; content: string }> {
  const lang = target.language || "python";
  const chapterList = target.chapterTopics.length
    ? target.chapterTopics.map((t, i) => `${i + 1}. ${t}`).join("\n")
    : `1. ${target.atomTitle}`;

  const system = [
    "You are NoteVault's Purple Mastery (Level 2) Challenge Author.",
    "Write 100% in English. Produce a contextual, applied mastery challenge for ONE Atom that integrates it with the earlier concepts taught in the SAME chapter/phase.",
    "Rules:",
    "1. Keep the spotlight on the target Atom's concept, while applying it inside realistic multi-step automation scenarios alongside earlier concepts from this chapter.",
    "2. Zero future scope leakage: ONLY use concepts listed in the chapter topics below.",
    "3. Produce 2 to 3 challenging D2/D3 exercises (prefer fixed-output code/debug/trace with explicit ```text expected output blocks for instant local grading, plus 1 applied synthesis challenge).",
    "4. STRICT STRUCTURAL DIVERSITY (NO CLONED TEMPLATES): NEVER reuse the same script skeleton, line pattern, or 'banner + 2 key-value lines + blank line + footer' template across the Worked Example and exercises! Every exercise MUST have a genuinely different automation domain, output shape, and code structure (for example: one exercise traces variable rebinding across pipeline stages, another debugs a real logic/quoting/ordering bug in a multi-line CSV or webhook log, another builds an interactive CLI confirmation or audit script with a different layout).",
    "5. NO HIDDEN RUBRIC REQUIREMENTS: every statement must explicitly list what the answer must produce or explain.",
    "6. CLEAR, CONGRUENT INSTRUCTIONS: Every numbered requirement in the statement must align 1-to-1 with the rubric. When an exercise uses `input()` or variables, always include a concrete **Sample Input** and **Sample Output** pair (and explicitly state to print variable values without quotes, never literal `<placeholder>` strings).",
    "7. Reply with ONLY ONE valid JSON object (no markdown fences, no prose before or after).",
  ].join("\n\n");

  const user = [
    `Generate the Level-2 Purple Mastery challenge for:`,
    `- Area: ${target.area}`,
    `- Chapter / Phase: ${target.phaseTitle}`,
    `- Spotlight Concept (Atom): ${target.atomTitle}`,
    `- Language: ${lang}`,
    "",
    "Chapter concepts available to combine in context:",
    chapterList,
    "",
    "Return ONLY one valid JSON object with this exact shape:",
    "{",
    `  "title": "Purple Mastery: ${target.atomTitle}",`,
    '  "concept": "Short <=100-word synthesis explaining how this concept combines with the rest of the chapter in real automation scripts.",',
    `  "exampleCode": "Short runnable ${lang} contextual example combining this concept with chapter concepts.",`,
    '  "exampleOutput": "Exact terminal output produced by exampleCode.",',
    '  "exampleExplanation": "1-2 sentences explaining how the pieces work together.",',
    '  "pitfall": "One realistic integration mistake when combining these concepts in context.",',
    '  "exercises": [',
    "    {",
    '      "title": "Contextual applied challenge title",',
    '      "mode": "implement | debug | trace | cloze",',
    '      "difficulty": 2,',
    '      "statement": "Clear realistic automation task with exact expected output or explicit requirements.",',
    '      "hints": ["Hint 1", "Hint 2"],',
    '      "solution": "Model solution.",',
    '      "rubric": ["Binary check 1", "Binary check 2", "Binary check 3"]',
    "    }",
    "  ]",
    "}",
  ].join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

export function buildPurpleMasteryPrompt(
  target: PurpleMasteryTarget,
  mode: "web" | "agent",
): string {
  const [sys, usr] = buildPurpleMasteryMessages(target);
  if (mode === "agent") {
    const agentSys = sys!.content.replace(
      /7\. Reply with ONLY ONE valid JSON object.*$/m,
      "7. Create the files directly in the vault using your file tools (do NOT reply with raw JSON).",
    );
    const footer = [
      "---",
      "AGENT HANDOFF INSTRUCTIONS (OVERRIDE: DO NOT OUTPUT RAW JSON):",
      `Create the Level-2 Purple Mastery challenge directly on disk inside "${target.atomFolder}/_mastery/" with \`atom.md\` and short UNIQUE exercise IDs including the parent atom tag (e.g. \`ej_trc_a02_m_1.md\`, never reusing generic \`ej_trc_m_1\` across different atoms) under \`Ejercicios/<mode>/\` so every full Windows path stays under 235 characters.`,
    ].join("\n");
    return `${agentSys}\n\n${usr!.content}\n\n${footer}`;
  }
  const footer = [
    "---",
    "WEB AI INSTRUCTIONS:",
    "Return ONLY the single JSON object above (no prose before or after) so I can paste it directly into Nottece to unlock Purple Mastery.",
  ].join("\n");
  return `${sys!.content}\n\n${usr!.content}\n\n${footer}`;
}

function extractPrimaryCodeBlock(text: string): string {
  const m = text.match(/```(?:python|py|javascript|js|typescript|ts|sql|bash|sh|json)?\s*\r?\n([\s\S]*?)```/i);
  return m ? m[1]! : text;
}

/**
 * Produces a normalized line-by-line structural skeleton of a code snippet by replacing
 * string literals, numbers, and non-keyword identifiers with placeholders.
 * Returns "" for short (< 4 non-empty lines) snippets so tiny single-line beginner drills
 * (like a 1-line `print()`) are never false-positived.
 */
function structuralCodeSkeleton(raw: string): string {
  const code = extractPrimaryCodeBlock(raw);
  const lines = code
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter(Boolean);
  if (lines.length < 4) return "";
  const KEEP = new Set([
    "print", "input", "len", "int", "str", "float", "bool", "list", "dict", "set", "tuple",
    "if", "elif", "else", "for", "while", "def", "return", "class", "import", "from", "as",
    "try", "except", "finally", "with", "in", "not", "and", "or", "is", "None", "True", "False",
    "const", "let", "var", "function", "async", "await", "SELECT", "FROM", "WHERE",
  ]);
  return lines
    .map((line) =>
      line
        .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '"S"')
        .replace(/\b\d+(?:\.\d+)?\b/g, "0")
        .replace(/\b[A-Za-z_][A-Za-z0-9_]*\b/g, (id) => (KEEP.has(id) ? id : "V"))
        .replace(/\s+/g, " ")
        .trim(),
    )
    .join("\n");
}

export function parseAtomicAutoReply(
  raw: string,
  minExercises = 2,
): { ok: true; data: AtomicAutoGeneratedPayload & { title?: string } } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(raw));
  } catch {
    try {
      parsed = JSON.parse(extractJsonObject(cleanWebPastedJson(raw)));
    } catch {
      try {
        const mdUnescaped = cleanWebPastedJson(raw)
          .replace(/\\\\"/g, '\\"')
          .replace(/\\\\n/g, "\\n")
          .replace(/\\\\t/g, "\\t");
        parsed = JSON.parse(extractJsonObject(mdUnescaped));
      } catch (e) {
        return { ok: false, error: `Invalid JSON: ${(e as Error).message}` };
      }
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Root value must be a JSON object." };
  }
  const obj = parsed as Record<string, unknown>;
  const customTitle = String(obj["title"] ?? "").trim();
  const concept = String(obj["concept"] ?? "").trim();
  const exampleCode = String(obj["exampleCode"] ?? "").trim();
  const exampleOutput = String(obj["exampleOutput"] ?? "").trim() || "(no output)";
  const exampleExplanation = String(obj["exampleExplanation"] ?? "").trim();
  const pitfall = String(obj["pitfall"] ?? "").trim();

  if (!concept) return { ok: false, error: "Missing non-empty 'concept'." };
  if (!exampleCode) return { ok: false, error: "Missing non-empty 'exampleCode'." };
  if (!exampleExplanation) return { ok: false, error: "Missing non-empty 'exampleExplanation'." };

  const rawExercises = obj["exercises"];
  if (!Array.isArray(rawExercises) || rawExercises.length < minExercises) {
    return { ok: false, error: `Expected an 'exercises' array with at least ${minExercises} exercise(s).` };
  }

  const exercises: AtomicAutoGeneratedExercise[] = [];
  for (let i = 0; i < Math.min(6, rawExercises.length); i++) {
    const item = rawExercises[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, error: `Exercise #${i + 1} must be an object.` };
    }
    const ex = item as Record<string, unknown>;
    const title = String(ex["title"] ?? "").trim();
    const rawMode = String(ex["mode"] ?? "implement").trim().toLowerCase();
    const mode = ALLOWED_ATOMIC_MODES.has(rawMode) ? rawMode : "implement";
    const difficulty = Math.max(1, Math.min(3, Math.trunc(Number(ex["difficulty"]) || 1)));
    const statement = String(ex["statement"] ?? "").trim();
    const solution = String(ex["solution"] ?? "").trim();
    const hints = Array.isArray(ex["hints"])
      ? ex["hints"].map((h) => String(h ?? "").trim()).filter(Boolean)
      : [];
    const rubric = Array.isArray(ex["rubric"])
      ? ex["rubric"].map((r) => String(r ?? "").trim()).filter(Boolean)
      : [];

    if (!title) return { ok: false, error: `Exercise #${i + 1} is missing 'title'.` };
    if (!statement) return { ok: false, error: `Exercise #${i + 1} is missing 'statement'.` };
    if (!solution) return { ok: false, error: `Exercise #${i + 1} is missing 'solution'.` };
    if (rubric.length < 2) {
      return { ok: false, error: `Exercise #${i + 1} needs at least 2 rubric items.` };
    }
    exercises.push({ title, mode, difficulty, statement, hints, solution, rubric });
  }

  // Deterministic anti-clone guard: reject duplicate exercise titles or cloned multi-line code templates
  const seenTitles = new Set<string>();
  const seenSkeletons = new Map<string, string>();
  const exampleSkel = structuralCodeSkeleton(exampleCode);
  if (exampleSkel) seenSkeletons.set(exampleSkel, "Worked Example");

  for (let i = 0; i < exercises.length; i++) {
    const ex = exercises[i]!;
    const titleKey = ex.title.toLowerCase().replace(/\s+/g, " ").trim();
    if (seenTitles.has(titleKey)) {
      return {
        ok: false,
        error: `Exercise #${i + 1} duplicates the title "${ex.title}". Give every exercise a distinct scenario and title.`,
      };
    }
    seenTitles.add(titleKey);

    // For trace exercises, the code lives in statement; for code exercises, check solution.
    const codeSource = ex.mode === "trace" ? ex.statement : ex.solution;
    const skel = structuralCodeSkeleton(codeSource);
    if (skel) {
      const prior = seenSkeletons.get(skel);
      if (prior) {
        return {
          ok: false,
          error: `Exercise #${i + 1} ("${ex.title}") clones the exact same code structure as ${prior}. Redesign it with a genuinely different automation scenario, layout, and code structure.`,
        };
      }
      seenSkeletons.set(skel, `Exercise #${i + 1} ("${ex.title}")`);
    }
  }

  return {
    ok: true,
    data: {
      ...(customTitle ? { title: customTitle } : {}),
      concept,
      exampleCode,
      exampleOutput,
      exampleExplanation,
      pitfall,
      exercises,
    },
  };
}
