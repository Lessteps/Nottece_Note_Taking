// Coach de Entrenamiento IA para el módulo de Ejercicio.
//
// Mantiene conversaciones 100% aisladas del asistente de Notas en su propio
// directorio de almacenamiento, e inyecta dinámicamente el perfil corporal,
// rutinas y pesajes del vault en el System Prompt.

import { addDays, todayIso, weekday } from "../../core/dates.js";
import { foodRestrictions } from "../../core/foodRestrictions.js";
import { buildCoachSystemPrompt, type ExercisePerformanceEntry } from "../../core/exerciseCoachPrompt.js";
import type { BodyProfile, ExerciseGoal } from "../../lib/exerciseTypes.js";
import type { LibraryUserEntry } from "../../lib/libraryTypes.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";
import { moduleChat } from "../moduleChat.js";
import type { ExerciseManager } from "../../core/exerciseManager.js";
import { bestSet, e1rm, entrySets, setsVolume, type ExerciseSet } from "../../lib/exerciseSets.js";

export interface CoachContextResult {
  profile: BodyProfile;
  exercisesCount: number;
  currentWeight: number | null;
  goal: ExerciseGoal;
  recentSessionsCount?: number;
  customLibraryCount?: number;
}

/** "C 40×10, 60×10, 62.5×8": every set, warm-ups marked, as the coach reads it. */
function setsLine(sets: ExerciseSet[]): string {
  const tag: Record<string, string> = { warmup: "C ", failure: "F ", drop: "D " };
  return sets.map((s) => `${s.kind ? tag[s.kind] ?? "" : ""}${s.weight > 0 ? `${s.weight}×${s.reps}` : `PC×${s.reps}`}`).join(", ");
}

/**
 * The last 30 days of training for the coach: per exercise, its latest logged day with every set,
 * the best set, its estimated 1RM and the real volume; plus how many of the last 14 days trained.
 */
export function recentTraining(
  mgr: ExerciseManager,
  today: Date,
): { recentPerformances: ExercisePerformanceEntry[]; recentCompletedSessions: number } {
  const recentPerformances: ExercisePerformanceEntry[] = [];
  const seen = new Set<string>();
  const names = new Map(mgr.exercises().map((e) => [String(e.id), String(e.name || e.id)]));
  let recentCompletedSessions = 0;
  try {
    for (let i = 0; i < 30; i++) {
      const d = addDays(today, -i);
      let dayHasDone = false;
      for (const [exId, entry] of Object.entries(mgr.getLog(d).entries)) {
        const sets = entrySets(entry);
        if (!entry?.done && sets.length === 0) continue;
        dayHasDone = true;
        if (seen.has(exId)) continue;
        seen.add(exId);
        const best = bestSet(sets);
        const value = best ? e1rm(best.weight, best.reps) : null;
        recentPerformances.push({
          exerciseId: exId,
          name: names.get(exId) ?? exId,
          date: todayIso(d),
          weight: best?.weight ?? 0,
          reps: best?.reps ?? 0,
          e1rm: value === null ? undefined : Math.round(value * 10) / 10,
          sets: sets.length > 1 || sets.some((s) => s.kind) ? setsLine(sets) : undefined,
          volume: sets.length > 0 ? Math.round(setsVolume(sets) * 10) / 10 : undefined,
        });
      }
      if (dayHasDone && i < 14) recentCompletedSessions += 1;
    }
  } catch {
    /* sin historial de cargas */
  }
  return { recentPerformances, recentCompletedSessions };
}

export function exerciseCoachApi(app: AppState) {
  const systemPrompt = (): string => {
    const { exercise: mgr, nutritionIntegration: nutrition } = app.mgrs();
    const profile = mgr.getProfile();
    const exercises = mgr.exercises();
    let streak = 0;
    const today = new Date();
    try {
      const dueIds = (d: Date) => mgr.exercisesOn(d).map((e) => e.id);
      for (let i = 0; i < 30; i++) {
        const d = addDays(today, -i);
        const due = dueIds(d);
        if (!due.length) continue;
        const log = mgr.getLog(d);
        const done = due.filter((id) => log.isDone(id)).length;
        if (done > 0) streak += 1;
        else if (i > 0) break;
      }
    } catch {
      /* sin racha calculada */
    }

    // Progreso profundo: últimas cargas levantadas por ejercicio y sesiones recientes.
    const { recentPerformances, recentCompletedSessions } = recentTraining(mgr, today);

    // Biblioteca: catálogo Workout Guide + biblioteca propia
    const librarySummary: string[] = [
      "Catálogo Workout Guide: 302 ejercicios con biomecánica, músculos (pecho, espalda, hombros, bíceps, tríceps, cuádriceps, isquiotibiales, glúteos, gemelos, core) y equipo (barra, mancuernas, polea, máquina, peso corporal).",
    ];
    try {
      const customLib: LibraryUserEntry[] = app.mgrs().library.entries();
      if (customLib.length > 0) {
        const sample = customLib.slice(0, 8).map((c: LibraryUserEntry) => c.name).join(", ");
        librarySummary.push(`Ejercicios personalizados en tu biblioteca (${customLib.length}): ${sample}.`);
      }
    } catch {
      /* sin biblioteca propia */
    }

    // Volumen muscular semanal de la rutina y cumplimiento
    const weeklyVolume: import("../../core/exerciseCoachPrompt.js").WeeklyVolumeReportItem[] = [];
    try {
      const todayObj = new Date();
      const mondayOffset = weekday(todayObj);
      const monday = addDays(todayObj, -mondayOffset);
      const doneExIds = new Set<string>();

      for (let i = 0; i <= 6; i++) {
        const dayDate = addDays(monday, i);
        const log = mgr.getLog(dayDate);
        if (log && log.entries) {
          for (const [id, e] of Object.entries(log.entries)) {
            if ((e as any)?.done) doneExIds.add(id);
          }
        }
      }

      const buckets: Record<string, { planned: number; done: number }> = {
        Pecho: { planned: 0, done: 0 },
        Espalda: { planned: 0, done: 0 },
        Piernas: { planned: 0, done: 0 },
        Hombros: { planned: 0, done: 0 },
        Brazos: { planned: 0, done: 0 },
        Core: { planned: 0, done: 0 },
      };

      const inferGroups = (name: string, muscles?: any): string[] => {
        const res = new Set<string>();
        const mList: string[] = [];
        if (Array.isArray(muscles)) mList.push(...muscles);
        else if (muscles && typeof muscles === "object") {
          if (Array.isArray(muscles.primary)) mList.push(...muscles.primary);
          if (Array.isArray(muscles.secondary)) mList.push(...muscles.secondary);
        }
        for (const m of mList) {
          if (m === "pectoral") res.add("Pecho");
          if (["lats", "trapezius", "lower-back"].includes(m)) res.add("Espalda");
          if (["quads", "hamstrings", "glutes", "calves", "adductors", "abductors"].includes(m)) res.add("Piernas");
          if (["deltoid-front", "deltoid-rear", "neck"].includes(m)) res.add("Hombros");
          if (["biceps", "triceps", "forearm"].includes(m)) res.add("Brazos");
          if (["abs", "obliques"].includes(m)) res.add("Core");
        }
        if (res.size > 0) return Array.from(res);
        const n = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        if (/banca|pecho|fondos|apertura|flexion/.test(n)) res.add("Pecho");
        if (/espalda|remo|dominada|jalon|dorsal|peso muerto/.test(n)) res.add("Espalda");
        if (/sentadilla|prensa|cuadricep|femoral|pierna|gemelo|zancada|gluteo|hip thrust/.test(n)) res.add("Piernas");
        if (/hombro|militar|elevacion|deltoide/.test(n)) res.add("Hombros");
        if (/bicep|tricep|curl|martillo|frances/.test(n)) res.add("Brazos");
        if (/abdomen|abs|plancha|crunch|core/.test(n)) res.add("Core");
        if (res.size === 0) res.add("Pecho");
        return Array.from(res);
      };

      for (const ex of exercises) {
        const sr = String(ex.series_reps || "");
        const match = sr.match(/^(\d+)\s*[*xX×]\s*\d+/) || sr.match(/^(\d+)/);
        const sets = match ? Number(match[1]) : 3;
        const grps = inferGroups(String(ex.name || ""), (ex as any).muscles);
        const isDone = doneExIds.has(ex.id);
        for (const g of grps) {
          if (buckets[g]) {
            buckets[g]!.planned += sets;
            if (isDone) buckets[g]!.done += sets;
          }
        }
      }

      for (const [group, b] of Object.entries(buckets)) {
        let levelLabel = "Mantenimiento (<6 series)";
        if (b.planned >= 20) levelLabel = "Volumen alto (>20 series)";
        else if (b.planned >= 10) levelLabel = "Óptimo hipertrofia (10-20 series)";
        else if (b.planned >= 6) levelLabel = "Estímulo base (6-9 series)";

        weeklyVolume.push({
          group,
          plannedSets: b.planned,
          completedSets: b.done,
          levelLabel,
        });
      }
    } catch {
      /* sin volumen */
    }

    return buildCoachSystemPrompt({
      profile,
      exercises: exercises.map((e) => ({
        day: String(e.day || ""),
        name: String(e.name || ""),
        series_reps: String(e.series_reps || ""),
        rest: String(e.rest || ""),
      })),
      streak,
      recentPerformances,
      recentCompletedSessions,
      librarySummary,
      weeklyVolume,
      foodRestrictions: nutrition ? foodRestrictions(nutrition.getProfile()) : null,
    });
  };

  const chat = moduleChat(app, {
    prefix: "ex_coach",
    module: "ejercicio",
    name: "Coach de Entrenamiento",
    untitled: "Consulta de entrenamiento",
    dir: () => AppConfig.get_exercise_coach_conversations_dir(),
    systemPrompt,
  });

  return {
    ex_coach_context(): CoachContextResult {
      const mgr = app.mgrs().exercise;
      const profile = mgr.getProfile();
      const exercises = mgr.exercises();
      const history = [...profile.weight_history].sort((a, b) => a.date.localeCompare(b.date));
      const lastWeight = history.length ? history[history.length - 1]!.weight : null;

      let recentSessionsCount = 0;
      const today = new Date();
      try {
        for (let i = 0; i < 14; i++) {
          const d = addDays(today, -i);
          const log = mgr.getLog(d);
          const hasDone = Object.values(log.entries).some((e: any) => e?.done || (e?.weight > 0 && e?.reps > 0));
          if (hasDone) recentSessionsCount += 1;
        }
      } catch {
        /* sin logs */
      }

      let customLibraryCount = 0;
      try {
        customLibraryCount = app.mgrs().library.entries().length;
      } catch {
        /* sin biblioteca propia */
      }

      return {
        profile,
        exercisesCount: exercises.length,
        currentWeight: lastWeight,
        goal: profile.goal,
        recentSessionsCount,
        customLibraryCount,
      };
    },

    ...chat.methods,
    _shutdown_exercise_coach: chat.shutdown,
  };
}
