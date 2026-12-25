/**
 * Atomic Learning API module (`atomic_*`).
 * Cleanly separated from Note/Canvas folders: lives under `<Space>/_atomic/<Area>/<Phase>/<Atom>/`.
 * Deterministic scanning, scaffolding, 100/100 phase gating, and integration with NoteVault's
 * PracticeAttemptStore and StudyErrorManager (zero AI calls here; AI is invoked only via practice_grade).
 */

import * as crypto from "node:crypto";
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
/**
 * The vault's `.git` may arrive through a folder sync, so its hooks and fsmonitor are not ours to run:
 * an app-made commit or push runs with both turned off.
 */
const NO_REPO_COMMANDS = ["-c", `core.hooksPath=${os.devNull}`, "-c", "core.fsmonitor=false"];
const gitIn = (args: string[], cwd: string) => execFileAsync("git", [...NO_REPO_COMMANDS, ...args], { cwd });
import { withAiSignal } from "../../core/aiAbort.js";
import { AIConfig } from "../../core/aiClient.js";
import { ApiError } from "../../core/errors.js";
import { parseFrontmatter } from "../../core/frontmatter.js";
import { markOwnWrite } from "../../core/ownWrites.js";
import { PracticeAttemptStore } from "../../core/practice/attempts.js";
import { evictExerciseIndexPrefix } from "../../core/practice/exerciseIndex.js";
import { addPractice, daysUntil, isoDate, newReview } from "../../core/practice/reviewSchedule.js";
import { readSkillTemplates } from "../../core/practice/skillTemplates.js";
import { StudyErrorManager } from "../../core/studyErrorManager.js";
import { computeAtomicGates, type ExerciseAttemptStats } from "../../core/atomic/atomicGate.js";
import { computeAtomicGamification, type GamificationAttemptSample } from "../../core/atomic/atomicGamification.js";
import { buildPortfolioSetupPrompt, exportAtomicPortfolio } from "../../core/atomic/portfolioExport.js";
import { parseAtomMarkdown, parseOrderPrefix, stripOrderPrefix } from "../../core/atomic/atomicParser.js";
import {
  buildAtomMarkdown,
  buildAtomicExerciseMarkdown,
  compactMasteryNoteId,
  compactRemediationNoteId,
  formatAtomFolder,
  formatPhaseFolder,
  formatRemediationFolder,
  sanitizeFolderSegment,
  slugId,
} from "../../core/atomic/atomicScaffold.js";
import type {
  AtomicAreaTrack,
  AtomicAttemptEntry,
  AtomicAutoEngineStatus,
  AtomicAutoJob,
  AtomicErrorSummary,
  AtomicScanResult,
  AtomicUnit,
  RawAtomicExercise,
  RawAtomicPhase,
  RawAtomicUnit,
} from "../../core/atomic/atomicTypes.js";
import {
  atomicTargetPaths,
  buildAtomicAutoFixMessage,
  buildAtomicAutoMessages,
  buildErrorRemediationMessages,
  buildPurpleMasteryMessages,
  parseAtomicAutoReply,
  type AtomicTopicPromptTarget,
  type ErrorRemediationTarget,
} from "../../lib/atomicPrompt.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";
import { invalidateVaultCaches } from "../vaultInvalidate.js";
import { askStructured } from "../../core/aiStructured.js";

export const ATOMIC_ROOT_DIR = "_atomic";
const MAX_ATOMIC_AUTO_BATCH = 50;
const MAX_ATOMIC_AUTO_CONSECUTIVE_FAILURES = 3;

export interface AtomicAutoHooks {
  ask?: (
    cfg: AIConfig,
    messages: Array<{ role: string; content: string }>,
    accept: (reply: string) => boolean,
  ) => Promise<string>;
  aiConfig?: () => AIConfig;
}

function listSubdirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

function collectExercises(app: AppState, atomAbs: string): RawAtomicExercise[] {
  const exRoot = path.join(atomAbs, "Ejercicios");
  if (!fs.existsSync(exRoot)) return [];
  const out: RawAtomicExercise[] = [];

  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".") || e.name.startsWith("intento-")) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(full);
        continue;
      }
      if (!e.name.endsWith(".md") || e.name.toLowerCase() === "readme.md") continue;
      try {
        const raw = fs.readFileSync(full, "utf-8");
        const [fm] = parseFrontmatter(raw);
        const rel = app.rel(full).replace(/\\/g, "/");
        const stem = e.name.replace(/\.md$/i, "");
        const noteId = String(fm["id"] ?? stem).trim() || stem;
        const title = String(fm["title"] ?? stem).trim() || stem;
        const mode = String(fm["mode"] ?? path.basename(path.dirname(full)) ?? "implement").trim();
        const discipline = String(fm["discipline"] ?? "python").trim();
        const difficulty = Number(fm["difficulty"] ?? 1) || 1;
        out.push({ rel, noteId, title, mode, discipline, difficulty });
      } catch {
        // skip unreadable exercise file
      }
    }
  };

  walk(exRoot);
  return out.sort((a, b) => a.difficulty - b.difficulty || a.rel.localeCompare(b.rel));
}

const PORTFOLIO_EXPORT_PATHS = ["data", "solutions", "index.html", "README.md", ".nojekyll"];

function isPathInside(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel !== "" && rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel);
}

function realPathInsideAncestor(root: string, candidate: string): boolean {
  try {
    let probe = path.resolve(candidate);
    for (;;) {
      try {
        fs.lstatSync(probe);
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") return false;
        const parent = path.dirname(probe);
        if (parent === probe) return false;
        probe = parent;
      }
    }
    const realRoot = fs.realpathSync(root);
    const realProbe = fs.realpathSync(probe);
    return realProbe === realRoot || isPathInside(realRoot, realProbe);
  } catch {
    return false;
  }
}

function safeSpaceSegment(raw?: string): string {
  const input = raw === undefined ? "" : String(raw).trim();
  if (!input) return "Programación";
  if (input.includes("/") || input.includes("\\") || input.includes("..") || input.startsWith(".")) {
    throw new ApiError("Invalid space name.");
  }
  const cleaned = sanitizeFolderSegment(input);
  if (!cleaned) {
    throw new ApiError("Invalid space name.");
  }
  return cleaned;
}

function collectSpaces(root: string, requestedSpace?: string): string[] {
  if (requestedSpace?.trim()) return [safeSpaceSegment(requestedSpace)];
  const dirs = listSubdirs(root);
  const withAtomic = dirs.filter((d) => fs.existsSync(path.join(root, d, ATOMIC_ROOT_DIR)));
  return withAtomic.length ? withAtomic : ["Programación"];
}

function writeAtomicFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  markOwnWrite(filePath);
  fs.writeFileSync(filePath, content, "utf-8");
}

export interface CreatePhasePayload {
  space?: string;
  area: string;
  title: string;
  order?: number;
}

export interface CreateAtomPayload {
  space?: string;
  area: string;
  phaseFolder: string;
  title: string;
  order?: number;
  language?: string;
  concept?: string;
  exampleCode?: string;
  exampleOutput?: string;
  exampleExplanation?: string;
  pitfall?: string;
  prerequisites?: string[];
  starterExercise?: {
    title: string;
    mode?: string;
    discipline?: string;
    difficulty?: number;
    statement: string;
    hints?: string[];
    solution: string;
    rubric: string[];
  };
}

export interface AddAtomicExercisePayload {
  atomFolder: string;
  title: string;
  mode?: string;
  discipline?: string;
  difficulty?: number;
  statement: string;
  hints?: string[];
  solution: string;
  rubric: string[];
}

function atomicEngineStatus(cfg: AIConfig): AtomicAutoEngineStatus {
  if (cfg.is_bridge) {
    return {
      ready: false,
      reason:
        "In-app AI is in Bridge mode (no direct API). Configure an API key, Claude Code, or local model in Settings for one-click generation, or use Copy Prompt.",
      label: "",
    };
  }
  if (cfg.info.needs_key && !cfg.api_key) {
    return {
      ready: false,
      reason: `Missing API key for ${cfg.info.label} in AI Settings. Add your key for one-click generation, or use Copy Prompt.`,
      label: "",
    };
  }
  return {
    ready: true,
    reason: "",
    label: `${cfg.info.label}${cfg.model ? ` · ${cfg.model}` : ""}`,
  };
}

export function atomicApi(app: AppState, hooks: AtomicAutoHooks = {}) {
  const autoJobs = new Map<string, { job: AtomicAutoJob; ctl: AbortController }>();
  let autoRunning = false;
  const ask = hooks.ask ?? askStructured;
  const aiCfg = (): AIConfig => (hooks.aiConfig ? hooks.aiConfig() : AIConfig.fromDict(AppConfig.get_ai_config()));

  const skillsOf = (space: string): { atomicSkill?: string; atomicPracticeSkill?: string } => {
    try {
      const all = readSkillTemplates(app.root, space);
      return {
        atomicSkill: all.find((s) => s.title === "atomic_skill")?.content,
        atomicPracticeSkill: all.find((s) => s.title === "atomic_practice_skill")?.content,
      };
    } catch {
      return {};
    }
  };

  async function writeGeneratedAtom(
    target: AtomicTopicPromptTarget,
    cfg: AIConfig,
    signal: AbortSignal,
    say: (line: string) => void,
  ): Promise<{ created: boolean; folder: string }> {
    const paths = atomicTargetPaths(target);
    const atomAbs = app.resolve(paths.atomFolder, { mustExist: false });
    const atomFileAbs = path.join(atomAbs, "atom.md");
    if (fs.existsSync(atomFileAbs)) {
      return { created: false, folder: paths.atomFolder };
    }

    const skills = skillsOf(target.space || "Programación");
    const msgs = buildAtomicAutoMessages(target, skills);
    const accept = (reply: string): boolean => parseAtomicAutoReply(reply).ok;

    let reply = await withAiSignal(signal, () => ask(cfg, msgs, accept));
    let parsed = parseAtomicAutoReply(reply);

    if (!parsed.ok && !signal.aborted) {
      say(`  ↻ Retrying "${target.title}": ${parsed.error}`);
      const fixMsgs = [
        ...msgs,
        { role: "assistant" as const, content: reply },
        { role: "user" as const, content: buildAtomicAutoFixMessage(parsed.error) },
      ];
      reply = await withAiSignal(signal, () => ask(cfg, fixMsgs, accept));
      parsed = parseAtomicAutoReply(reply);
    }

    if (!parsed.ok) {
      throw new Error(parsed.error);
    }

    const lang = target.language || "python";
    const md = buildAtomMarkdown({
      atomId: paths.atomId,
      phaseId: paths.phaseId,
      order: target.atomOrder,
      title: target.title,
      area: target.area,
      language: lang,
      prerequisites: target.prerequisites ?? [],
      concept: parsed.data.concept,
      exampleCode: parsed.data.exampleCode,
      exampleOutput: parsed.data.exampleOutput,
      exampleExplanation: parsed.data.exampleExplanation,
      pitfall: parsed.data.pitfall,
    });
    writeAtomicFile(atomFileAbs, md);

    const modeCounters = new Map<string, number>();
    for (const ex of parsed.data.exercises) {
      const mode = sanitizeFolderSegment(ex.mode || "implement") || "implement";
      const idx = (modeCounters.get(mode) ?? 0) + 1;
      modeCounters.set(mode, idx);
      const noteId = `ej_${mode}_${slugId(paths.atomId)}_${idx}`;
      const exAbs = path.join(atomAbs, "Ejercicios", mode, `${noteId}.md`);
      const exMd = buildAtomicExerciseMarkdown({
        noteId,
        title: ex.title,
        mode,
        discipline: lang,
        difficulty: ex.difficulty,
        atomId: paths.atomId,
        phaseId: paths.phaseId,
        topicLabel: target.title,
        statement: ex.statement,
        hints: ex.hints,
        solution: ex.solution,
        rubric: ex.rubric,
      });
      writeAtomicFile(exAbs, exMd);
    }

    evictExerciseIndexPrefix(atomAbs);
    invalidateVaultCaches(app.root);
    return { created: true, folder: paths.atomFolder };
  }

  async function runAutoJob(job: AtomicAutoJob, targets: AtomicTopicPromptTarget[], signal: AbortSignal): Promise<void> {
    const say = (line: string): void => void job.log.push(line);
    const cfg = aiCfg();
    let streak = 0;

    for (const target of targets) {
      if (signal.aborted) {
        job.cancelled = true;
        say("Cancelled. Any already-generated topics were kept.");
        break;
      }
      job.current = target.title;
      const paths = atomicTargetPaths(target);
      let atomAbs: string;
      try {
        atomAbs = app.resolve(paths.atomFolder, { mustExist: false });
      } catch (e) {
        const reason = (e as Error).message.slice(0, 240);
        job.failed.push({ title: target.title, reason });
        say(`✗ "${target.title}": ${reason}`);
        job.finished += 1;
        continue;
      }
      const existedBefore = fs.existsSync(path.join(atomAbs, "atom.md"));

      if (existedBefore) {
        job.skipped += 1;
        job.finished += 1;
        say(`Skipped "${target.title}" (already generated).`);
        continue;
      }

      say(`Generating "${target.title}"...`);
      try {
        const res = await writeGeneratedAtom(target, cfg, signal, say);
        if (res.created) {
          job.created.push(res.folder);
          say(`✓ Generated "${target.title}"`);
        } else {
          job.skipped += 1;
        }
        streak = 0;
      } catch (e) {
        // Roll back partial folder only if we created it for this run
        if (!existedBefore) {
          try {
            fs.rmSync(atomAbs, { recursive: true, force: true });
          } catch {
            // already absent
          }
        }
        if (signal.aborted) {
          job.cancelled = true;
          break;
        }
        const reason = (e as Error).message.slice(0, 240);
        job.failed.push({ title: target.title, reason });
        say(`✗ "${target.title}": ${reason}`);
        if (++streak >= MAX_ATOMIC_AUTO_CONSECUTIVE_FAILURES) {
          job.error = `Stopped after ${MAX_ATOMIC_AUTO_CONSECUTIVE_FAILURES} consecutive failures: ${reason}`;
          say(`✗ ${job.error}`);
          break;
        }
      }
      job.finished += 1;
    }
    job.current = "";
  }

  const apiObj = {
    atomic_scan(opts: { space?: string } = {}): AtomicScanResult {
      const attemptStore = new PracticeAttemptStore(app.root);
      const errManager = new StudyErrorManager(app.root);

      // Load unresolved errors from .notevault/estudio/errores/
      const rawErrors = errManager.errors(undefined, undefined, true);
      const unresolvedErrors: AtomicErrorSummary[] = [];
      const errorsByNoteId = new Map<string, number>();

      for (const err of rawErrors) {
        if (err.resolved) continue;
        const src = String(err.source_note || "").replace(/\\/g, "/");
        const stem = src ? path.posix.basename(src, ".md") : "";
        const noteId = String(err.note_id || stem);
        if (noteId) errorsByNoteId.set(noteId, (errorsByNoteId.get(noteId) ?? 0) + 1);
        unresolvedErrors.push({
          id: err.id,
          subject: err.subject,
          category: err.category,
          anchor: err.anchor || "",
          description: err.description_en || err.explanation || err.wrong_answer || "",
          repeatCount: err.repeat_count || 1,
          exerciseNoteId: noteId,
          lastSeen: err.occurred_at || "",
        });
      }

      const spaces = collectSpaces(app.root, opts.space);
      const areas: AtomicAreaTrack[] = [];
      const allAttemptSamples: GamificationAttemptSample[] = [];

      for (const space of spaces) {
        const atomicBase = app.resolve(`${safeSpaceSegment(space)}/${ATOMIC_ROOT_DIR}`, { mustExist: false });
        if (!fs.existsSync(atomicBase)) continue;

        for (const areaName of listSubdirs(atomicBase)) {
          const areaAbs = path.join(atomicBase, areaName);
          const rawPhases: RawAtomicPhase[] = [];
          const statsByNoteId = new Map<string, ExerciseAttemptStats>();

          const phaseDirs = listSubdirs(areaAbs);
          phaseDirs.forEach((phaseName, pIdx) => {
            const phaseAbs = path.join(areaAbs, phaseName);
            const phaseOrder = parseOrderPrefix(phaseName, pIdx + 1);
            const phaseTitle = stripOrderPrefix(phaseName);
            const phaseId = slugId(`${areaName}-${phaseName}`);
            const phaseFolder = app.rel(phaseAbs).replace(/\\/g, "/");

            const rawAtoms: RawAtomicUnit[] = [];
            const atomDirs = listSubdirs(phaseAbs);
            atomDirs.forEach((atomName, aIdx) => {
              const atomAbs = path.join(phaseAbs, atomName);
              const atomFileAbs = path.join(atomAbs, "atom.md");
              if (!fs.existsSync(atomFileAbs)) return;

              const atomRaw = fs.readFileSync(atomFileAbs, "utf-8");
              const fallbackOrder = parseOrderPrefix(atomName, aIdx + 1);
              const parsed = parseAtomMarkdown(atomRaw, stripOrderPrefix(atomName), fallbackOrder);
              const exercises = collectExercises(app, atomAbs);

              const atomAttempts: AtomicAttemptEntry[] = [];
              let totalSeconds = 0;
              let passedAttempts = 0;
              let failedAttempts = 0;
              const chronologicalEvents: Array<{ at: string; date: string; skill: string; passed: boolean }> = [];

              for (const ex of exercises) {
                const record = attemptStore.load(ex.noteId);
                let bestScore: number | null = null;
                for (const att of record.attempts) {
                  const sc = Number(att.score);
                  const secs = Math.max(0, Number(att.seconds) || 0);
                  totalSeconds += secs;
                  const atStr = String(att.at || "");
                  const dayMatch = /^(\d{4}-\d{2}-\d{2})/.exec(atStr);
                  if (dayMatch) {
                    chronologicalEvents.push({
                      at: atStr,
                      date: dayMatch[1]!,
                      skill: ex.mode || "implement",
                      passed: Number.isFinite(sc) && sc >= 100,
                    });
                  }
                  allAttemptSamples.push({
                    at: atStr,
                    score: Number.isFinite(sc) ? sc : 0,
                    hintsUsed: Number(att.hints_used) || 0,
                    seconds: secs,
                  });
                  if (Number.isFinite(sc)) {
                    bestScore = bestScore === null ? sc : Math.max(bestScore, sc);
                    if (sc >= 100) passedAttempts += 1;
                    else failedAttempts += 1;
                  }
                  atomAttempts.push({
                    exerciseTitle: ex.title,
                    noteId: ex.noteId,
                    at: atStr,
                    score: Number.isFinite(sc) ? sc : 0,
                    verdict: String(att.verdict || ""),
                    seconds: secs,
                    errorsCount: Array.isArray(att.errors) ? att.errors.length : 0,
                  });
                }
                statsByNoteId.set(ex.noteId, { bestScore, attempts: record.attempts.length });
              }

              atomAttempts.sort((a, b) => b.at.localeCompare(a.at));

              // Compute topic-level spaced repetition review schedule (3, 7, 14, 30, 60, 120d ladder)
              let reviewInfo: RawAtomicUnit["review"] = null;
              const allExMasteredHere =
                exercises.length > 0 &&
                exercises.every((ex) => {
                  const st = statsByNoteId.get(ex.noteId);
                  return st?.bestScore !== null && (st?.bestScore ?? 0) >= 100;
                });
              if (allExMasteredHere && chronologicalEvents.length > 0) {
                chronologicalEvents.sort((a, b) => a.at.localeCompare(b.at));
                let rState = newReview(parsed.title, app.rel(atomAbs).replace(/\\/g, "/"), "programming");
                for (const ev of chronologicalEvents) {
                  rState = addPractice(rState, { date: ev.date, skill: ev.skill, passed: ev.passed });
                }
                if (rState.next) {
                  const todayKey = isoDate(new Date());
                  const delta = daysUntil(rState.next, todayKey);
                  reviewInfo = {
                    status: delta <= 0 ? "overdue" : delta === 1 ? "due_soon" : "fresh",
                    nextReviewDate: rState.next,
                    daysUntilDue: delta,
                    level: rState.level,
                  };
                }
              }

              const atomRelFolder = app.rel(atomAbs).replace(/\\/g, "/");
              const exNoteIds = new Set(exercises.map((e) => e.noteId));

              // Scan error-remediation sub-branches under `<AtomFolder>/_remediation/R*`
              const remediations: AtomicUnit[] = [];
              const remRoot = path.join(atomAbs, "_remediation");
              if (fs.existsSync(remRoot)) {
                const remDirs = listSubdirs(remRoot);
                let prevRemMastered = true;
                remDirs.forEach((remName, rIdx) => {
                  const remAbs = path.join(remRoot, remName);
                  const remFileAbs = path.join(remAbs, "atom.md");
                  if (!fs.existsSync(remFileAbs)) return;
                  const remRaw = fs.readFileSync(remFileAbs, "utf-8");
                  const remOrder = parseOrderPrefix(remName, rIdx + 1);
                  const remParsed = parseAtomMarkdown(remRaw, stripOrderPrefix(remName), remOrder);
                  const remExercises = collectExercises(app, remAbs);

                  const remExStatuses = remExercises.map((rex) => {
                    const rec = attemptStore.load(rex.noteId);
                    let bestScore: number | null = null;
                    for (const att of rec.attempts) {
                      const sc = Number(att.score);
                      if (Number.isFinite(sc)) bestScore = bestScore === null ? sc : Math.max(bestScore, sc);
                    }
                    const mastered = bestScore !== null && bestScore >= 100;
                    return {
                      ...rex,
                      bestScore,
                      mastered,
                      attempts: rec.attempts.length,
                      unresolvedErrors: errorsByNoteId.get(rex.noteId) ?? 0,
                    };
                  });
                  const remMasteredCount = remExStatuses.filter((x) => x.mastered).length;
                  const remAllMastered = remExStatuses.length > 0 && remMasteredCount === remExStatuses.length;
                  const remGate: AtomicUnit["gate"] = !prevRemMastered
                    ? "locked"
                    : remAllMastered
                      ? "mastered"
                      : "unlocked";
                  prevRemMastered = remAllMastered;

                  // Auto-resolve targeted StudyErrorManager errors once this remediation sub-branch hits 100/100
                  // AND immediately reflect the resolution in this same scan so the node turns Blue without a second reload!
                  if (remAllMastered && remParsed.sourceErrorIds?.length) {
                    const resolvedSet = new Set(remParsed.sourceErrorIds);
                    if (!AppConfig.get_mentor_testing_mode()) {
                      for (const errId of resolvedSet) {
                        try {
                          errManager.markResolved(errId, true);
                        } catch {
                          // ignore already resolved / missing
                        }
                      }
                    }
                    // Prune newly resolved errors from in-memory maps for this scan pass
                    for (let i = unresolvedErrors.length - 1; i >= 0; i -= 1) {
                      const er = unresolvedErrors[i]!;
                      if (resolvedSet.has(er.id)) {
                        const prevCnt = errorsByNoteId.get(er.exerciseNoteId) ?? 0;
                        if (prevCnt > 1) errorsByNoteId.set(er.exerciseNoteId, prevCnt - 1);
                        else errorsByNoteId.delete(er.exerciseNoteId);
                        unresolvedErrors.splice(i, 1);
                      }
                    }
                  }

                  remediations.push({
                    id: remParsed.id,
                    order: remParsed.order,
                    title: remParsed.title,
                    folder: app.rel(remAbs).replace(/\\/g, "/"),
                    atomFile: app.rel(remFileAbs).replace(/\\/g, "/"),
                    phaseId: remParsed.phaseId || phaseId,
                    area: remParsed.area || areaName,
                    space,
                    language: remParsed.language,
                    concept: remParsed.concept,
                    exampleCode: remParsed.exampleCode,
                    exampleLang: remParsed.exampleLang,
                    exampleOutput: remParsed.exampleOutput,
                    exampleExplanation: remParsed.exampleExplanation,
                    pitfall: remParsed.pitfall,
                    prerequisites: remParsed.prerequisites,
                    exercises: remExStatuses,
                    gate: remGate,
                    masteredCount: remMasteredCount,
                    totalExercises: remExStatuses.length,
                    unresolvedErrors: remExStatuses.reduce((a, x) => a + x.unresolvedErrors, 0),
                    isRemediation: true,
                    sourceErrorIds: remParsed.sourceErrorIds ?? [],
                    parentAtomFolder: atomRelFolder,
                  });
                });
              }

              const finalNodeErrors = unresolvedErrors.filter((er) => exNoteIds.has(er.exerciseNoteId));

              // Scan optional Level-2 Purple Mastery contextual challenge under `<AtomFolder>/_mastery/`
              let masteryUnit: AtomicUnit | null = null;
              let purpleMastered = false;
              const masteryAbs = path.join(atomAbs, "_mastery");
              const masteryFileAbs = path.join(masteryAbs, "atom.md");
              if (fs.existsSync(masteryFileAbs)) {
                const mRaw = fs.readFileSync(masteryFileAbs, "utf-8");
                const mParsed = parseAtomMarkdown(mRaw, `Purple Mastery: ${parsed.title}`, parsed.order);
                const mExercises = collectExercises(app, masteryAbs);
                const mExStatuses = mExercises.map((mex) => {
                  const rec = attemptStore.load(mex.noteId);
                  let bestScore: number | null = null;
                  for (const att of rec.attempts) {
                    const sc = Number(att.score);
                    if (Number.isFinite(sc)) bestScore = bestScore === null ? sc : Math.max(bestScore, sc);
                    allAttemptSamples.push({
                      at: String(att.at || ""),
                      score: Number.isFinite(sc) ? sc : 0,
                      hintsUsed: Number(att.hints_used) || 0,
                      seconds: Math.max(0, Number(att.seconds) || 0),
                    });
                  }
                  const mastered = bestScore !== null && bestScore >= 100;
                  return {
                    ...mex,
                    bestScore,
                    mastered,
                    attempts: rec.attempts.length,
                    unresolvedErrors: errorsByNoteId.get(mex.noteId) ?? 0,
                  };
                });
                const mMasteredCount = mExStatuses.filter((x) => x.mastered).length;
                const justCompletedPurple = mExStatuses.length > 0 && mMasteredCount === mExStatuses.length;
                // Permanent Purple Mastery: once achieved, stays true even if new extensive exercises are added later
                purpleMastered = Boolean(mParsed.purpleMasteredFlag || justCompletedPurple);
                if (justCompletedPurple && !mParsed.purpleMasteredFlag && !AppConfig.get_mentor_testing_mode()) {
                  try {
                    const updated = mRaw.replace(/^---\r?\n/, "---\npurple_mastered: true\n");
                    if (updated !== mRaw) writeAtomicFile(masteryFileAbs, updated);
                  } catch {
                    // ignore frontmatter persistence failure
                  }
                }
                masteryUnit = {
                  id: mParsed.id,
                  order: mParsed.order,
                  title: mParsed.title,
                  folder: app.rel(masteryAbs).replace(/\\/g, "/"),
                  atomFile: app.rel(masteryFileAbs).replace(/\\/g, "/"),
                  phaseId: mParsed.phaseId || phaseId,
                  area: mParsed.area || areaName,
                  space,
                  language: mParsed.language,
                  concept: mParsed.concept,
                  exampleCode: mParsed.exampleCode,
                  exampleLang: mParsed.exampleLang,
                  exampleOutput: mParsed.exampleOutput,
                  exampleExplanation: mParsed.exampleExplanation,
                  pitfall: mParsed.pitfall,
                  prerequisites: mParsed.prerequisites,
                  exercises: mExStatuses,
                  gate: purpleMastered ? "mastered" : "unlocked",
                  masteredCount: mMasteredCount,
                  totalExercises: mExStatuses.length,
                  unresolvedErrors: mExStatuses.reduce((a, x) => a + x.unresolvedErrors, 0),
                  isMasteryChallenge: true,
                  parentAtomFolder: atomRelFolder,
                };
              }

              rawAtoms.push({
                id: parsed.id,
                order: parsed.order,
                title: parsed.title,
                folder: atomRelFolder,
                atomFile: app.rel(atomFileAbs).replace(/\\/g, "/"),
                phaseId: parsed.phaseId || phaseId,
                area: parsed.area || areaName,
                space,
                language: parsed.language,
                concept: parsed.concept,
                exampleCode: parsed.exampleCode,
                exampleLang: parsed.exampleLang,
                exampleOutput: parsed.exampleOutput,
                exampleExplanation: parsed.exampleExplanation,
                pitfall: parsed.pitfall,
                prerequisites: parsed.prerequisites,
                exercises,
                totalSeconds,
                totalAttempts: atomAttempts.length,
                passedAttempts,
                failedAttempts,
                recentAttempts: atomAttempts.slice(0, 6),
                remediations,
                nodeErrors: finalNodeErrors,
                masteryUnit,
                purpleMastered,
                review: reviewInfo,
              });
            });

            rawPhases.push({
              id: phaseId,
              order: phaseOrder,
              title: phaseTitle,
              folder: phaseFolder,
              area: areaName,
              space,
              atoms: rawAtoms,
            });
          });

          const gatedPhases = computeAtomicGates(rawPhases, statsByNoteId, errorsByNoteId);
          const totalAtoms = gatedPhases.reduce((acc, p) => acc + p.totalAtoms, 0);
          const masteredAtoms = gatedPhases.reduce((acc, p) => acc + p.masteredAtoms, 0);
          const areaErrors = gatedPhases.reduce((acc, p) => acc + p.unresolvedErrors, 0);

          areas.push({
            space,
            area: areaName,
            phases: gatedPhases,
            totalAtoms,
            masteredAtoms,
            unresolvedErrors: areaErrors,
          });
        }
      }

      const gamification = computeAtomicGamification(areas, allAttemptSamples);
      return { areas, unresolvedErrors, gamification };
    },

    atomic_create_phase(payload: CreatePhasePayload): { folder: string; title: string; order: number } {
      const space = safeSpaceSegment(payload.space);
      const area = sanitizeFolderSegment(payload.area || "");
      const title = sanitizeFolderSegment(payload.title || "");
      if (!area || !title) throw new ApiError("Area and Phase title are required.");

      const areaAbs = app.resolve(`${space}/${ATOMIC_ROOT_DIR}/${area}`, { mustExist: false });
      fs.mkdirSync(areaAbs, { recursive: true });
      const existing = listSubdirs(areaAbs);
      const nextOrder =
        payload.order && payload.order > 0
          ? payload.order
          : existing.reduce((max, name, i) => Math.max(max, parseOrderPrefix(name, i + 1)), 0) + 1;

      const folderName = formatPhaseFolder(nextOrder, title);
      const phaseAbs = app.resolve(`${space}/${ATOMIC_ROOT_DIR}/${area}/${folderName}`, { mustExist: false });
      fs.mkdirSync(phaseAbs, { recursive: true });
      return { folder: app.rel(phaseAbs).replace(/\\/g, "/"), title, order: nextOrder };
    },

    atomic_create_atom(payload: CreateAtomPayload): { folder: string; atomFile: string; exerciseFile?: string; atomId: string } {
      const area = sanitizeFolderSegment(payload.area || "");
      const title = sanitizeFolderSegment(payload.title || "");
      if (!area || !title || !payload.phaseFolder) {
        throw new ApiError("Area, phaseFolder, and atom title are required.");
      }

      const phaseAbs = app.resolve(payload.phaseFolder);
      fs.mkdirSync(phaseAbs, { recursive: true });
      const existing = listSubdirs(phaseAbs);
      const nextOrder =
        payload.order && payload.order > 0
          ? payload.order
          : existing.reduce((max, name, i) => Math.max(max, parseOrderPrefix(name, i + 1)), 0) + 1;

      const folderName = formatAtomFolder(nextOrder, title);
      const atomAbs = path.join(phaseAbs, folderName);
      if (fs.existsSync(atomAbs)) {
        throw new ApiError(`Atomic topic already exists: ${folderName}`);
      }

      const phaseId = slugId(`${area}-${path.basename(phaseAbs)}`);
      const atomId = slugId(`${phaseId}-a${nextOrder}-${title}`);
      const atomFileAbs = path.join(atomAbs, "atom.md");
      const md = buildAtomMarkdown({
        atomId,
        phaseId,
        order: nextOrder,
        title,
        area,
        language: payload.language || "python",
        prerequisites: payload.prerequisites ?? [],
        concept: payload.concept || "",
        exampleCode: payload.exampleCode || "",
        exampleOutput: payload.exampleOutput || "",
        exampleExplanation: payload.exampleExplanation || "",
        pitfall: payload.pitfall || "",
      });
      writeAtomicFile(atomFileAbs, md);

      let exerciseFile: string | undefined;
      if (payload.starterExercise?.title && payload.starterExercise?.statement) {
        const mode = sanitizeFolderSegment(payload.starterExercise.mode || "implement") || "implement";
        const noteId = `ej_${mode}_${slugId(atomId)}_1`;
        const exAbs = path.join(atomAbs, "Ejercicios", mode, `${noteId}.md`);
        const exMd = buildAtomicExerciseMarkdown({
          noteId,
          title: payload.starterExercise.title,
          mode,
          discipline: payload.starterExercise.discipline || payload.language || "python",
          difficulty: payload.starterExercise.difficulty ?? 1,
          atomId,
          phaseId,
          topicLabel: title,
          statement: payload.starterExercise.statement,
          hints: payload.starterExercise.hints ?? [],
          solution: payload.starterExercise.solution || "",
          rubric: payload.starterExercise.rubric ?? [],
        });
        writeAtomicFile(exAbs, exMd);
        exerciseFile = app.rel(exAbs).replace(/\\/g, "/");
      }

      return {
        folder: app.rel(atomAbs).replace(/\\/g, "/"),
        atomFile: app.rel(atomFileAbs).replace(/\\/g, "/"),
        ...(exerciseFile ? { exerciseFile } : {}),
        atomId,
      };
    },

    atomic_add_exercise(payload: AddAtomicExercisePayload): { rel: string; noteId: string } {
      if (!payload.atomFolder || !payload.title || !payload.statement) {
        throw new ApiError("atomFolder, title, and statement are required.");
      }
      const atomAbs = app.resolve(payload.atomFolder);
      const atomFileAbs = path.join(atomAbs, "atom.md");
      if (!fs.existsSync(atomFileAbs)) {
        throw new ApiError(`Not a valid atomic folder (missing atom.md): ${payload.atomFolder}`);
      }
      const parsed = parseAtomMarkdown(fs.readFileSync(atomFileAbs, "utf-8"), path.basename(atomAbs));
      const mode = sanitizeFolderSegment(payload.mode || "implement") || "implement";
      const modeDir = path.join(atomAbs, "Ejercicios", mode);
      fs.mkdirSync(modeDir, { recursive: true });
      const count = fs.readdirSync(modeDir).filter((f) => f.endsWith(".md")).length + 1;
      const noteId = `ej_${mode}_${slugId(parsed.id)}_${count}`;
      const exAbs = path.join(modeDir, `${noteId}.md`);
      const exMd = buildAtomicExerciseMarkdown({
        noteId,
        title: payload.title,
        mode,
        discipline: payload.discipline || parsed.language || "python",
        difficulty: payload.difficulty ?? 1,
        atomId: parsed.id,
        phaseId: parsed.phaseId,
        topicLabel: parsed.title,
        statement: payload.statement,
        hints: payload.hints ?? [],
        solution: payload.solution || "",
        rubric: payload.rubric ?? [],
      });
      writeAtomicFile(exAbs, exMd);
      return { rel: app.rel(exAbs).replace(/\\/g, "/"), noteId };
    },

    /** Whether Nottece's configured in-app AI engine can generate Atomic topics directly. */
    atomic_auto_engine(): AtomicAutoEngineStatus {
      return atomicEngineStatus(aiCfg());
    },

    /** Start automated in-app generation for 1 or N missing Atomic topics. */
    atomic_auto_start(input: { targets: AtomicTopicPromptTarget[] }): { jobId: string; total: number } {
      const status = atomicEngineStatus(aiCfg());
      if (!status.ready) throw new ApiError(status.reason);
      if (autoRunning) throw new ApiError("An Atomic topic generation job is already running.");
      const rawTargets = Array.isArray(input?.targets) ? input.targets : [];
      const targets = rawTargets.filter((t) => t && String(t.title || "").trim() && String(t.area || "").trim());
      if (targets.length === 0) throw new ApiError("Select at least one missing topic to generate.");
      if (targets.length > MAX_ATOMIC_AUTO_BATCH) {
        throw new ApiError(`Too many topics at once (${targets.length}). Maximum per batch is ${MAX_ATOMIC_AUTO_BATCH}.`);
      }

      const job: AtomicAutoJob = {
        id: crypto.randomUUID(),
        total: targets.length,
        finished: 0,
        current: "",
        done: false,
        cancelled: false,
        error: "",
        log: [],
        created: [],
        failed: [],
        skipped: 0,
      };
      const ctl = new AbortController();
      autoJobs.set(job.id, { job, ctl });
      autoRunning = true;

      void runAutoJob(job, targets, ctl.signal)
        .catch((e) => {
          job.error = (e as Error).message;
          job.log.push(`✗ ${job.error}`);
        })
        .finally(() => {
          invalidateVaultCaches(app.root);
          job.done = true;
          autoRunning = false;
        });

      return { jobId: job.id, total: job.total };
    },

    atomic_auto_status(jobId: string): AtomicAutoJob {
      const entry = autoJobs.get(String(jobId));
      if (!entry) throw new ApiError("That Atomic generation job no longer exists.");
      return {
        ...entry.job,
        log: entry.job.log.slice(-200),
        created: [...entry.job.created],
        failed: [...entry.job.failed],
      };
    },

    /** The module is going away. */
    async _shutdown_atomic(): Promise<void> {
      for (const { job, ctl } of autoJobs.values()) if (!job.done) ctl.abort();
      for (let i = 0; autoRunning && i < 30; i++) await new Promise((ok) => setTimeout(ok, 100));
    },

    atomic_auto_cancel(jobId: string): { ok: boolean } {
      const entry = autoJobs.get(String(jobId));
      if (!entry) return { ok: false };
      entry.ctl.abort();
      return { ok: true };
    },

    /**
     * Create an error-remediation sub-branch (`<AtomFolder>/_remediation/R<NN> - <slug>/`)
     * either via In-App API (`via: "api"`) or by pasting a JSON response from Web AI (`via: "paste"`).
     */
    async atomic_remediation_create(input: {
      atomFolder: string;
      atomTitle: string;
      area: string;
      phaseId: string;
      language?: string;
      errorIds: string[];
      errors?: ErrorRemediationTarget["errors"];
      via: "api" | "paste";
      jsonText?: string;
    }): Promise<{ folder: string; title: string; order: number }> {
      const atomFolder = String(input?.atomFolder || "").trim();
      if (!atomFolder) throw new ApiError("Parent atom folder is required.");
      const atomAbs = app.resolve(atomFolder, { mustExist: true });

      const remRoot = path.join(atomAbs, "_remediation");
      if (!isPathInside(atomAbs, remRoot)) throw new ApiError("Invalid remediation folder.");
      fs.mkdirSync(remRoot, { recursive: true });
      const existing = listSubdirs(remRoot);
      const nextOrder =
        existing.reduce((max, name, idx) => Math.max(max, parseOrderPrefix(name, idx + 1)), 0) + 1;

      const lang = String(input.language || "python").trim() || "python";
      let rawReply = String(input.jsonText || "").trim();

      if (input.via === "api") {
        const cfg = aiCfg();
        const status = atomicEngineStatus(cfg);
        if (!status.ready) throw new ApiError(status.reason);
        const messages = buildErrorRemediationMessages({
          atomTitle: input.atomTitle,
          atomFolder,
          area: input.area,
          language: lang,
          branchOrder: nextOrder,
          errors: input.errors ?? [],
        });
        rawReply = await ask(cfg, messages, (reply) => parseAtomicAutoReply(reply, 1).ok);
      } else if (!rawReply) {
        throw new ApiError("Paste the JSON response from your Web AI first.");
      }

      const parsed = parseAtomicAutoReply(rawReply, 1);
      if (!parsed.ok) {
        throw new ApiError(`Could not parse error-practice JSON: ${parsed.error}`);
      }

      const title = parsed.data.title?.trim() || `Fix ${input.atomTitle} Errors`;
      const remFolderName = formatRemediationFolder(nextOrder, title);
      const remAbs = path.join(remRoot, remFolderName);
      const remAtomId = `${slugId(input.atomTitle)}-rem-${String(nextOrder).padStart(2, "0")}`;

      const md = buildAtomMarkdown({
        atomId: remAtomId,
        phaseId: input.phaseId || "remediation",
        order: nextOrder,
        title,
        area: input.area,
        language: lang,
        prerequisites: [],
        sourceErrorIds: input.errorIds ?? [],
        concept: parsed.data.concept,
        exampleCode: parsed.data.exampleCode,
        exampleOutput: parsed.data.exampleOutput,
        exampleExplanation: parsed.data.exampleExplanation,
        pitfall: parsed.data.pitfall,
      });
      writeAtomicFile(path.join(remAbs, "atom.md"), md);

      const modeCounters = new Map<string, number>();
      for (const ex of parsed.data.exercises) {
        const mode = sanitizeFolderSegment(ex.mode || "implement") || "implement";
        const idx = (modeCounters.get(mode) ?? 0) + 1;
        modeCounters.set(mode, idx);
        const noteId = compactRemediationNoteId(mode, nextOrder, idx, atomFolder);
        const exAbs = path.join(remAbs, "Ejercicios", mode, `${noteId}.md`);
        const exMd = buildAtomicExerciseMarkdown({
          noteId,
          title: ex.title,
          mode,
          discipline: lang,
          difficulty: ex.difficulty,
          atomId: remAtomId,
          phaseId: input.phaseId || "remediation",
          topicLabel: title,
          statement: ex.statement,
          hints: ex.hints,
          solution: ex.solution,
          rubric: ex.rubric,
        });
        writeAtomicFile(exAbs, exMd);
      }

      evictExerciseIndexPrefix(remAbs);
      invalidateVaultCaches(app.root);
      return {
        folder: app.rel(remAbs).replace(/\\/g, "/"),
        title,
        order: nextOrder,
      };
    },

    /**
     * Create a Level-2 Purple Mastery contextual challenge (`<AtomFolder>/_mastery/`)
     * via In-App API (`via: "api"`) or pasted Web AI JSON (`via: "paste"`).
     */
    async atomic_mastery_create(input: {
      atomFolder: string;
      atomTitle: string;
      area: string;
      phaseId: string;
      phaseTitle: string;
      language?: string;
      chapterTopics?: string[];
      via: "api" | "paste";
      jsonText?: string;
    }): Promise<{ folder: string; title: string }> {
      const atomFolder = String(input?.atomFolder || "").trim();
      if (!atomFolder) throw new ApiError("Parent atom folder is required.");
      const atomAbs = app.resolve(atomFolder, { mustExist: true });

      const lang = String(input.language || "python").trim() || "python";
      let rawReply = String(input.jsonText || "").trim();

      if (input.via === "api") {
        const cfg = aiCfg();
        const status = atomicEngineStatus(cfg);
        if (!status.ready) throw new ApiError(status.reason);
        const messages = buildPurpleMasteryMessages({
          atomTitle: input.atomTitle,
          atomFolder,
          area: input.area,
          phaseTitle: input.phaseTitle || "Current Chapter",
          language: lang,
          chapterTopics: input.chapterTopics ?? [input.atomTitle],
        });
        rawReply = await ask(cfg, messages, (reply) => parseAtomicAutoReply(reply, 1).ok);
      } else if (!rawReply) {
        throw new ApiError("Paste the JSON response from your Web AI first.");
      }

      const parsed = parseAtomicAutoReply(rawReply, 1);
      if (!parsed.ok) {
        throw new ApiError(`Could not parse Purple Mastery JSON: ${parsed.error}`);
      }

      const masteryAbs = path.join(atomAbs, "_mastery");
      const title = parsed.data.title?.trim() || `Purple Mastery: ${input.atomTitle}`;
      const mAtomId = `${slugId(input.atomTitle)}-purple-mastery`;

      const md = buildAtomMarkdown({
        atomId: mAtomId,
        phaseId: input.phaseId || "mastery",
        order: 1,
        title,
        area: input.area,
        language: lang,
        prerequisites: [],
        concept: parsed.data.concept,
        exampleCode: parsed.data.exampleCode,
        exampleOutput: parsed.data.exampleOutput,
        exampleExplanation: parsed.data.exampleExplanation,
        pitfall: parsed.data.pitfall,
      });
      writeAtomicFile(path.join(masteryAbs, "atom.md"), md);

      const modeCounters = new Map<string, number>();
      for (const ex of parsed.data.exercises) {
        const mode = sanitizeFolderSegment(ex.mode || "implement") || "implement";
        const idx = (modeCounters.get(mode) ?? 0) + 1;
        modeCounters.set(mode, idx);
        const noteId = compactMasteryNoteId(mode, idx, atomFolder);
        const exAbs = path.join(masteryAbs, "Ejercicios", mode, `${noteId}.md`);
        const exMd = buildAtomicExerciseMarkdown({
          noteId,
          title: ex.title,
          mode,
          discipline: lang,
          difficulty: ex.difficulty,
          atomId: mAtomId,
          phaseId: input.phaseId || "mastery",
          topicLabel: title,
          statement: ex.statement,
          hints: ex.hints,
          solution: ex.solution,
          rubric: ex.rubric,
        });
        writeAtomicFile(exAbs, exMd);
      }

      evictExerciseIndexPrefix(masteryAbs);
      invalidateVaultCaches(app.root);
      return {
        folder: app.rel(masteryAbs).replace(/\\/g, "/"),
        title,
      };
    },

    /**
     * Export verified Atomic Learning progress, code solutions, open explanations,
     * and a ready-to-host static `index.html` into `<vaultRoot>/_portfolio/` (or a
     * dedicated public repo folder) and optionally commit & push to GitHub asynchronously.
     */
    async atomic_portfolio_sync(
      input: { space?: string; push?: boolean; targetDir?: string; includeAreas?: string[] } = {},
    ): Promise<{
      ok: boolean;
      exportedFiles: number;
      portfolioPath: string;
      committed: boolean;
      pushed: boolean;
      message: string;
      setupPrompt: string;
    }> {
      const scan = apiObj.atomic_scan({ space: input?.space });
      const customTarget = input?.targetDir?.trim() || undefined;
      if (customTarget) {
        const absTarget = path.resolve(customTarget);
        const homeDir = path.resolve(os.homedir());
        if (path.dirname(absTarget) === absTarget || absTarget === homeDir) {
          throw new ApiError("Portfolio target directory cannot be the filesystem root or home directory.");
        }
        if (app.window !== null && app.window !== undefined) {
          const insideVault = realPathInsideAncestor(app.root, absTarget);
          const trusted = AppConfig.is_trusted_folder(absTarget, app.root);
          if (!insideVault && !trusted) {
            throw new ApiError("Portfolio target directory must be inside the vault or chosen via folder picker.");
          }
        }
      }
      const { portfolioDir, exportedFiles, snapshot } = exportAtomicPortfolio(app.root, scan, {
        ...(customTarget ? { targetDir: customTarget } : {}),
        ...(input?.includeAreas?.length ? { includeAreas: input.includeAreas } : {}),
      });
      const setupPrompt = buildPortfolioSetupPrompt(app.root, customTarget);
      let committed = false;
      let pushed = false;
      let message = `Exported ${exportedFiles} portfolio files (incl. index.html) to ${customTarget ? portfolioDir : "_portfolio/"} (${snapshot.summary.masteredAtoms} Atoms, ${snapshot.summary.totalMasteredExercises} mastered exercises).`;

      if (input?.push) {
        const gitCwd = customTarget ? portfolioDir : app.root;
        const addArgs = customTarget ? ["add", "--", ...PORTFOLIO_EXPORT_PATHS] : ["add", "--", "_portfolio"];
        const statusArgs = customTarget
          ? ["status", "--porcelain", "--", ...PORTFOLIO_EXPORT_PATHS]
          : ["status", "--porcelain", "--", "_portfolio"];
        try {
          await gitIn(addArgs, gitCwd);
          const { stdout } = await gitIn(statusArgs, gitCwd);
          if (stdout.trim()) {
            const msg = `chore(portfolio): sync progress (Lv ${snapshot.summary.level}, ${snapshot.summary.masteredAtoms} atoms, ${snapshot.summary.totalMasteredExercises} exercises)`;
            const commitArgs = customTarget
              ? ["commit", "-m", msg, "--", ...PORTFOLIO_EXPORT_PATHS]
              : ["commit", "-m", msg, "--", "_portfolio"];
            await gitIn(commitArgs, gitCwd);
            committed = true;
          }
          await gitIn(["push"], gitCwd);
          pushed = true;
          message = committed
            ? `Published ${exportedFiles} portfolio files and pushed to GitHub!`
            : "Portfolio is already up to date on GitHub.";
        } catch (e) {
          const errObj = e as { stderr?: Buffer | string; message?: string };
          const errMsg = String(errObj?.stderr || errObj?.message || e).trim().slice(0, 220);
          message = `Exported ${exportedFiles} files locally, but Git push failed: ${errMsg}`;
        }
      }

      return {
        ok: true,
        exportedFiles,
        portfolioPath: portfolioDir.replace(/\\/g, "/"),
        committed,
        pushed,
        message,
        setupPrompt,
      };
    },
  };
  return apiObj;
}
