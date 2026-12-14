/**
 * Atomic Learning API module (`atomic_*`).
 * Cleanly separated from Note/Canvas folders: lives under `<Space>/_atomic/<Area>/<Phase>/<Atom>/`.
 * Deterministic scanning, scaffolding, 100/100 phase gating, and integration with NoteVault's
 * PracticeAttemptStore and StudyErrorManager (zero AI calls here; AI is invoked only via practice_grade).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { ApiError } from "../../core/errors.js";
import { parseFrontmatter } from "../../core/frontmatter.js";
import { markOwnWrite } from "../../core/ownWrites.js";
import { PracticeAttemptStore } from "../../core/practice/attempts.js";
import { StudyErrorManager } from "../../core/studyErrorManager.js";
import { computeAtomicGates, type ExerciseAttemptStats } from "../../core/atomic/atomicGate.js";
import { parseAtomMarkdown, parseOrderPrefix, stripOrderPrefix } from "../../core/atomic/atomicParser.js";
import {
  buildAtomMarkdown,
  buildAtomicExerciseMarkdown,
  formatAtomFolder,
  formatPhaseFolder,
  sanitizeFolderSegment,
  slugId,
} from "../../core/atomic/atomicScaffold.js";
import type {
  AtomicAreaTrack,
  AtomicErrorSummary,
  AtomicScanResult,
  RawAtomicExercise,
  RawAtomicPhase,
  RawAtomicUnit,
} from "../../core/atomic/atomicTypes.js";
import type { AppState } from "../appState.js";

export const ATOMIC_ROOT_DIR = "_atomic";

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

function collectSpaces(root: string, requestedSpace?: string): string[] {
  if (requestedSpace?.trim()) return [requestedSpace.trim()];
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

export function atomicApi(app: AppState) {
  return {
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

      for (const space of spaces) {
        const atomicBase = path.join(app.root, space, ATOMIC_ROOT_DIR);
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

              for (const ex of exercises) {
                const record = attemptStore.load(ex.noteId);
                let bestScore: number | null = null;
                for (const att of record.attempts) {
                  const sc = Number(att.score);
                  if (Number.isFinite(sc)) {
                    bestScore = bestScore === null ? sc : Math.max(bestScore, sc);
                  }
                }
                statsByNoteId.set(ex.noteId, { bestScore, attempts: record.attempts.length });
              }

              rawAtoms.push({
                id: parsed.id,
                order: parsed.order,
                title: parsed.title,
                folder: app.rel(atomAbs).replace(/\\/g, "/"),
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

      return { areas, unresolvedErrors };
    },

    atomic_create_phase(payload: CreatePhasePayload): { folder: string; title: string; order: number } {
      const space = (payload.space || "Programación").trim();
      const area = sanitizeFolderSegment(payload.area || "");
      const title = sanitizeFolderSegment(payload.title || "");
      if (!area || !title) throw new ApiError("Area and Phase title are required.");

      const areaAbs = path.join(app.root, space, ATOMIC_ROOT_DIR, area);
      fs.mkdirSync(areaAbs, { recursive: true });
      const existing = listSubdirs(areaAbs);
      const nextOrder =
        payload.order && payload.order > 0
          ? payload.order
          : existing.reduce((max, name, i) => Math.max(max, parseOrderPrefix(name, i + 1)), 0) + 1;

      const folderName = formatPhaseFolder(nextOrder, title);
      const phaseAbs = path.join(areaAbs, folderName);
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
  };
}
