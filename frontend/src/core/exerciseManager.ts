/**
 * NoteVault Exercise Manager
 * Data layer for the Ejercicio module.
 * Ported from notevault_app/core/exercise_manager.py.
 *
 * Exercise definitions: {vault}/ejercicio/exercises.json
 * Daily logs:          {vault}/ejercicio/YYYY/MM/YYYY-MM-DD.json
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { parseIsoDate, todayIso, weekday } from "./dates";
import { writeText } from "./store";
import { LAYOUT, WEEKDAY_KEYS } from "./vaultFormat";
import { sanitizeSets, summarizeSets, type ExerciseSet } from "../lib/exerciseSets.js";

export interface ExerciseEntry {
  done: boolean;
  /** Best set, kept for readers that predate `sets`. */
  weight: number;
  reps: number;
  notes: string;
  /** Every set of the day. Absent on entries logged before sets existed. */
  sets?: ExerciseSet[];
}

export class ExerciseLog {
  date: Date;
  entries: Record<string, ExerciseEntry>;

  constructor(day: Date | string, entries: Record<string, any> = {}) {
    this.date = typeof day === "string" ? parseIsoDate(day) || new Date() : day;
    this.entries = {};
    for (const [k, v] of Object.entries(entries)) {
      if (v && typeof v === "object") {
        this.entries[k] = {
          done: Boolean(v.done),
          weight: typeof v.weight === "number" ? v.weight : 0.0,
          reps: typeof v.reps === "number" ? v.reps : 0,
          notes: String(v.notes || ""),
        };
        const sets = sanitizeSets(v.sets);
        if (sets.length > 0) this.entries[k]!.sets = sets;
      }
    }
  }

  is_done(exerciseId: string): boolean {
    return Boolean(this.entries[exerciseId]?.done);
  }
  isDone(exerciseId: string): boolean {
    return this.is_done(exerciseId);
  }

  all_done(exerciseIds: string[]): boolean {
    return Boolean(exerciseIds.length) && exerciseIds.every((eid) => this.is_done(eid));
  }
  allDone(exerciseIds: string[]): boolean {
    return this.all_done(exerciseIds);
  }

  completion_pct(exerciseIds: string[]): number {
    if (!exerciseIds.length) return 0.0;
    const count = exerciseIds.filter((eid) => this.is_done(eid)).length;
    return count / exerciseIds.length;
  }
  completionPct(exerciseIds: string[]): number {
    return this.completion_pct(exerciseIds);
  }
}

/** One workout: when it started and, once finished, when it ended (ISO timestamps). */
export interface WorkoutSession {
  start: string;
  end: string | null;
  /** The named routine started that day, when there is one. */
  routine?: string;
}

const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export const VIDEO_EXTS = [".mp4", ".mov", ".webm", ".mkv", ".m4v", ".avi"] as const;

import type { ExerciseGoal, WeightRecord, BodyProfile, MeasurementRecord, ProgressPhoto, Routine, DayCheckIn, ExerciseMove } from "../lib/exerciseTypes.js";
import { DEFAULT_BODY_PROFILE, MEASUREMENT_FIELDS } from "../lib/exerciseTypes.js";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const PHOTO_EXTS = [".jpg", ".jpeg", ".png", ".webp", ".heic"] as const;

const PLANS = ["full", "reduced", "express", "push"];

/** A check-in with sleep 0–14 h (half hours), energy and soreness 1–5; null when incomplete. */
export function sanitizeCheckin(raw: unknown): DayCheckIn | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const sleep = Number(String(r.sleep_h ?? "").replace(",", "."));
  const energy = Number(r.energy);
  const soreness = Number(r.soreness);
  if (r.sleep_h === "" || r.sleep_h === undefined || !Number.isFinite(sleep) || sleep < 0 || sleep > 14) return null;
  if (![1, 2, 3, 4, 5].includes(energy) || ![1, 2, 3, 4, 5].includes(soreness)) return null;
  const out: DayCheckIn = { sleep_h: Math.round(sleep * 2) / 2, energy, soreness };
  if (typeof r.plan === "string" && PLANS.includes(r.plan)) out.plan = r.plan as DayCheckIn["plan"];
  return out;
}

/** One day's measurements with only the fields that are positive numbers (cm, or % for body fat). */
export function sanitizeMeasurement(raw: unknown): MeasurementRecord | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const date = String(r.date ?? "");
  if (!ISO_DATE.test(date)) return null;
  const out: MeasurementRecord = { date };
  for (const f of MEASUREMENT_FIELDS) {
    const v = typeof r[f] === "number" ? (r[f] as number) : Number(String(r[f] ?? "").replace(",", "."));
    if (r[f] === undefined || r[f] === null || r[f] === "" || !Number.isFinite(v) || v <= 0 || v > 500) continue;
    out[f] = Math.round(v * 10) / 10;
  }
  return Object.keys(out).length > 1 ? out : null;
}
export type { ExerciseGoal, WeightRecord, BodyProfile };
export { DEFAULT_BODY_PROFILE };

export class ExerciseManager {
  vaultRoot: string;
  ejercicioDir: string;
  _configPath: string;
  _profilePath: string;
  videosDir: string;
  photosDir: string;
  private _exercises: Record<string, any>[] | null = null;
  private _exercisesMtime = -1;
  private _logCache: Map<string, ExerciseLog> = new Map();

  constructor(vaultRoot: string) {
    this.vaultRoot = path.resolve(vaultRoot);
    this.ejercicioDir = path.join(this.vaultRoot, LAYOUT.exercise_dir);
    this._configPath = path.join(this.vaultRoot, LAYOUT.exercises);
    this._profilePath = path.join(this.vaultRoot, LAYOUT.exercise_profile);
    this.videosDir = path.join(this.vaultRoot, LAYOUT.exercise_videos_dir);
    this.photosDir = path.join(this.vaultRoot, LAYOUT.exercise_photos_dir);
  }

  getProfile(): BodyProfile {
    if (fs.existsSync(this._profilePath)) {
      try {
        const text = fs.readFileSync(this._profilePath, "utf-8");
        const data = JSON.parse(text);
        if (data && typeof data === "object") {
          const rawList = Array.isArray(data.weight_history) ? data.weight_history : [];
          const validList: WeightRecord[] = rawList
            .filter((w: any) => w && typeof w.date === "string" && typeof w.weight === "number" && !Number.isNaN(w.weight))
            .map((w: any) => ({
              date: String(w.date),
              weight: Math.round(Number(w.weight) * 10) / 10,
            }))
            .sort((a: WeightRecord, b: WeightRecord) => a.date.localeCompare(b.date));

          const measurements = (Array.isArray(data.measurements) ? data.measurements : [])
            .map(sanitizeMeasurement)
            .filter((m: MeasurementRecord | null): m is MeasurementRecord => m !== null)
            .sort((a: MeasurementRecord, b: MeasurementRecord) => a.date.localeCompare(b.date));
          const photos: ProgressPhoto[] = (Array.isArray(data.photos) ? data.photos : [])
            .filter((p: any) => p && ISO_DATE.test(String(p.date)) && typeof p.file === "string" && p.file === path.basename(p.file))
            .map((p: any) => ({ date: String(p.date), file: String(p.file) }))
            .sort((a: ProgressPhoto, b: ProgressPhoto) => a.date.localeCompare(b.date) || a.file.localeCompare(b.file));
          return {
            goal: typeof data.goal === "string" ? (data.goal as ExerciseGoal) : DEFAULT_BODY_PROFILE.goal,
            goal_note: typeof data.goal_note === "string" ? data.goal_note : "",
            weight_history: validList,
            measurements,
            photos,
            reminders: data.reminders !== false,
            health_limitations: typeof data.health_limitations === "string" ? data.health_limitations : "",
            gender: typeof data.gender === "string" ? (data.gender as any) : "",
            age: typeof data.age === "number" && Number.isFinite(data.age) ? data.age : null,
          };
        }
      } catch {
        // En caso de corrupción o fallo, devolvemos default
      }
    }
    return { ...DEFAULT_BODY_PROFILE, weight_history: [], measurements: [], photos: [], reminders: true };
  }

  saveProfile(updates: Partial<BodyProfile>): BodyProfile {
    const current = this.getProfile();
    const next: BodyProfile = {
      goal: updates.goal ?? current.goal,
      goal_note: updates.goal_note !== undefined ? String(updates.goal_note) : current.goal_note,
      weight_history: updates.weight_history ?? current.weight_history,
      measurements: updates.measurements ?? current.measurements ?? [],
      photos: updates.photos ?? current.photos ?? [],
      reminders: updates.reminders ?? current.reminders ?? true,
      health_limitations: updates.health_limitations !== undefined ? String(updates.health_limitations) : (current.health_limitations ?? ""),
      gender: updates.gender !== undefined ? updates.gender : (current.gender ?? ""),
      age: updates.age !== undefined ? updates.age : (current.age ?? null),
    };
    writeText(this._profilePath, JSON.stringify(next, null, 2));
    return next;
  }

  addWeightEntry(date: string, weight: number): BodyProfile {
    const current = this.getProfile();
    const numWeight = Math.round(Number(weight) * 10) / 10;
    const history = current.weight_history.filter((w) => w.date !== date);
    history.push({ date, weight: numWeight });
    history.sort((a, b) => a.date.localeCompare(b.date));
    return this.saveProfile({ weight_history: history });
  }

  removeWeightEntry(date: string): BodyProfile {
    const current = this.getProfile();
    const history = current.weight_history.filter((w) => w.date !== date);
    return this.saveProfile({ weight_history: history });
  }

  /** Saves a day's measurements; a day already measured is replaced. */
  addMeasurement(raw: unknown): BodyProfile {
    const m = sanitizeMeasurement(raw);
    if (!m) throw new Error("Anota al menos una medida válida.");
    const list = (this.getProfile().measurements ?? []).filter((x) => x.date !== m.date);
    list.push(m);
    list.sort((a, b) => a.date.localeCompare(b.date));
    return this.saveProfile({ measurements: list });
  }

  removeMeasurement(date: string): BodyProfile {
    return this.saveProfile({ measurements: (this.getProfile().measurements ?? []).filter((x) => x.date !== date) });
  }

  /** Copies an image into `ejercicio/fotos/` as `<date>[-n].<ext>` and records it. */
  addPhoto(date: string, sourcePath: string): BodyProfile {
    if (!ISO_DATE.test(date)) throw new Error("Fecha inválida.");
    const ext = path.extname(sourcePath).toLowerCase();
    if (!(PHOTO_EXTS as readonly string[]).includes(ext)) throw new Error("Eso no es una imagen.");
    if (!fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) throw new Error("No encuentro la imagen.");
    fs.mkdirSync(this.photosDir, { recursive: true });
    let file = `${date}${ext}`;
    for (let n = 2; fs.existsSync(path.join(this.photosDir, file)); n++) file = `${date}-${n}${ext}`;
    fs.copyFileSync(sourcePath, path.join(this.photosDir, file));
    const photos = [...(this.getProfile().photos ?? []), { date, file }];
    photos.sort((a, b) => a.date.localeCompare(b.date) || a.file.localeCompare(b.file));
    return this.saveProfile({ photos });
  }

  /** Absolute path of a recorded photo, or null when the name is not one of them. */
  photoPath(file: string): string | null {
    if (file !== path.basename(file) || !(this.getProfile().photos ?? []).some((p) => p.file === file)) return null;
    const abs = path.join(this.photosDir, file);
    return fs.existsSync(abs) ? abs : null;
  }

  /** Forgets a photo and deletes its copy in the vault. */
  removePhoto(file: string): BodyProfile {
    const abs = this.photoPath(file);
    if (abs) fs.rmSync(abs, { force: true });
    return this.saveProfile({ photos: (this.getProfile().photos ?? []).filter((p) => p.file !== file) });
  }

  exercises(): Record<string, any>[] {
    let mtime = 0;
    try {
      mtime = fs.statSync(this._configPath).mtimeMs;
    } catch {
      mtime = 0;
    }
    if (this._exercises === null || mtime !== this._exercisesMtime) {
      this._exercises = this._loadExercises();
      this._exercisesMtime = mtime;
    }
    return this._exercises;
  }

  exercises_for_day(dayKey: string): Record<string, any>[] {
    return this.exercisesForDay(dayKey);
  }

  exercisesForDay(dayKey: string): Record<string, any>[] {
    return this.exercises().filter((e) => e.day === dayKey);
  }

  /**
   * The exercises due on a date: its weekday's, unless that session was moved away, plus the
   * sessions moved to it. Every "what was due that day" (percentage, streak, calendar) reads this.
   */
  exercisesOn(d: Date): Record<string, any>[] {
    const date = todayIso(d);
    const moves = this.moves();
    const own = moves.some((m) => m.from === date) ? [] : this.exercisesForDay(WEEKDAY_KEYS[weekday(d)]!);
    const out = [...own];
    for (const m of moves) {
      if (m.to !== date) continue;
      const from = parseIsoDate(m.from);
      if (!from) continue;
      for (const e of this.exercisesForDay(WEEKDAY_KEYS[weekday(from)]!)) {
        if (!out.some((x) => x.id === e.id)) out.push(e);
      }
    }
    return out;
  }

  private _movesPath(): string {
    return path.join(this.vaultRoot, LAYOUT.exercise_moves);
  }

  /** Moved sessions; a broken file or entry reads as none. */
  moves(): ExerciseMove[] {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(this._movesPath(), "utf-8"));
    } catch {
      return [];
    }
    const list = (raw as { moves?: unknown } | null)?.moves;
    if (!Array.isArray(list)) return [];
    const out: ExerciseMove[] = [];
    for (const m of list as Array<Record<string, unknown>>) {
      const from = String(m?.from ?? "");
      const to = String(m?.to ?? "");
      if (!ISO_DATE.test(from) || !ISO_DATE.test(to) || from === to || out.some((x) => x.from === from)) continue;
      const start = typeof m.start === "string" && HHMM.test(m.start) ? m.start : null;
      out.push({ from, to, start });
    }
    return out;
  }

  /** Moves the session of `from` (which must have its own exercises) to `to`, replacing an earlier move of it. */
  saveMove(from: string, to: string, start: string | null = null): ExerciseMove {
    const f = parseIsoDate(from);
    if (!f || !ISO_DATE.test(from) || !ISO_DATE.test(to) || !parseIsoDate(to)) throw new Error("Fecha inválida.");
    if (from === to) throw new Error("Elige otro día para la sesión.");
    if (!this.exercisesForDay(WEEKDAY_KEYS[weekday(f)]!).length) throw new Error("Ese día no tenía sesión que mover.");
    if (start !== null && !HHMM.test(start)) throw new Error("Hora inválida.");
    const move: ExerciseMove = { from, to, start };
    const moves = [...this.moves().filter((m) => m.from !== from), move].sort((a, b) => a.from.localeCompare(b.from));
    writeText(this._movesPath(), JSON.stringify({ moves }, null, 2));
    return move;
  }

  removeMove(from: string): boolean {
    const moves = this.moves();
    const left = moves.filter((m) => m.from !== from);
    if (left.length === moves.length) return false;
    writeText(this._movesPath(), JSON.stringify({ moves: left }, null, 2));
    return true;
  }

  private _loadExercises(): Record<string, any>[] {
    if (fs.existsSync(this._configPath)) {
      try {
        const text = fs.readFileSync(this._configPath, "utf-8");
        const data = JSON.parse(text);
        if (Array.isArray(data)) {
          return data;
        }
      } catch {
        // Unreadable file: back it up before resetting so user data is never silently lost.
        try {
          fs.copyFileSync(this._configPath, `${this._configPath}.corrupt-${Date.now()}`);
        } catch {
          // ignore backup errors
        }
      }
    }
    // El programa nace vacío a propósito. Antes se sembraban aquí 50
    // ejercicios escritos a mano, anteriores a la Biblioteca; ahora quien lo
    // usa lo monta desde el catálogo de 302, así que sembrar nada es lo
    // honesto. Los registros de días ya escritos se conservan.
    this._exercises = [];
    this.saveExercises();
    return [];
  }

  save_exercises(): void {
    this.saveExercises();
  }

  saveExercises(): void {
    fs.mkdirSync(this.ejercicioDir, { recursive: true });
    writeText(this._configPath, JSON.stringify(this._exercises || [], null, 2));
  }

  static _videoKey(name: unknown): string {
    return path
      .parse(String(name || ""))
      .name.toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  }

  videoFiles(): string[] {
    if (!fs.existsSync(this.videosDir)) return [];
    try {
      return fs
        .readdirSync(this.videosDir)
        .filter((f: string) => {
          const ext = path.extname(f).toLowerCase();
          return (VIDEO_EXTS as readonly string[]).includes(ext);
        })
        .sort()
        .map((f: string) => path.join(this.videosDir, f));
    } catch {
      return [];
    }
  }

  resolveVideo(exercise: Record<string, any>): string | null {
    for (const raw of [exercise.video_path, exercise.video]) {
      const hit = this._resolveOne(String(raw || "").trim());
      if (hit !== null) {
        return hit;
      }
    }
    return null;
  }

  private _resolveOne(raw: string): string | null {
    if (!raw) return null;
    let realRoot: string;
    try {
      realRoot = fs.realpathSync(this.vaultRoot);
    } catch {
      return null;
    }
    const isInsideVault = (candidate: string): string | null => {
      try {
        if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) return null;
        const realCandidate = fs.realpathSync(candidate);
        const rel = path.relative(realRoot, realCandidate);
        if (!rel || rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
          return null;
        }
        return realCandidate;
      } catch {
        return null;
      }
    };
    const candidates = [
      path.resolve(this.vaultRoot, raw),
      path.resolve(raw),
    ];
    for (const candidate of candidates) {
      const ok = isInsideVault(candidate);
      if (ok) return ok;
    }

    const files = this.videoFiles();
    if (!files.length) return null;

    const baseGiven = path.basename(raw).toLowerCase();
    const exact = files.find((p) => path.basename(p).toLowerCase() === baseGiven);
    if (exact) return exact;

    const key = ExerciseManager._videoKey(baseGiven);
    if (!key) return null;

    const keyed = new Map<string, string>();
    for (const p of files) {
      keyed.set(ExerciseManager._videoKey(path.basename(p)), p);
    }
    if (keyed.has(key)) {
      return keyed.get(key)!;
    }

    if (key.length >= 5) {
      const near = Array.from(keyed.entries()).filter(
        ([k]) => k.startsWith(key) || key.startsWith(k),
      );
      if (near.length === 1) {
        return near[0]![1];
      }
    }
    return null;
  }

  linkVideos(): { linked: string[]; already: string[]; missing: string[] } {
    const linked: string[] = [];
    const already: string[] = [];
    const missing: string[] = [];
    let changed = false;

    for (const ex of this.exercises()) {
      const hit = this.resolveVideo(ex);
      if (!hit) {
        missing.push(ex.name || ex.id || "");
        continue;
      }
      const hitName = path.basename(hit);
      const inside =
        path.resolve(path.dirname(hit)).toLowerCase() ===
        path.resolve(this.videosDir).toLowerCase();
      const wantVideo = inside ? hitName : "";
      const wantPath = inside ? "" : hit;

      if (ex.video === wantVideo && ex.video_path === wantPath) {
        already.push(ex.name || "");
        continue;
      }
      ex.video = wantVideo;
      ex.video_path = wantPath;
      linked.push(`${ex.name || ""}  →  ${hitName}`);
      changed = true;
    }

    if (changed) {
      this.saveExercises();
    }
    return { linked, already, missing };
  }

  importVideo(exerciseId: string, sourcePath: string): string | null {
    if (!fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
      return null;
    }
    fs.mkdirSync(this.videosDir, { recursive: true });
    const fileName = path.basename(sourcePath);
    let target = path.join(this.videosDir, fileName);

    if (path.resolve(target) !== path.resolve(sourcePath)) {
      if (fs.existsSync(target)) {
        const parsed = path.parse(fileName);
        let n = 2;
        while (fs.existsSync(target)) {
          target = path.join(this.videosDir, `${parsed.name} ${n}${parsed.ext}`);
          n += 1;
        }
      }
      fs.copyFileSync(sourcePath, target);
    }
    this.updateExercise(exerciseId, {
      video: path.basename(target),
      video_path: "",
    });
    return target;
  }

  addExercise(
    name: string,
    dayKey: string,
    videoPath: string,
    seriesReps: string,
    rest: string,
    howTo: string,
  ): Record<string, any> {
    const exercises = this.exercises();
    const cleanName = name.toLowerCase().replace(/[^a-z0-9]/g, "") || "ex";
    const baseId = `${dayKey}_${cleanName}`;
    let hid = baseId;
    const existing = new Set(exercises.map((e) => e.id));
    let counter = 2;
    while (existing.has(hid)) {
      hid = `${baseId}${counter}`;
      counter += 1;
    }
    const e = {
      id: hid,
      day: dayKey,
      name,
      video: videoPath ? path.basename(videoPath) : "",
      video_path: videoPath,
      series_reps: seriesReps,
      rest,
      how_to: howTo,
    };
    exercises.push(e);
    this._exercises = exercises;
    this.saveExercises();
    return e;
  }
  add_exercise(
    name: string,
    dayKey: string,
    videoPath = "",
    seriesReps = "",
    rest = "",
    howTo = "",
  ): Record<string, any> {
    return this.addExercise(name, dayKey, videoPath, seriesReps, rest, howTo);
  }

  updateExercise(exerciseId: string, fields: Record<string, any>): void {
    const exercises = this.exercises();
    for (const e of exercises) {
      if (e.id === exerciseId) {
        Object.assign(e, fields);
        break;
      }
    }
    this._exercises = exercises;
    this.saveExercises();
  }
  update_exercise(exerciseId: string, fields: Record<string, any>): void {
    this.updateExercise(exerciseId, fields);
  }

  removeExercise(exerciseId: string): boolean {
    const before = this.exercises().length;
    this._exercises = this.exercises().filter((e) => e.id !== exerciseId);
    this.saveExercises();
    return this._exercises.length < before;
  }
  delete_exercise(exerciseId: string): boolean {
    return this.removeExercise(exerciseId);
  }

  getExercise(exerciseId: string): Record<string, any> | null {
    return this.exercises().find((e) => e.id === exerciseId) || null;
  }
  get_exercise(exerciseId: string): Record<string, any> | null {
    return this.getExercise(exerciseId);
  }

  private _sessionsPath(year: number | string): string {
    return path.join(this.vaultRoot, LAYOUT.exercise_sessions.replace("{year}", String(year)));
  }

  /** Sessions of a year by date. A broken file or entry reads as missing, never as an error. */
  sessionsOfYear(year: number): Record<string, WorkoutSession> {
    const p = this._sessionsPath(year);
    if (!fs.existsSync(p)) return {};
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(p, "utf-8"));
    } catch {
      return {};
    }
    const sessions = (raw as { sessions?: unknown } | null)?.sessions;
    if (!sessions || typeof sessions !== "object") return {};
    const out: Record<string, WorkoutSession> = {};
    for (const [date, v] of Object.entries(sessions as Record<string, any>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !v || typeof v.start !== "string" || !ISO_TS.test(v.start)) continue;
      out[date] = { start: v.start, end: typeof v.end === "string" && ISO_TS.test(v.end) ? v.end : null };
      if (typeof v.routine === "string" && v.routine) out[date]!.routine = v.routine;
    }
    return out;
  }

  private _saveSessions(year: number, sessions: Record<string, WorkoutSession>): void {
    const sorted = Object.fromEntries(Object.entries(sessions).sort(([a], [b]) => a.localeCompare(b)));
    writeText(this._sessionsPath(year), JSON.stringify({ sessions: sorted }, null, 2));
  }

  getSession(date: string): WorkoutSession | null {
    return this.sessionsOfYear(Number(date.slice(0, 4)))[date] ?? null;
  }

  /**
   * Opens the day's session. An open one keeps its start; a finished one is resumed. `routine`
   * records which named routine is done today; without it, the one already recorded stays.
   */
  startSession(date: string, nowIso: string, routine?: string | null): WorkoutSession {
    const year = Number(date.slice(0, 4));
    const all = this.sessionsOfYear(year);
    const current = all[date];
    const next: WorkoutSession = current ? { start: current.start, end: null } : { start: nowIso, end: null };
    const chosen = routine === undefined ? current?.routine : routine || undefined;
    if (chosen) next.routine = chosen;
    all[date] = next;
    this._saveSessions(year, all);
    return next;
  }

  finishSession(date: string, nowIso: string): WorkoutSession {
    const year = Number(date.slice(0, 4));
    const all = this.sessionsOfYear(year);
    const current = all[date];
    if (!current) throw new Error(`No workout session on ${date}`);
    const next: WorkoutSession = { start: current.start, end: current.end ?? nowIso };
    if (current.routine) next.routine = current.routine;
    all[date] = next;
    this._saveSessions(year, all);
    return next;
  }

  private get _routinesPath(): string {
    return path.join(this.vaultRoot, LAYOUT.exercise_routines);
  }

  /** Named routines, keeping only exercise ids that still exist. */
  routines(): Routine[] {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(this._routinesPath, "utf-8"));
    } catch {
      return [];
    }
    const list = (raw as { routines?: unknown } | null)?.routines;
    if (!Array.isArray(list)) return [];
    const known = new Set(this.exercises().map((e) => String(e.id)));
    return list
      .filter((r: any) => r && typeof r.id === "string" && typeof r.name === "string" && r.name.trim())
      .map((r: any) => ({
        id: r.id,
        name: r.name.trim(),
        exercise_ids: (Array.isArray(r.exercise_ids) ? r.exercise_ids : []).map(String).filter((id: string) => known.has(id)),
      }));
  }

  /** Creates (no id) or updates a routine. */
  saveRoutine(input: { id?: string; name: string; exercise_ids: string[] }): Routine {
    const name = String(input.name ?? "").trim().slice(0, 60);
    if (!name) throw new Error("Ponle un nombre a la rutina.");
    const known = new Set(this.exercises().map((e) => String(e.id)));
    const ids = [...new Set((input.exercise_ids ?? []).map(String))].filter((id) => known.has(id));
    if (ids.length === 0) throw new Error("Elige al menos un ejercicio para la rutina.");
    const list = this.routines();
    let id = input.id && list.some((r) => r.id === input.id) ? input.id : "";
    if (!id) {
      const base = `r_${name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "") || "rutina"}`;
      id = base;
      for (let n = 2; list.some((r) => r.id === id); n++) id = `${base}${n}`;
    }
    const routine: Routine = { id, name, exercise_ids: ids };
    const next = list.some((r) => r.id === id) ? list.map((r) => (r.id === id ? routine : r)) : [...list, routine];
    writeText(this._routinesPath, JSON.stringify({ routines: next }, null, 2));
    return routine;
  }

  deleteRoutine(id: string): boolean {
    const list = this.routines();
    const next = list.filter((r) => r.id !== id);
    if (next.length === list.length) return false;
    writeText(this._routinesPath, JSON.stringify({ routines: next }, null, 2));
    return true;
  }

  private _checkinsPath(year: number | string): string {
    return path.join(this.vaultRoot, LAYOUT.exercise_checkins.replace("{year}", String(year)));
  }

  /** Check-ins of a year by date; a broken file or entry reads as missing. */
  checkinsOfYear(year: number): Record<string, DayCheckIn> {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(this._checkinsPath(year), "utf-8"));
    } catch {
      return {};
    }
    const days = (raw as { days?: unknown } | null)?.days;
    if (!days || typeof days !== "object") return {};
    const out: Record<string, DayCheckIn> = {};
    for (const [date, v] of Object.entries(days as Record<string, unknown>)) {
      const c = sanitizeCheckin(v);
      if (ISO_DATE.test(date) && c) out[date] = c;
    }
    return out;
  }

  getCheckin(date: string): DayCheckIn | null {
    return this.checkinsOfYear(Number(date.slice(0, 4)))[date] ?? null;
  }

  /** Saves the day's check-in; `plan` alone (with an existing check-in) records an override. */
  saveCheckin(date: string, raw: unknown): DayCheckIn {
    if (!ISO_DATE.test(date)) throw new Error("Fecha inválida.");
    const year = Number(date.slice(0, 4));
    const all = this.checkinsOfYear(year);
    const merged = { ...(all[date] ?? {}), ...(raw as Record<string, unknown>) };
    const c = sanitizeCheckin(merged);
    if (!c) throw new Error("Anota horas de sueño (0–14), energía y dolor muscular (1–5).");
    all[date] = c;
    const sorted = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
    writeText(this._checkinsPath(year), JSON.stringify({ days: sorted }, null, 2));
    return c;
  }

  /** Records a past session (from an import) unless the day already has one. */
  importSession(date: string, start: string, end: string | null): boolean {
    const year = Number(date.slice(0, 4));
    const all = this.sessionsOfYear(year);
    if (date in all || !ISO_TS.test(start) || (end !== null && !ISO_TS.test(end))) return false;
    all[date] = { start, end };
    this._saveSessions(year, all);
    return true;
  }

  discardSession(date: string): void {
    const year = Number(date.slice(0, 4));
    const all = this.sessionsOfYear(year);
    if (!(date in all)) return;
    delete all[date];
    this._saveSessions(year, all);
  }

  private _logPath(d: Date | string): string {
    const dStr = typeof d === "string" ? d : todayIso(d);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) {
      throw new Error(`Invalid exercise date: ${dStr}`);
    }
    const [year, month] = dStr.split("-");
    return path.join(this.ejercicioDir, year!, month!, `${dStr}.json`);
  }
  day_path(d: Date | string): string {
    return this._logPath(d);
  }
  log_path(d: Date | string): string {
    return this._logPath(d);
  }

  day(d: Date | string): Record<string, any> {
    return this.getLog(d).entries;
  }

  set_entry(
    d: Date | string,
    exerciseId: string,
    entry: { done?: boolean; weight?: number; reps?: number; notes?: string },
  ): void {
    this.markDone(
      d,
      exerciseId,
      Boolean(entry.done),
      entry.weight ?? 0.0,
      entry.reps ?? 0,
      entry.notes ?? "",
    );
  }

  getLog(d: Date | string): ExerciseLog {
    const dStr = typeof d === "string" ? d : todayIso(d);
    const cached = this._logCache.get(dStr);
    if (cached) return cached;

    const p = this._logPath(dStr);
    let entries: Record<string, any> = {};
    if (fs.existsSync(p)) {
      try {
        entries = JSON.parse(fs.readFileSync(p, "utf-8"));
      } catch {
        entries = {};
      }
    }
    const log = new ExerciseLog(dStr, entries);
    this._logCache.set(dStr, log);
    return log;
  }
  get_log(d: Date | string): ExerciseLog {
    return this.getLog(d);
  }

  saveLog(log: ExerciseLog): void {
    const dStr = todayIso(log.date);
    this._logCache.set(dStr, log);
    const p = this._logPath(dStr);
    fs.mkdirSync(path.dirname(p), { recursive: true });

    let json = JSON.stringify(log.entries, null, 2);
    // Python outputs 60.0 instead of 60 for floats
    json = json.replace(/"weight": (\d+)(?=[,\n])/g, '"weight": $1.0');
    writeText(p, json);
  }
  save_log(log: ExerciseLog): void {
    this.saveLog(log);
  }

  /**
   * Writes one exercise of the day. `sets` replaces the stored sets (an empty list clears them)
   * and `weight`/`reps` become the best of them. Without `sets` the stored ones are kept as they
   * are: the grid, the muscle map and the Home widget call this only to toggle `done`.
   */
  markDone(
    d: Date | string,
    exerciseId: string,
    done: boolean,
    weight = 0.0,
    reps = 0,
    notes = "",
    sets?: unknown,
  ): void {
    const log = this.getLog(d);
    const previous = log.entries[exerciseId];
    const entry: ExerciseEntry = { done, weight, reps, notes };
    if (sets !== undefined) {
      const clean = sanitizeSets(sets);
      const best = summarizeSets(clean);
      entry.weight = best.weight;
      entry.reps = best.reps;
      if (clean.length > 0) entry.sets = clean;
    } else if (previous?.sets?.length) {
      const best = summarizeSets(previous.sets);
      entry.weight = best.weight;
      entry.reps = best.reps;
      entry.sets = previous.sets;
    }
    log.entries[exerciseId] = entry;
    this.saveLog(log);
  }
  mark_done(
    d: Date | string,
    exerciseId: string,
    done: boolean,
    weight = 0.0,
    reps = 0,
    notes = "",
  ): void {
    this.markDone(d, exerciseId, done, weight, reps, notes);
  }

  dayPct(d: Date | string): number {
    const dateObj = typeof d === "string" ? parseIsoDate(d) || new Date() : d;
    const ids = this.exercisesOn(dateObj).map((e) => e.id);
    if (!ids.length) return 0.0;
    return this.getLog(dateObj).completionPct(ids);
  }
  day_pct(d: Date | string): number {
    return this.dayPct(d);
  }

  rangePctByDay(year: number): Record<string, number> {
    const today = new Date();
    const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const start = new Date(year, 0, 1);
    const end = new Date(year, 11, 31);
    const maxDate = todayMidnight < end ? todayMidnight : end;

    const result: Record<string, number> = {};
    const dayKeys = [
      "lunes", "martes", "miercoles", "jueves",
      "viernes", "sabado", "domingo",
    ];

    let current = start;
    while (current <= maxDate) {
      const key = dayKeys[weekday(current)]!;
      const ids = this.exercisesForDay(key).map((e) => e.id);
      const iso = todayIso(current);
      result[iso] = ids.length ? this.getLog(current).completionPct(ids) : 0.0;
      current = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1);
    }
    return result;
  }
  range_pct_by_day(year: number): Record<string, number> {
    return this.rangePctByDay(year);
  }

  exerciseHistory(exerciseId: string, year: number): Record<string, boolean> {
    const today = new Date();
    const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const ex = this.exercises().find((e) => e.id === exerciseId);
    if (!ex) return {};

    const dayKeys = [
      "lunes", "martes", "miercoles", "jueves",
      "viernes", "sabado", "domingo",
    ];
    const targetWeekday = dayKeys.indexOf(ex.day);
    if (targetWeekday === -1) return {};

    const result: Record<string, boolean> = {};
    const start = new Date(year, 0, 1);
    const end = new Date(year, 11, 31);
    const maxDate = todayMidnight < end ? todayMidnight : end;

    let current = start;
    while (current <= maxDate) {
      if (weekday(current) === targetWeekday) {
        const iso = todayIso(current);
        result[iso] = this.getLog(current).isDone(exerciseId);
      }
      current = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1);
    }
    return result;
  }
  exercise_history(exerciseId: string, year: number): Record<string, boolean> {
    return this.exerciseHistory(exerciseId, year);
  }
}
