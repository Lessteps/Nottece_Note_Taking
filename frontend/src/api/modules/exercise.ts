import * as fs from "node:fs";
import * as path from "node:path";
import { addDays, todayIso, weekday } from "../../core/dates.js";
import { ApiError } from "../../core/errors.js";
import { readExerciseSchedules, writeExerciseSchedules } from "../../core/exerciseSchedules.js";
import {
  ExerciseManager,
  PHOTO_EXTS,
  VIDEO_EXTS,
  type WorkoutSession,
} from "../../core/exerciseManager.js";
import { normalizeMuscles, mapGuideMuscle } from "../../core/exerciseMuscles.js";
import { exercises as CATALOG } from "@bryllim/workout-guide";
import { normalizeLibraryName, type LibraryUserEntry } from "../../lib/libraryTypes.js";
import { parseWorkoutCsv, type ParsedWorkoutCsv } from "../../lib/workoutCsv.js";
import { SUPERSET_LETTERS } from "../../lib/supersets.js";
import type { ExerciseScheduleEntry, ExerciseSchedules, Routine } from "../../lib/exerciseTypes.js";
import { bestSet, cardioTotals, e1rm, entrySets, setsVolume, workingSets, type ExerciseSet } from "../../lib/exerciseSets.js";
import { deloadWeekDue, type TrainingWeek } from "../../lib/exerciseProgression.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";
import { clampInt, isoDate, oneLine, optDate, optTime } from "../common.js";
import { MediaServer } from "../media.js";

/** How far back a record is compared: two years of logs. */
const RECORD_LOOKBACK_DAYS = 730;

export interface SetRecord {
  /** "e1rm": best estimated 1RM ever; "reps": most weight ever lifted for that many reps. */
  kind: "e1rm" | "reps";
  id: string;
  name: string;
  weight: number;
  reps: number;
  e1rm: number;
  /** What it beat: the earlier best 1RM ("e1rm") or the earlier best load for those reps ("reps"). */
  previous: number;
}

/**
 * A record set of `id` on `date`, against every earlier session of the same movement (warm-ups
 * aside): first the best estimated 1RM, otherwise the most weight for an exact rep count. Null
 * when nothing beats its baseline; a first time (no earlier 1RM, or no earlier set with those
 * reps) is a baseline, not a record.
 */
export function recordOn(m: ExerciseManager, id: string, date: string): SetRecord | null {
  const all = m.exercises();
  const ex = all.find((e) => e.id === id);
  if (!ex) return null;
  const entry = m.getLog(date).entries[id];
  if (!entry?.done) return null;
  const today = workingSets(entrySets(entry)).filter((s) => s.weight > 0 && s.reps > 0);
  if (today.length === 0) return null;
  const ids = movementIds(all, id);
  const day = new Date(`${date}T00:00:00`);
  let previousE1rm: number | null = null;
  const previousAtReps = new Map<number, number>();
  for (let i = 1; i <= RECORD_LOOKBACK_DAYS; i++) {
    const entries = m.getLog(addDays(day, -i)).entries;
    for (const other of ids) {
      const e = entries[other];
      if (!e?.done) continue;
      for (const s of workingSets(entrySets(e))) {
        const v = e1rm(s.weight, s.reps);
        if (v === null) continue;
        if (previousE1rm === null || v > previousE1rm) previousE1rm = v;
        previousAtReps.set(s.reps, Math.max(previousAtReps.get(s.reps) ?? 0, s.weight));
      }
    }
  }
  const name = String(ex.name ?? "");
  const best = bestSet(today)!;
  const value = e1rm(best.weight, best.reps)!;
  if (previousE1rm !== null && value > previousE1rm + 1e-9) {
    return { kind: "e1rm", id, name, weight: best.weight, reps: best.reps, e1rm: value, previous: previousE1rm };
  }
  let repRecord: SetRecord | null = null;
  for (const s of today) {
    const before = previousAtReps.get(s.reps);
    if (before === undefined || s.weight <= before + 1e-9) continue;
    if (!repRecord || s.weight - before > repRecord.weight - repRecord.previous) {
      repRecord = { kind: "reps", id, name, weight: s.weight, reps: s.reps, e1rm: e1rm(s.weight, s.reps)!, previous: before };
    }
  }
  return repRecord;
}

/** What a day's workout added up to; `duration_min` comes from its session, when there is one. */
export function daySummary(m: ExerciseManager, date: string, session: WorkoutSession | null) {
  const entries = m.getLog(date).entries;
  const doneIds = m.exercises().filter((e) => entries[e.id]?.done).map((e) => String(e.id));
  let sets = 0;
  let volume = 0;
  let cardioSec = 0;
  let cardioKm = 0;
  for (const id of doneIds) {
    const all = entrySets(entries[id]);
    sets += workingSets(all).length;
    volume += setsVolume(all);
    const cardio = cardioTotals(all);
    cardioSec += cardio.duration_sec;
    cardioKm += cardio.distance_km;
  }
  const records = doneIds.map((id) => recordOn(m, id, date)).filter((r): r is SetRecord => r !== null);
  const duration_min =
    session?.end ? Math.max(0, Math.round((Date.parse(session.end) - Date.parse(session.start)) / 60000)) : null;
  return {
    exercises: doneIds.length,
    sets,
    volume: Math.round(volume * 100) / 100,
    duration_min,
    records,
    cardio_min: Math.round(cardioSec / 60),
    cardio_km: Math.round(cardioKm * 100) / 100,
  };
}

/**
 * Ids of every routine exercise that is the same movement as `id`: same library source or same
 * name (case and spacing aside), followed transitively. Always includes `id` itself.
 */
export function movementIds(all: Array<Record<string, any>>, id: string): string[] {
  const nameKey = (e: Record<string, any>) => normalizeLibraryName(String(e.name ?? ""));
  const sourceKey = (e: Record<string, any>) => String(e.source ?? "").trim();
  const group = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    const members = all.filter((e) => group.has(e.id));
    const names = new Set(members.map(nameKey).filter(Boolean));
    const sources = new Set(members.map(sourceKey).filter(Boolean));
    for (const e of all) {
      if (group.has(e.id)) continue;
      if (names.has(nameKey(e)) || (sourceKey(e) && sources.has(sourceKey(e)))) {
        group.add(e.id);
        grew = true;
      }
    }
  }
  return [...group];
}

/**
 * The exercises of a day, in order: the routine started that day, then the weekday's exercises,
 * then anything else logged as done that day (another day's exercise, an import).
 */
export function dayExerciseIds(m: ExerciseManager, d: Date): { ids: string[]; routine: Routine | null } {
  const all = m.exercises();
  const routine = m.routines().find((r) => r.id === m.getSession(todayIso(d))?.routine) ?? null;
  const ids: string[] = [];
  const add = (id: string) => {
    if (!ids.includes(id)) ids.push(id);
  };
  routine?.exercise_ids.forEach(add);
  m.exercisesOn(d).forEach((e) => add(String(e.id)));
  for (const [id, entry] of Object.entries(m.getLog(d).entries)) {
    if (entry?.done && all.some((e) => e.id === id)) add(id);
  }
  return { ids, routine };
}

/** The last ten weeks (Monday to Sunday, the current one last): trained days and working volume. */
export function trainingWeeks(m: ExerciseManager, now: Date): TrainingWeek[] {
  const monday = addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), -weekday(now));
  const weeks: TrainingWeek[] = [];
  for (let w = 9; w >= 0; w--) {
    const start = addDays(monday, -7 * w);
    let trainedDays = 0;
    let volume = 0;
    for (let i = 0; i < 7; i++) {
      const done = Object.values(m.getLog(addDays(start, i)).entries).filter((e) => e?.done);
      if (done.length > 0) trainedDays += 1;
      for (const e of done) volume += setsVolume(entrySets(e));
    }
    weeks.push({ trainedDays, volume });
  }
  return weeks;
}

function readCsv(text: unknown, unit: unknown): ParsedWorkoutCsv {
  if (typeof text !== "string" || !text.trim()) throw new ApiError("El archivo está vacío.");
  try {
    return parseWorkoutCsv(text, unit === "lb" ? "lb" : "kg");
  } catch (e) {
    throw new ApiError((e as Error).message);
  }
}

export const DAY_KEYS = [
  "lunes",
  "martes",
  "miercoles",
  "jueves",
  "viernes",
  "sabado",
  "domingo",
] as const;

export const GLYPHS = ["💪", "🦵", "💪", "🦵", "🔥", "🚶", "😴"] as const;

export const DAY_METAS = [
  { key: "lunes", name: "Lunes", subtitle: "Top A — Fuerza" },
  { key: "martes", name: "Martes", subtitle: "Bottom A — Fuerza" },
  { key: "miercoles", name: "Miércoles", subtitle: "Recuperación activa" },
  { key: "jueves", name: "Jueves", subtitle: "Top B — Resistencia" },
  { key: "viernes", name: "Viernes", subtitle: "Bottom B — Resistencia" },
  { key: "sabado", name: "Sábado", subtitle: "Recuperación activa" },
  { key: "domingo", name: "Domingo", subtitle: "Cardio / Descanso" },
] as const;

function dayKey(d: Date): string {
  return DAY_KEYS[weekday(d)]!;
}

function num(value: unknown, lo: number, hi: number): number {
  let v = 0.0;
  if (value !== null && value !== undefined && value !== "") {
    const s = String(value).replace(/,/g, ".");
    v = parseFloat(s);
    if (Number.isNaN(v)) {
      throw new ApiError(`Número inválido: ${value}`);
    }
  }
  if (!Number.isFinite(v) || v < lo || v > hi) {
    throw new ApiError(`Número inválido: ${value}`);
  }
  return v;
}

function exDict(mgr: ExerciseManager, e: Record<string, any>): Record<string, unknown> {
  const videoFile = mgr.resolveVideo(e);
  return {
    id: e.id,
    day: e.day || "",
    name: e.name || "",
    video: e.video || "",
    video_path: e.video_path || "",
    series_reps: e.series_reps || "",
    rest: e.rest || "",
    how_to: e.how_to || "",
    has_video: videoFile !== null,
    video_name: videoFile ? path.basename(videoFile) : "",
    muscles: normalizeMuscles(e.muscles),
    source: e.source || "",
    sourceFp: e.sourceFp || "",
    ...((SUPERSET_LETTERS as readonly string[]).includes(e.superset) ? { superset: e.superset } : {}),
  };
}



function exFields(fields: unknown) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    throw new ApiError("Datos inválidos.");
  }
  const f = fields as Record<string, any>;
  const day = f.day ?? "lunes";
  if (!DAY_KEYS.includes(day)) {
    throw new ApiError("Día inválido.");
  }
  const videoPath = oneLine(f.video_path, 1000);
  if (videoPath) {
    const ext = path.extname(videoPath).toLowerCase();
    if (!VIDEO_EXTS.includes(ext as any)) {
      throw new ApiError(
        "Eso no es un video (mp4, mov, webm, mkv, m4v, avi)."
      );
    }
  }
  return {
    day,
    // De qué entrada de la biblioteca salió esta copia, si salió de alguna.
    // Vacío = escrito a mano, que es la respuesta a «¿esto es de la Biblioteca?».
    source: oneLine(f.source, 120),
    // Huella de lo que se copió; la Task 6 la compara para avisar de copias viejas.
    sourceFp: oneLine(f.sourceFp, 40),
    // Sin defecto aquí: quien llama decide. En una edición, el nombre que no
    // viene se recupera del ejercicio que ya existe —si no, retocar las series
    // renombraba el ejercicio a «Ejercicio» y se perdía el nombre.
    name: oneLine(f.name, 120),
    video_path: videoPath,
    series_reps: oneLine(f.series_reps, 120),
    rest: oneLine(f.rest, 60),
    how_to: String(f.how_to || "").slice(0, 4000),
    muscles: normalizeMuscles(f.muscles),
    // "" = not grouped.
    superset: (SUPERSET_LETTERS as readonly string[]).includes(String(f.superset ?? "").toUpperCase())
      ? String(f.superset).toUpperCase()
      : "",
  };
}

function openWithSystem(filePath: string): void {
  try {
    const electron = require("electron") as {
      shell: { openPath(p: string): Promise<string> };
    };
    electron.shell.openPath(filePath);
  } catch {
    // best-effort
  }
}

/**
 * `nombre normalizado -> slug` del catálogo de 302.
 *
 * Se lee del paquete directamente y **no** de `lib/exerciseLibrary.ts`: ese
 * fichero es del renderer y arrastrarlo aquí se traería el mapa corporal y sus
 * dependencias al proceso de Electron sin necesitar nada de eso.
 *
 * Se cachea: son 302 nombres y se consulta en cada guardado.
 */
let catalogIndex: Map<string, string> | null = null;
function catalogSlugByName(): Map<string, string> {
  if (!catalogIndex) {
    catalogIndex = new Map(CATALOG.map((e) => [normalizeLibraryName(e.name), e.slug]));
  }
  return catalogIndex;
}

function scheduleEntry(raw: unknown): ExerciseScheduleEntry {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ApiError("Horario inválido.");
  const f = raw as Record<string, unknown>;
  const out: ExerciseScheduleEntry = {};
  for (const key of ["time", "end_time"] as const) {
    const time = optTime(f[key]);
    if (time) out[key] = time;
  }
  for (const key of ["duration_min", "rest_min"] as const) {
    if (typeof f[key] === "number") out[key] = clampInt(f[key], 0, 24 * 60, 0);
  }
  for (const key of ["start_date", "end_date"] as const) {
    if (key in f) out[key] = isoDate(optDate(f[key]));
  }
  if ("in_calendar" in f) out.in_calendar = Boolean(f.in_calendar);
  return out;
}

export function exerciseApi(app: AppState) {
  const mgr = () => app.mgrs().exercise;
  const lib = () => app.mgrs().library;
  let media: MediaServer | null = null;
  const server = (): MediaServer => (media ??= new MediaServer());

  function exDate(value: unknown): Date {
    const d = optDate(value);
    if (!d) {
      throw new ApiError("Fecha inválida.");
    }
    return d;
  }

  function exVideo(exerciseId: string): string {
    const m = mgr();
    const e = m.exercises().find((x) => x.id === exerciseId);
    if (!e) {
      throw new ApiError("Ese ejercicio ya no existe.");
    }
    const hit = m.resolveVideo(e);
    if (!hit) {
      throw new ApiError(
        "No se encontró el video. Vincúlalo en «Ejercicios · Tu programa»."
      );
    }
    const ext = path.extname(hit).toLowerCase();
    if (!VIDEO_EXTS.includes(ext as any)) {
      throw new ApiError("Eso no es un video.");
    }
    const abs = path.resolve(hit);
    let realRoot = path.resolve(app.root || process.cwd());
    let realHit = abs;
    try { realRoot = fs.realpathSync(realRoot); } catch { /* fallback */ }
    try { realHit = fs.realpathSync(abs); } catch { /* fallback */ }
    const rel = path.relative(realRoot, realHit);
    const insideVault = Boolean(rel) && rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel);
    if (!insideVault && !AppConfig.is_trusted_file(abs, app.root)) {
      throw new ApiError("Solo se permiten videos dentro del vault.");
    }
    return realHit;
  }

  return {
    _shutdown_media() {
      if (media) {
        media.shutdown();
        media = null;
      }
    },

    ex_meta() {
      return {
        days: DAY_METAS.map((d, i) => ({
          key: d.key,
          name: d.name,
          subtitle: d.subtitle,
          glyph: GLYPHS[i]!,
        })),
      };
    },

    ex_list() {
      const m = mgr();
      return m.exercises().map((e) => exDict(m, e));
    },

    /** The hour of each exercise in the calendar, by exercise id. */
    ex_schedules(): ExerciseSchedules {
      return readExerciseSchedules(app.root);
    },

    /** Changes only the exercises it names; null takes the hour away. */
    ex_schedules_update(changes: unknown): ExerciseSchedules {
      if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new ApiError("Horarios inválidos.");
      const schedules = { ...readExerciseSchedules(app.root) };
      const entries = Object.entries(changes);
      for (const [id, entry] of entries) {
        if (entry === null) delete schedules[id];
        else schedules[id] = scheduleEntry(entry);
      }
      if (entries.length) writeExerciseSchedules(app.root, schedules);
      return schedules;
    },

    ex_days(first: string, last: string) {
      const a = exDate(first);
      const b = exDate(last);
      const diffDays = Math.round(
        (b.getTime() - a.getTime()) / (24 * 60 * 60 * 1000)
      );
      if (b < a || diffDays > 31) {
        throw new ApiError("Rango de fechas inválido.");
      }
      const m = mgr();
      const out: Array<Record<string, unknown>> = [];
      const all = m.exercises();
      const moves = m.moves();
      let curr = new Date(a);
      while (curr <= b) {
        const dk = dayKey(curr);
        const iso = todayIso(curr);
        const log = m.getLog(curr);
        const { ids, routine } = dayExerciseIds(m, curr);
        const exs = ids.map((id) => all.find((e) => e.id === id)!).filter(Boolean);
        out.push({
          date: todayIso(curr),
          day: dk,
          routine: routine ? { id: routine.id, name: routine.name } : null,
          moved_from: moves.find((x) => x.to === iso)?.from ?? null,
          moved_to: moves.find((x) => x.from === iso)?.to ?? null,
          exercises: exs.map((e) => exDict(m, e)),
          log: Object.fromEntries(
            exs.map((e) => [e.id, log.entries[e.id] ?? {}])
          ),
          pct: m.dayPct(curr),
        });
        curr = addDays(curr, 1);
      }
      return out;
    },

    ex_mark(
      day: string,
      exerciseId: string,
      done: boolean,
      weight: unknown = 0,
      reps: unknown = 0,
      notes = "",
      sets?: unknown,
    ) {
      const d = exDate(day);
      const m = mgr();
      if (!m.exercises().some((e) => e.id === exerciseId)) {
        throw new ApiError("Ese ejercicio ya no existe.");
      }
      // Without `sets` the stored ones survive: other views call this only to toggle `done`.
      if (sets !== undefined && sets !== null && !Array.isArray(sets)) {
        throw new ApiError("Las series tienen que ser una lista.");
      }
      m.markDone(
        d,
        String(exerciseId),
        Boolean(done),
        num(weight, 0, 2000),
        Math.trunc(num(reps, 0, 10000)),
        oneLine(notes, 300),
        sets ?? undefined,
      );
      // A record is only news when sets were logged; a plain toggle never announces one.
      const record = sets !== undefined && sets !== null ? recordOn(m, String(exerciseId), todayIso(d)) : null;
      return { ok: true, pct: m.dayPct(d), record };
    },

    /**
     * Whether a whole deload week is due: the last ten weeks (Monday to Sunday, the current
     * one last) with their trained days and volume, judged by `deloadWeekDue`.
     */
    ex_deload_week() {
      return deloadWeekDue(trainingWeeks(mgr(), new Date()));
    },

    /** Today's (or a past day's) session and what the day added up to. */
    ex_session(day: string) {
      const date = todayIso(exDate(day));
      const m = mgr();
      const session = m.getSession(date);
      return { session, summary: daySummary(m, date, session) };
    },

    /**
     * Starts today's workout; an open one keeps its start, a finished one resumes. `routine`
     * names the routine done today (any day of the week); "" goes back to the weekday's.
     */
    ex_session_start(routine?: string) {
      const date = todayIso();
      const m = mgr();
      if (routine && !m.routines().some((r) => r.id === routine)) throw new ApiError("Esa rutina ya no existe.");
      const session = m.startSession(date, new Date().toISOString(), routine === undefined || routine === null ? undefined : routine);
      return { session, summary: daySummary(m, date, session) };
    },

    /** Finishes today's workout and returns its summary: duration, sets, volume and records. */
    ex_session_finish() {
      const date = todayIso();
      const m = mgr();
      if (!m.getSession(date)) throw new ApiError("No hay ningún entrenamiento empezado hoy.");
      const session = m.finishSession(date, new Date().toISOString());
      return { session, summary: daySummary(m, date, session) };
    },

    /** Today's workout thrown away (the logged sets stay). */
    ex_session_discard() {
      mgr().discardSession(todayIso());
      return { ok: true };
    },

    /** Every session of a year, newest first, with its summary. */
    ex_sessions(year = 0) {
      const now = new Date();
      const y = clampInt(year || now.getFullYear(), 1970, 3000, now.getFullYear());
      const m = mgr();
      return Object.entries(m.sessionsOfYear(y))
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([date, session]) => ({ date, ...session, summary: daySummary(m, date, session) }));
    },

    ex_library_list(): LibraryUserEntry[] {
      return lib().entries();
    },

    /**
     * Guarda en la biblioteca propia.
     *
     * Si el nombre ya existe —en tus entradas o en el catálogo— **edita esa**,
     * no crea otra. Esa es la garantía: no hay ruta en el código que produzca
     * un duplicado. Si el nombre viene del catálogo, la entrada propia se crea
     * con **su** slug, y en la biblioteca sigue habiendo un solo bench-press.
     *
     * Solo se escriben los campos que llegan con contenido: uno vacío
     * significa «déjalo como estaba», no «bórralo».
     */
    ex_library_save(fields: unknown) {
      const f = (fields ?? {}) as Record<string, unknown>;
      const name = oneLine(f.name, 120);
      if (!name) {
        throw new ApiError("El ejercicio necesita un nombre.");
      }
      const howTo = String(f.how_to || "").slice(0, 4000).trim();
      const equipment = oneLine(f.equipment, 60);
      const muscles = normalizeMuscles(f.muscles);
      const videoPath = oneLine(f.video_path, 1000);
      if (videoPath) {
        const ext = path.extname(videoPath).toLowerCase();
        if (!VIDEO_EXTS.includes(ext as any)) {
          throw new ApiError(
            "Eso no es un video (mp4, mov, webm, mkv, m4v, avi)."
          );
        }
      }

      const store = lib();
      const entries = store.entries();
      const key = normalizeLibraryName(name);

      // Qué entrada se está editando, en este orden:
      //
      // 1. La que dice la interfaz (`slug`). Es lo que hace que **renombrar**
      //    edite en vez de crear: sin esto, Bench Press renombrado a Press banca
      //    dejaba la entrada vieja con los mismos pasos, y el duplicado que el
      //    spec dice imposible aparecía solo.
      // 2. Una propia con el mismo nombre, por si no se pasó slug.
      // 3. Una del catálogo con el mismo nombre: se crea una entrada propia con
      //    **su** slug, y así sigue habiendo un solo bench-press.
      const slug = oneLine(f.slug, 120);
      const porSlug = slug ? entries.find((e) => e.slug === slug) ?? null : null;
      const propia = porSlug ?? entries.find((e) => normalizeLibraryName(e.name) === key) ?? null;
      // El slug del catálogo se busca **siempre**, no solo cuando no hay entrada
      // propia: si estás editando «Mi press» y le pones el nombre de una del
      // catálogo, hay que adoptar su slug. Si no, la entrada se queda con el
      // suyo, se apila encima de la del catálogo y aparecen dos ejercicios con
      // el mismo nombre.
      const slugDelCatalogo = catalogSlugByName().get(key) ?? null;
      // Y solo se hereda de la entrada propia si su nombre no ha cambiado.
      const mismaPropia =
        propia && normalizeLibraryName(propia.name) === key ? propia : null;
      const actual: LibraryUserEntry | null =
        mismaPropia ??
        (slugDelCatalogo
          ? {
              slug: slugDelCatalogo,
              name,
              equipment: "",
              muscles: { primary: [], secondary: [] },
              how_to: "",
              video_path: "",
            }
          : propia);

      // Un campo llega si trae algo; si no, se conserva el que había.
      // `video_path` es la excepción: quitar el video manda "" a propósito,
      // así que la presencia de la clave manda, no su contenido.
      const next: LibraryUserEntry = {
        // Renombrar **no** cambia el slug: el ejercicio sigue siendo el mismo.
        slug: actual?.slug ?? `mia-${Math.random().toString(36).slice(2, 10)}`,
        name,
        equipment: equipment || actual?.equipment || "",
        muscles: muscles.primary.length || muscles.secondary.length
          ? { primary: muscles.primary, secondary: muscles.secondary }
          : actual?.muscles ?? { primary: [], secondary: [] },
        how_to: howTo || actual?.how_to || "",
        video_path: ("video_path" in f ? videoPath : actual?.video_path) || "",
      };

      // Se van dos: la que tenía el slug nuevo y **la que se estaba editando**, si al
      // renombrar cambió de slug (de `mia-x` al del catálogo). Sin la segunda, la
      // vieja se quedaba ahí con los mismos pasos.
      const resto = entries.filter(
        (e) => e.slug !== next.slug && e.slug !== propia?.slug,
      );
      const zajada = resto.find((e) => normalizeLibraryName(e.name) === key);
      // Si el nombre venía del catálogo y no has cambiado ni un campo tuyo, no hay
      // nada que guardar: escribir una entrada que solo espeja el catálogo deja
      // ruido en el fichero sin cambiar lo que se ve. Una entrada **nueva** con
      // todos los campos vacíos sí se guarda: es tuya, aunque la llames igual
      // que una del catálogo.
      const espejoDelCatalogo =
        slugDelCatalogo !== null &&
        !next.how_to &&
        !next.equipment &&
        !next.muscles.primary.length &&
        !next.muscles.secondary.length &&
        !next.video_path;
      if (!espejoDelCatalogo) {
        store.save(zajada ? [...resto.filter((e) => e.slug !== zajada.slug), next] : [...resto, next]);
      }
      // `wrote` dice si de verdad se guardó algo. Sin esto, guardar el nombre de
      // una entrada del catálogo sin tocar ningún campo devolvía un éxito que
      // nunca pasó por el disco, y la interfaz lo confirmaba con un ✓.
      return { entry: next, wrote: !espejoDelCatalogo, created: !actual, updatedFrom: actual?.slug };
    },

    /**
     * Quita una entrada **de tu fichero**, que es lo único que hay que quitar:
     * el catálogo de 302 no se borra porque no está en el fichero. Si lo que
     * quitaste era una edición de una entrada del catálogo, esto es también el
     * botón de «deshacer» y el catálogo vuelve a mandar.
     */
    ex_library_remove(slug: string): boolean {
      const s = String(slug ?? "");
      const store = lib();
      const entries = store.entries();
      if (!entries.some((e) => e.slug === s)) return false;
      store.save(entries.filter((e) => e.slug !== s));
      return true;
    },

    ex_favorites(): string[] {
      return lib().favorites();
    },

    ex_favorite_toggle(slug: string) {
      const s = String(slug ?? "").trim();
      if (!s) throw new ApiError("Ejercicio inválido.");
      const on = lib().toggleFavorite(s);
      return { slug: s, on };
    },

    /**
     * Sesiones hechas de un ejercicio: fecha, series, mejor serie (kg × reps),
     * volumen de todas las series de trabajo y 1RM (Epley) de la mejor.
     * Solo las marcadas como hechas; el año por defecto es el actual.
     */
    ex_history(exerciseId: string, year = 0) {
      const m = mgr();
      const now = new Date();
      const y = clampInt(year || now.getFullYear(), 1970, 3000, now.getFullYear());
      const all = m.exercises();
      if (!all.some((e) => e.id === String(exerciseId))) return [];
      // Every logged day counts, whatever weekday the exercise sits on today, and the same
      // movement on other routine days shares the history.
      const ids = movementIds(all, String(exerciseId));
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const out: Array<{ date: string; weight: number; reps: number; volume: number; e1rm: number | null; sets: ExerciseSet[] }> = [];
      for (let d = new Date(y, 0, 1); d <= midnight && d.getFullYear() <= y; d = addDays(d, 1)) {
        const entries = m.getLog(d).entries;
        const done = ids.map((id) => entries[id]).filter((e) => e?.done);
        if (done.length === 0) continue;
        const sets = done.flatMap((e) => entrySets(e));
        const best = bestSet(sets);
        out.push({
          date: todayIso(d),
          weight: best?.weight ?? 0,
          reps: best?.reps ?? 0,
          // Marked without numbers still counts as one set.
          volume: sets.length > 0 ? setsVolume(sets) : 1,
          e1rm: best ? e1rm(best.weight, best.reps) : null,
          sets,
        });
      }
      return out;
    },

    ex_overview(year = 0, exerciseId = "") {
      const m = mgr();      const today = new Date();
      const y = clampInt(
        year || today.getFullYear(),
        1970,
        3000,
        today.getFullYear()
      );
      const dayOfWeek = weekday(today);
      const monday = addDays(today, -dayOfWeek);
      let week = 0;
      for (let i = 0; i < 7; i++) {
        const d = addDays(monday, i);
        if (d <= today && m.dayPct(d) > 0) {
          week += 1;
        }
      }
      let month = 0;
      for (let n = 1; n <= today.getDate(); n++) {
        const d = new Date(today.getFullYear(), today.getMonth(), n);
        if (m.dayPct(d) > 0) {
          month += 1;
        }
      }
      const yearPcts = m.rangePctByDay(y);
      let yearTrained = 0;
      for (const p of Object.values(yearPcts)) {
        if (p > 0) yearTrained += 1;
      }

      let grid: Record<string, number> = {};
      if (exerciseId) {
        const hist = m.exerciseHistory(String(exerciseId), y);
        for (const [d, v] of Object.entries(hist)) {
          grid[d] = v ? 1.0 : 0.0;
        }
      } else {
        grid = m.rangePctByDay(y);
      }

      const breakdown: Array<{
        day: string;
        rows: Array<{ id: string; name: string; done: number; total: number }>;
      }> = [];
      for (const key of DAY_KEYS) {
        const rows: Array<{
          id: string;
          name: string;
          done: number;
          total: number;
        }> = [];
        for (const e of m.exercisesForDay(key)) {
          const hist = m.exerciseHistory(e.id, y);
          let done = 0;
          for (const v of Object.values(hist)) {
            if (v) done += 1;
          }
          rows.push({
            id: e.id,
            name: e.name || "",
            done,
            total: Object.keys(hist).length,
          });
        }
        if (rows.length) {
          breakdown.push({ day: key, rows });
        }
      }

      return {
        week,
        month,
        year: yearTrained,
        grid,
        breakdown,
      };
    },

    /**
     * The four periods of the module, the streak and the trained-day counts.
     *
     * Same definitions the views use: a day is due when its weekday has a
     * routine, it counts as trained when at least one exercise of it is done,
     * and a rest day neither adds to the streak nor breaks it (the Hábitos rule).
     */
    ex_stats(year = 0) {
      const m = mgr();
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const y = clampInt(year || now.getFullYear(), 1970, 3000, now.getFullYear());

      const dueIds = (d: Date) => m.exercisesOn(d).map((e) => e.id);
      const doneOn = (d: Date) => {
        const ids = dueIds(d);
        const log = m.getLog(d);
        return ids.filter((id) => log.isDone(id)).length;
      };

      /** Everything done over everything due, up to today, plus the day counts. */
      const tally = (from: Date, to: Date) => {
        let done = 0;
        let total = 0;
        let trained = 0;
        let due = 0;
        const pcts: number[] = [];
        for (let d = new Date(from); d <= to && d <= midnight; d = addDays(d, 1)) {
          const ids = dueIds(d);
          if (!ids.length) continue;
          due += 1;
          const dDone = doneOn(d);
          done += dDone;
          total += ids.length;
          pcts.push(dDone / ids.length);
          if (dDone > 0) trained += 1;
        }
        // The mean of the daily percentages, as in Hábitos: every day weighs the
        // same, so a day with one exercise cannot outvote a day with ten.
        const pct = pcts.length ? pcts.reduce((a, v) => a + v, 0) / pcts.length : 0;
        return { done, total, pct, trained, due };
      };

      const monday = addDays(midnight, -weekday(midnight));
      const todayIds = dueIds(midnight);
      const todayDone = doneOn(midnight);

      let current = 0;
      for (let i = 0; i < 400; i += 1) {
        const d = addDays(midnight, -i);
        if (!dueIds(d).length) continue;
        if (m.dayPct(d) > 0) current += 1;
        else break;
      }
      let best = 0;
      let run = 0;
      for (let d = new Date(y, 0, 1); d <= midnight; d = addDays(d, 1)) {
        if (!dueIds(d).length) continue;
        if (m.dayPct(d) > 0) {
          run += 1;
          if (run > best) best = run;
        } else {
          run = 0;
        }
      }

      return {
        year: y,
        today: {
          done: todayDone,
          total: todayIds.length,
          pct: todayIds.length ? todayDone / todayIds.length : 0,
        },
        week: tally(monday, addDays(monday, 6)),
        month: tally(new Date(y, midnight.getMonth(), 1), new Date(y, midnight.getMonth() + 1, 0)),
        anual: tally(new Date(y, 0, 1), new Date(y, 11, 31)),
        streak: { current, best },
      };
    },

    ex_save(exerciseId: string, fields: unknown) {
      const f = exFields(fields);
      const m = mgr();
      if (!exerciseId) {
        let muscles = f.muscles;
        let source = f.source;
        const sourceFp = f.sourceFp;

        if (!muscles.primary.length && !muscles.secondary.length) {
          const key = normalizeLibraryName(f.name);
          const found = CATALOG.find((c) => {
            const cKey = normalizeLibraryName(c.name);
            return cKey === key || key.includes(cKey) || cKey.includes(key);
          });
          if (found) {
            muscles = normalizeMuscles({
              primary: mapGuideMuscle(found.primaryMuscle),
              secondary: found.secondaryMuscles.flatMap(mapGuideMuscle),
            });
            source = source || found.slug;
          }
        }

        const e = m.addExercise(
          f.name || "Ejercicio",
          f.day,
          f.video_path,
          f.series_reps,
          f.rest,
          f.how_to
        );
        // addExercise keeps its old signature, so the muscles go in a second step.
        if (muscles.primary.length || muscles.secondary.length) {
          m.updateExercise(String(e.id), { muscles });
        }
        // Y el origen, cuando la copia viene de la biblioteca.
        if (source || sourceFp) {
          m.updateExercise(String(e.id), { source, sourceFp });
        }
        if (f.superset) {
          m.updateExercise(String(e.id), { superset: f.superset });
        }
        return exDict(m, m.exercises().find((x) => x.id === e.id)!);
      }
      if (!m.exercises().some((e) => e.id === exerciseId)) {
        throw new ApiError("Ese ejercicio ya no existe.");
      }
      // **Solo** los campos que vienen de verdad en la petición. `exFields`
      // rellena con "" los que faltan, y extenderlos todos sobre el registro
      // borraba lo que no se había mandado: actualizar las instrucciones desde
      // la biblioteca se llevaba por delante tus series y tu descanso.
      const raw = (fields ?? {}) as Record<string, unknown>;
      const updates: Record<string, any> = {};
      for (const key of Object.keys(raw)) {
        if (key in f) updates[key] = (f as Record<string, unknown>)[key];
      }
      if (f.video_path) {
        updates.video = path.basename(f.video_path);
      }
      m.updateExercise(String(exerciseId), updates);
      const updated = m.exercises().find((e) => e.id === exerciseId)!;
      return exDict(m, updated);
    },

    ex_remove(exerciseId: string) {
      const m = mgr();
      if (!m.exercises().some((e) => e.id === exerciseId)) {
        throw new ApiError("Ese ejercicio ya no existe.");
      }
      m.removeExercise(String(exerciseId));
      return { ok: true };
    },

    ex_link_videos() {
      return mgr().linkVideos();
    },

    async ex_video_url(exerciseId: string) {
      const videoPath = exVideo(String(exerciseId));
      const srv = server();
      return {
        url: await srv.urlFor(videoPath),
        name: path.basename(videoPath),
      };
    },

    ex_open_video(exerciseId: string) {
      const videoPath = exVideo(String(exerciseId));
      openWithSystem(videoPath);
      return { ok: true };
    },

    ex_pick_video(exerciseId: string) {
      if (app.window === null || app.window === undefined) {
        throw new ApiError("Solo disponible en la app de escritorio.");
      }
      let chosen: string | null = null;
      const win = app.window as any;
      if (typeof win.create_file_dialog === "function") {
        const res = win.create_file_dialog(1, [
          "Videos (*.mp4 *.mov *.webm *.mkv *.m4v *.avi)",
        ]);
        if (res) chosen = Array.isArray(res) ? res[0] : res;
      } else {
        try {
          const electron = require("electron") as {
            dialog: { showOpenDialogSync(opts: unknown): string[] | undefined };
          };
          const res = electron.dialog.showOpenDialogSync({
            properties: ["openFile"],
            filters: [
              {
                name: "Videos",
                extensions: ["mp4", "mov", "webm", "mkv", "m4v", "avi"],
              },
            ],
          });
          if (res && res.length) chosen = res[0]!;
        } catch {
          chosen = null;
        }
      }
      if (!chosen) {
        return { ok: false };
      }
      const source = path.resolve(chosen);
      const ext = path.extname(source).toLowerCase();
      if (!VIDEO_EXTS.includes(ext as any)) {
        throw new ApiError("Eso no es un video.");
      }
      const m = mgr();
      if (!m.exercises().some((e) => e.id === exerciseId)) {
        throw new ApiError("Ese ejercicio ya no existe.");
      }
      m.importVideo(String(exerciseId), source);
      return { ok: true };
    },

    async ex_library_video_url(slug: string) {
      const s = String(slug ?? "");
      const entry = lib().entries().find((e) => e.slug === s);
      const raw = String(entry?.video_path ?? "").trim();
      if (!raw) {
        throw new ApiError("Este ejercicio no tiene video.");
      }
      const vaultRoot = path.resolve(app.root || process.cwd());
      // Solo se sirve lo que vive dentro del vault: un video_path absoluto o
      // con `..` que apunte fuera se rechaza en vez de servirse por http.
      const withinVault = (abs: string) =>
        abs === vaultRoot || abs.startsWith(vaultRoot + path.sep);
      const candidates = [raw, path.join(vaultRoot, raw)]
        .map((c) => path.resolve(vaultRoot, c))
        .filter(withinVault);
      let hit: string | null = null;
      for (const c of candidates) {
        try {
          if (c && fs.existsSync(c) && fs.statSync(c).isFile()) {
            hit = path.resolve(c);
            break;
          }
        } catch {
          continue;
        }
      }
      if (!hit) {
        throw new ApiError("No se encontró el video. Elige otro en la Biblioteca.");
      }
      const srv = server();
      return { url: await srv.urlFor(hit), name: path.basename(hit) };
    },

    ex_library_pick_video() {
      if (app.window === null || app.window === undefined) {
        throw new ApiError("Solo disponible en la app de escritorio.");
      }
      let chosen: string | null = null;
      const win = app.window as any;
      if (typeof win.create_file_dialog === "function") {
        const res = win.create_file_dialog(1, [
          "Videos (*.mp4 *.mov *.webm *.mkv *.m4v *.avi)",
        ]);
        if (res) chosen = Array.isArray(res) ? res[0] : res;
      } else {
        try {
          const electron = require("electron") as {
            dialog: { showOpenDialogSync(opts: unknown): string[] | undefined };
          };
          const res = electron.dialog.showOpenDialogSync({
            properties: ["openFile"],
            filters: [
              {
                name: "Videos",
                extensions: ["mp4", "mov", "webm", "mkv", "m4v", "avi"],
              },
            ],
          });
          if (res && res.length) chosen = res[0]!;
        } catch {
          chosen = null;
        }
      }
      if (!chosen) {
        return { ok: false as const };
      }
      const source = path.resolve(chosen);
      const ext = path.extname(source).toLowerCase();
      if (!VIDEO_EXTS.includes(ext as any)) {
        throw new ApiError("Eso no es un video.");
      }
      const videosDir = mgr().videosDir;
      fs.mkdirSync(videosDir, { recursive: true });
      const fileName = path.basename(source);
      let target = path.join(videosDir, fileName);
      if (path.resolve(target) !== path.resolve(source)) {
        if (fs.existsSync(target)) {
          const parsed = path.parse(fileName);
          let n = 2;
          while (fs.existsSync(target)) {
            target = path.join(videosDir, `${parsed.name} ${n}${parsed.ext}`);
            n += 1;
          }
        }
        fs.copyFileSync(source, target);
      }
      return { ok: true as const, video_path: target };
    },

    ex_profile() {
      return mgr().getProfile();
    },

    ex_profile_save(updates: Record<string, unknown> = {}) {
      const valid: Record<string, unknown> = {};
      if (typeof updates.goal === "string") {
        valid.goal = updates.goal;
      }
      if (updates.goal_note !== undefined) {
        valid.goal_note = String(updates.goal_note || "");
      }
      if (updates.health_limitations !== undefined) {
        valid.health_limitations = String(updates.health_limitations || "");
      }
      if (typeof updates.gender === "string") {
        valid.gender = updates.gender;
      }
      if (typeof updates.reminders === "boolean") {
        valid.reminders = updates.reminders;
      }
      if (updates.age !== undefined) {
        const a = updates.age === null || updates.age === "" ? null : Number(updates.age);
        valid.age = a !== null && Number.isFinite(a) && a > 0 && a < 130 ? Math.round(a) : null;
      }
      return mgr().saveProfile(valid);
    },

    ex_weight_add(date: string, weight: number | string) {
      const w = Number(weight);
      if (Number.isNaN(w) || w <= 0 || w > 500) {
        throw new ApiError("El peso debe ser un número válido en kg (ej. 75.4).");
      }
      const iso = String(date || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
        throw new ApiError("La fecha debe estar en formato AAAA-MM-DD.");
      }
      return mgr().addWeightEntry(iso, w);
    },

    ex_weight_remove(date: string) {
      const iso = String(date || "").trim();
      return mgr().removeWeightEntry(iso);
    },

    /**
     * What a Strong or Hevy CSV holds, before writing anything: how many workouts, the dates, and
     * each exercise name with the routine exercise it matches by name (or null).
     */
    ex_import_preview(text: string, unit: "kg" | "lb" = "kg") {
      const parsed = readCsv(text, unit);
      const all = mgr().exercises();
      const byName = new Map<string, { sets: number; workouts: number }>();
      for (const w of parsed.workouts) {
        for (const e of w.exercises) {
          const cur = byName.get(e.name) ?? { sets: 0, workouts: 0 };
          byName.set(e.name, { sets: cur.sets + e.sets.length, workouts: cur.workouts + 1 });
        }
      }
      const names = [...byName.entries()]
        .map(([name, n]) => {
          const match = all.find((e) => normalizeLibraryName(String(e.name ?? "")) === normalizeLibraryName(name));
          return { name, ...n, match: match ? String(match.id) : null };
        })
        .sort((a, b) => b.workouts - a.workouts || a.name.localeCompare(b.name));
      const dates = parsed.workouts.map((w) => w.date);
      return {
        source: parsed.source,
        workouts: parsed.workouts.length,
        first: dates[0] ?? null,
        last: dates[dates.length - 1] ?? null,
        skipped_rows: parsed.skippedRows,
        names,
      };
    },

    /**
     * Writes the CSV's history. `mapping` sends each name to a routine exercise id, to
     * "new:<day>" (created on that weekday) or to "skip". A day that already has a logged entry
     * for that exercise is left alone; sessions are added only where the day has none.
     */
    ex_import_apply(text: string, unit: "kg" | "lb" = "kg", mapping: Record<string, string> = {}) {
      const m = mgr();
      const parsed = readCsv(text, unit);
      const ids = new Map<string, string>();
      const created: string[] = [];
      for (const [name, target] of Object.entries(mapping)) {
        if (target.startsWith("new:")) {
          const day = target.slice(4);
          if (!(DAY_KEYS as readonly string[]).includes(day)) throw new ApiError(`Día inválido para «${name}».`);
          ids.set(name, String(m.addExercise(name, day, "", "", "", "").id));
          created.push(name);
        } else if (target !== "skip" && m.exercises().some((e) => e.id === target)) {
          ids.set(name, target);
        }
      }
      // Several workouts of one day can share an exercise: their sets go together.
      const perDay = new Map<string, { date: string; id: string; sets: ExerciseSet[]; notes: string[] }>();
      for (const w of parsed.workouts) {
        for (const e of w.exercises) {
          const id = ids.get(e.name);
          if (!id || e.sets.length === 0) continue;
          const key = `${w.date}|${id}`;
          const cur = perDay.get(key) ?? { date: w.date, id, sets: [], notes: [] };
          cur.sets.push(...e.sets);
          if (e.notes) cur.notes.push(e.notes);
          perDay.set(key, cur);
        }
      }
      let imported = 0;
      let kept = 0;
      const days = new Set<string>();
      for (const d of perDay.values()) {
        const existing = m.getLog(d.date).entries[d.id];
        if (existing?.done || (existing?.sets?.length ?? 0) > 0) {
          kept += 1;
          continue;
        }
        m.markDone(d.date, d.id, true, 0, 0, d.notes.join(" · "), d.sets.slice(0, 30));
        imported += 1;
        days.add(d.date);
      }
      let sessions = 0;
      for (const w of parsed.workouts) {
        if (days.has(w.date) && w.start && m.importSession(w.date, w.start, w.end)) sessions += 1;
      }
      return { imported, kept, days: days.size, sessions, created };
    },

    ex_routines() {
      return mgr().routines();
    },

    ex_routine_save(fields: Record<string, unknown> = {}) {
      try {
        return mgr().saveRoutine({
          id: typeof fields.id === "string" ? fields.id : undefined,
          name: String(fields.name ?? ""),
          exercise_ids: Array.isArray(fields.exercise_ids) ? fields.exercise_ids.map(String) : [],
        });
      } catch (e) {
        throw new ApiError((e as Error).message);
      }
    },

    ex_routine_remove(id: string) {
      return { ok: mgr().deleteRoutine(String(id || "")) };
    },

    ex_measure_add(values: Record<string, unknown> = {}) {
      try {
        return mgr().addMeasurement(values);
      } catch (e) {
        throw new ApiError((e as Error).message);
      }
    },

    ex_measure_remove(date: string) {
      return mgr().removeMeasurement(String(date || "").trim());
    },

    /** Picks an image and stores it as a progress photo of `date`. */
    ex_photo_pick(date: string) {
      const iso = String(date || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new ApiError("Fecha inválida.");
      if (app.window === null || app.window === undefined) {
        throw new ApiError("Solo disponible en la app de escritorio.");
      }
      let chosen: string | null = null;
      try {
        const electron = require("electron") as {
          dialog: { showOpenDialogSync(opts: unknown): string[] | undefined };
        };
        const res = electron.dialog.showOpenDialogSync({
          properties: ["openFile"],
          filters: [{ name: "Imágenes", extensions: PHOTO_EXTS.map((e) => e.slice(1)) }],
        });
        if (res && res.length) chosen = res[0]!;
      } catch {
        chosen = null;
      }
      if (!chosen) return { ok: false as const };
      try {
        return { ok: true as const, profile: mgr().addPhoto(iso, path.resolve(chosen)) };
      } catch (e) {
        throw new ApiError((e as Error).message);
      }
    },

    /** A recorded photo as a data URL the renderer can show without file access. */
    ex_photo_data(file: string) {
      const abs = mgr().photoPath(String(file || ""));
      if (!abs) throw new ApiError("Esa foto ya no existe.");
      const ext = path.extname(abs).toLowerCase().slice(1);
      const mime = ext === "jpg" ? "jpeg" : ext;
      return { url: `data:image/${mime};base64,${fs.readFileSync(abs).toString("base64")}` };
    },

    ex_photo_remove(file: string) {
      return mgr().removePhoto(String(file || ""));
    },
  };
}
