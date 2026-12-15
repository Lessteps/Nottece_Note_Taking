/**
 * Grading prompt for the AI judge and parsing of its JSON reply.
 * Ported from notevault_app/core/practice/grading.py.
 */

import { DISCIPLINES, disciplineFor, skill_of } from "./disciplineCatalog";
import { isEnglishSubject } from "./domain";
import { ExerciseNote } from "./exerciseNote";
import { MODES } from "./modes";

export const ERROR_CATEGORIES = [
  "conceptual",
  "logical",
  "procedural",
  "calculation",
  "syntax",
  "implementation",
  "grammar",
  "vocabulary",
  "listening",
  "reading",
  "pronunciation",
] as const;

export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];

export const MAX_RECENT_ERRORS = 15;

export const JSON_CONTRACT = `{
  "score": 0,
  "verdict": "correct | partial | incorrect",
  "rubric": [true, false, true, true, false],
  "errors": [
    {"category": "one of: ${ERROR_CATEGORIES.join(", ")}",
     "anchor": "exact anchor text from the list, or \\"\\"",
     "description": "English, <= 12 words, direct",
     "evidence": "short quote from the answer",
     "fix": "English, <= 12 words, exact fix"}
  ],
  "feedback": "English, 1 short sentence (<= 22 words). Do not repeat details already in errors.",
  "next_step": "English, 1 short concrete action (<= 16 words)",
  "example": "short corrected snippet (1-2 lines max)"
}`;

const _VERDICTS: Record<string, string> = {
  correct: "correct",
  correcto: "correct",
  correcta: "correct",
  partial: "partial",
  "partially correct": "partial",
  parcial: "partial",
  incorrect: "incorrect",
  incorrecto: "incorrect",
  incorrecta: "incorrect",
  wrong: "incorrect",
};

const _TRUE_WORDS = new Set(["true", "yes", "si", "sí", "1", "x", "ok"]);
const _FENCED_JSON_RE = /```(?:json)?\s*\n([\s\S]*?)```/gi;

export interface GradeError {
  category: string;
  anchor: string;
  description: string;
  evidence: string;
  fix: string;
}

export interface GradeResult {
  score: number;
  verdict: string;
  rubric: boolean[];
  errors: GradeError[];
  feedback: string;
  next_step: string;
  example: string;
  /** True when the score was recalculated from the rubric because the judge's one was missing or incoherent. */
  autoScored?: boolean;
  raw?: string;
}

export type GradeParseErrorCode = "no-json" | "contract-echo" | "invalid";

export class GradeParseError extends Error {
  code: GradeParseErrorCode;

  constructor(message: string, code: GradeParseErrorCode = "no-json") {
    super(message);
    this.name = "GradeParseError";
    this.code = code;
  }
}

function _section(title: str, body: string): string {
  return `## ${title}\n${body.trim() || "(none)"}`;
}

type str = string;

function _systemMessage(ex: ExerciseNote): string {
  // The maths fallbacks (solve, math_general) are for maths only: an English exercise that lacks its mode or
  // discipline is an error to report, never something to grade as a maths problem.
  const english = isEnglishSubject(ex.subject);
  if (english && !MODES[ex.mode]) throw new Error(`Modo de práctica desconocido para inglés: «${ex.mode}».`);
  const mode = MODES[ex.mode] || MODES["solve"]!;
  const discipline = DISCIPLINES[ex.discipline] || (english ? disciplineFor({ subject: "english", mode: ex.mode }) : DISCIPLINES["math_general"]!);
  const skill = skill_of(discipline, ex.skill);

  const lines = [
    "You are NoteVault's practice judge: a demanding but kind teacher. You never execute " +
      "code, SQL or commands; you read them and reason about their behaviour, as a teacher " +
      "would on paper.",
    "",
    `Subject: ${ex.subject}. Discipline: ${discipline.id} (${discipline.title}).`,
    `Cognitive act (mode '${mode.id}'): ${mode.act}`,
    `What to check for this act: ${mode.judge_focus}`,
    `Exercise framing rules: ${discipline.framing}`,
  ];

  if (skill) {
    lines.push(`Target skill ${skill.code}: ${skill.title}.`);
    lines.push(
      'Known failure modes (anchors) for this skill; when an error matches one, copy its text exactly into the error\'s "anchor" field:',
    );
    for (const a of skill.anchors) {
      lines.push(`- ${a}`);
    }
  }

  if (ex.frontmatter.learning_system === "atomic") {
    lines.push(
      "ATOMIC LEARNING MODE (strict 100/100 mastery gate): This exercise belongs to a single-concept Atomic Learning unit. " +
        "Award 100 ONLY when EVERY rubric criterion is clearly true with exact output/behaviour. " +
        "If any criterion fails, score strictly below 100, name the exact blocking concept in English, and record structured errors so NoteVault logs them in the learner's error tracker.",
    );
  }
  if (ex.frontmatter.chapter) {
    lines.push(`Current chapter (mandatory focus): ${ex.frontmatter.chapter}`);
  }
  if (ex.level) {
    lines.push(
      `Target CEFR level: ${ex.level}. Judge accuracy and range against that level; do not penalize the absence of structures above it.`,
    );
  }

  lines.push(
    "",
    "Grading rules:",
    "- Score 0-100. Mark each rubric item true only when the answer clearly satisfies it.",
    "- The JSON schema at the end is an example, not a grade: never copy its placeholder texts or values.",
    `- Classify every real error with one category of: ${ERROR_CATEGORIES.join(", ")}.`,
    "- Be ultra-concise: keep feedback to 1 short sentence (<= 22 words), error descriptions/fixes to <= 12 words each, and NEVER repeat the same explanation across errors, feedback, and next_step.",
    '- Write "feedback", "next_step", "description" and "fix" in English.',
    '- Never reveal the full solution unless the verdict is "correct". Otherwise name ' +
      'the concept that blocks the learner and ask one guiding question in "next_step".',
    '- Always include a short corrected "example" when there is an error.',
    "- If the learner repeats one of their recent errors, say so in the feedback.",
    "",
    "Reply with ONLY one JSON object, no prose before or after it, with this shape:",
    JSON_CONTRACT,
  );

  return lines.join("\n");
}

function _formatError(err: Record<string, any>): string {
  const parts = [`[x${err.repeat_count || 1}] ${err.category || ""}`];
  if (err.anchor) {
    parts.push(`anchor: "${err.anchor}"`);
  }
  const text = err.description_en || err.explanation || err.wrong_answer || "";
  return "- " + parts.join(" · ") + (text ? ` — ${text}` : "");
}

export function buildGradingMessages(
  ex: ExerciseNote,
  answer: string,
  hintsUsedOrOptions?:
    | number
    | {
        hints_used?: number;
        seconds?: number;
        solution_seen?: boolean;
        recent_errors?: Record<string, any>[];
      },
  seconds = 0,
  solutionSeen = false,
  recentErrors: Record<string, any>[] = [],
): Array<{ role: string; content: string }> {
  let hintsUsed = 0;
  let sec = seconds;
  let seen = solutionSeen;
  let errors = recentErrors;

  if (typeof hintsUsedOrOptions === "object" && hintsUsedOrOptions !== null) {
    hintsUsed = hintsUsedOrOptions.hints_used ?? 0;
    sec = hintsUsedOrOptions.seconds ?? 0;
    seen = hintsUsedOrOptions.solution_seen ?? false;
    errors = hintsUsedOrOptions.recent_errors ?? [];
  } else if (typeof hintsUsedOrOptions === "number") {
    hintsUsed = hintsUsedOrOptions;
  }

  let code = "";
  if (ex.code) {
    code = `\`\`\`${ex.code_lang}\n${ex.code}\n\`\`\``;
  }
  const rubric = ex.rubric.map((item, i) => `${i + 1}. ${item}`).join("\n");
  const typical = ex.typical_errors.map(([cat, text]) => `- ${cat || "general"}: ${text}`).join("\n");
  const recent = errors
    .slice(0, MAX_RECENT_ERRORS)
    .map(_formatError)
    .join("\n");

  const totalSecs = Math.max(0, Math.trunc(sec));
  const minutes = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;

  const parts = [
    `# Exercise: ${ex.title} (${ex.note_id})`,
    _section("Statement", ex.statement),
    code ? _section("Given code", code) : "",
    _section(`Rubric (${ex.rubric.length} items, return one boolean per item in order)`, rubric),
    _section("Model solution (for the judge only, do not reveal unless correct)", ex.solution),
    _section("Typical errors (for the judge only)", typical),
    ex.mastery_signal ? _section("Mastery signal (for the judge only)", ex.mastery_signal) : "",
    _section("Learner's recent unresolved errors in this subject", recent),
    _section("Learner's answer", answer),
    _section(
      "Context",
      `Hints used: ${hintsUsed} of ${ex.hints.length}. ` +
        `Time spent: ${minutes} min ${secs} s. ` +
        `Model solution seen before answering: ${seen ? "yes" : "no"}.`,
    ),
  ];

  return [
    { role: "system", content: _systemMessage(ex) },
    { role: "user", content: parts.filter(Boolean).join("\n\n") },
  ];
}
export const build_grading_messages = buildGradingMessages;

const CONTRACT_PLACEHOLDERS = [
  "Spanish, 2-5 sentences, teacher voice",
  "Spanish, one concrete action",
  "short corrected snippet (code, SQL, command, formula or sentence)",
  "English, one sentence",
  "English, how to fix it",
  "short quote from the answer",
  "exact anchor text from the list",
];

/** True when the object is the JSON example embedded in the grading prompt, not a real grade. */
function _looksLikeContract(data: Record<string, any>): boolean {
  if (String(data.verdict ?? "").includes("|")) return true;

  const texts: string[] = [data.feedback, data.next_step, data.example].map((v) => String(v ?? ""));
  const rawErrors = Array.isArray(data.errors) ? data.errors : [];
  for (const item of rawErrors) {
    if (item && typeof item === "object") {
      const err = item as Record<string, any>;
      for (const key of ["category", "anchor", "description", "evidence", "fix"]) {
        texts.push(String(err[key] ?? ""));
      }
    } else {
      texts.push(String(item ?? ""));
    }
  }

  const joined = texts.join("\n").toLowerCase();
  if (CONTRACT_PLACEHOLDERS.some((p) => joined.includes(p.toLowerCase()))) return true;
  return rawErrors.some(
    (item) => item && typeof item === "object" && String((item as Record<string, any>).category ?? "").trim().toLowerCase().startsWith("one of:"),
  );
}

function _looksLikeGrade(data: Record<string, any>): boolean {
  return "score" in data || "verdict" in data || "feedback" in data || "next_step" in data || Array.isArray(data.rubric);
}

/**
 * Sanitize text copied from web AI chat interfaces (Markdown hard line-break backslashes `\\\n`
 * and HTML entities like `&#x20;`, `&quot;`, `&amp;`, `&nbsp;`) so JSON.parse succeeds cleanly.
 */
function _cleanWebPastedText(text: string): string {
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

/**
 * Second-stage cleanup for Markdown-escaped web copies (e.g. ChatGPT/Gemini rich copy)
 * where `\"` inside JSON strings becomes `\\"` and prematurely closes the string.
 */
function _unescapeMarkdownWebJson(text: string): string {
  return _cleanWebPastedText(text)
    .replace(/\\\\"/g, '\\"')
    .replace(/\\\\n/g, "\\n")
    .replace(/\\\\t/g, "\\t");
}

/** Every JSON object in the reply, in the order it appears (whole text, fences, then balanced braces). */
function _jsonObjects(text: string): Record<string, any>[] {
  const found: Record<string, any>[] = [];
  const seen = new Set<string>();

  const add = (raw: string): void => {
    const candidate = raw.trim();
    if (!candidate || seen.has(candidate)) return;
    seen.add(candidate);
    try {
      const data = JSON.parse(candidate);
      if (typeof data === "object" && data !== null && !Array.isArray(data)) found.push(data);
    } catch {
      // not a complete object
    }
  };

  const scan = (src: string): void => {
    add(src);

    let match: RegExpExecArray | null;
    const fenceRe = new RegExp(_FENCED_JSON_RE.source, "gi");
    while ((match = fenceRe.exec(src)) !== null) {
      add(match[1] ?? "");
    }

    // Scan for balanced braces {...}, ignoring braces inside strings.
    for (let i = 0; i < src.length; i++) {
      if (src[i] !== "{") continue;
      let depth = 0;
      let inString = false;
      let escape = false;
      for (let j = i; j < src.length; j++) {
        const c = src[j]!;
        if (escape) {
          escape = false;
          continue;
        }
        if (c === "\\") {
          escape = true;
          continue;
        }
        if (c === '"') {
          inString = !inString;
          continue;
        }
        if (!inString) {
          if (c === "{") depth++;
          else if (c === "}") {
            depth--;
            if (depth === 0) {
              add(src.slice(i, j + 1));
              break;
            }
          }
        }
      }
    }
  };

  scan(text);
  const cleaned = _cleanWebPastedText(text);
  if (cleaned !== text) scan(cleaned);
  if (found.length === 0) {
    const unescaped = _unescapeMarkdownWebJson(text);
    if (unescaped !== cleaned && unescaped !== text) scan(unescaped);
  }

  return found;
}

/**
 * The last object that looks like a grade and is not the schema example. A reply may quote the
 * prompt (with the example JSON) before writing the real correction, so the first object is not enough.
 */
function _pickGradeObject(objects: Record<string, any>[]): Record<string, any> | null {
  if (!objects.length) return null;
  const gradeLike = objects.filter(_looksLikeGrade);
  const pool = gradeLike.length ? gradeLike : objects;
  for (let i = pool.length - 1; i >= 0; i--) {
    if (!_looksLikeContract(pool[i]!)) return pool[i]!;
  }
  return pool[pool.length - 1]!;
}

function _asBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value > 0;
  return _TRUE_WORDS.has(String(value ?? "").trim().toLowerCase());
}

/** A real numeric score, or null when the judge did not give one. */
function _asScore(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return Math.max(0, Math.min(100, Math.round(value)));
  }
  if (typeof value === "string" && value.trim() !== "") {
    const m = /-?\d+(?:\.\d+)?/.exec(value);
    if (m) {
      const n = Math.round(parseFloat(m[0]!));
      if (Number.isFinite(n)) return Math.max(0, Math.min(100, n));
    }
  }
  return null;
}

function _verdict(value: unknown, score: number): string {
  const v = _VERDICTS[String(value ?? "").trim().toLowerCase()];
  if (v) return v;
  return score >= 90 ? "correct" : score >= 40 ? "partial" : "incorrect";
}

function _gradeError(item: unknown): GradeError | null {
  let obj: Record<string, any>;
  if (typeof item === "string") {
    obj = { description: item };
  } else if (typeof item === "object" && item !== null) {
    obj = item as Record<string, any>;
  } else {
    return null;
  }
  const category = String(obj.category || "").trim().toLowerCase();
  const validCat = (ERROR_CATEGORIES as readonly string[]).includes(category)
    ? category
    : "conceptual";
  return {
    category: validCat,
    anchor: String(obj.anchor || "").trim(),
    description: String(obj.description || "").trim(),
    evidence: String(obj.evidence || "").trim(),
    fix: String(obj.fix || "").trim(),
  };
}

export function parseGradeReply(text: string, rubricLen: number): GradeResult {
  const objects = _jsonObjects(text || "");
  if (!objects.length) {
    throw new GradeParseError(
      "No se encontró un objeto JSON con la corrección en la respuesta de la IA.",
      "no-json",
    );
  }
  const data = _pickGradeObject(objects)!;
  if (_looksLikeContract(data)) {
    throw new GradeParseError(
      "La respuesta contiene la plantilla de corrección, no una corrección real. " +
        "Copia la respuesta completa del asistente (el objeto JSON con tu nota) y vuelve a intentarlo.",
      "contract-echo",
    );
  }

  const expected = Math.max(0, rubricLen);
  const rawRubric = Array.isArray(data.rubric) ? data.rubric : null;
  if (!rawRubric && expected > 0) {
    throw new GradeParseError(
      "La corrección no incluye la rúbrica: no se puede verificar ni calcular la nota.",
      "invalid",
    );
  }
  let rubric = (rawRubric ?? []).map(_asBool);
  while (rubric.length < expected) {
    rubric.push(false);
  }
  rubric = rubric.slice(0, expected);

  let score = _asScore(data.score);
  let autoScored = false;
  // The rubric is the checklist the judge itself filled in: when its score is missing or clearly
  // contradicts that checklist, the score is calculated from the rubric instead of trusting it.
  if (expected > 0 && (rawRubric?.length ?? 0) >= expected) {
    const implied = Math.round((100 * rubric.filter(Boolean).length) / expected);
    if (score === null || Math.abs(score - implied) > 30) {
      score = implied;
      autoScored = true;
    }
  }
  if (score === null) {
    throw new GradeParseError("La corrección no incluye una nota válida (score).", "invalid");
  }

  const rawErrors = Array.isArray(data.errors) ? data.errors : [];
  const errors: GradeError[] = rawErrors.map(_gradeError).filter((e): e is GradeError => e !== null);

  return {
    score,
    verdict: autoScored ? _verdict(undefined, score) : _verdict(data.verdict, score),
    rubric,
    errors,
    feedback: String(data.feedback || "").trim(),
    next_step: String(data.next_step || "").trim(),
    example: String(data.example || "").trim(),
    autoScored,
    raw: text || "",
  };
}
export const parse_grade_reply = parseGradeReply;

/** One retry is worth it when the judge echoed the prompt or broke the JSON contract. */
export function isRetryableGradeError(error: unknown): boolean {
  return error instanceof GradeParseError;
}

export const GRADE_RETRY_INSTRUCTION =
  "Tu respuesta anterior no era una corrección válida: repetía la plantilla o le faltaban datos. " +
  "Devuelve SOLO el objeto JSON con la corrección real: una nota numérica de 0 a 100, un booleano " +
  "por cada ítem de la rúbrica y los textos reales, sin copiar los marcadores del ejemplo.";

export function qualityFrom(
  result: GradeResult,
  hintsUsed: number,
  solutionSeen: boolean,
): number {
  const score = result.score;
  let quality =
    score >= 90
      ? 5
      : score >= 75
        ? 4
        : score >= 60
          ? 3
          : score >= 40
            ? 2
            : score >= 20
              ? 1
              : 0;
  if (hintsUsed >= 2) {
    quality -= 1;
  }
  if (solutionSeen) {
    quality = Math.min(quality, 2);
  }
  return Math.max(0, quality);
}
export const quality_from = qualityFrom;
