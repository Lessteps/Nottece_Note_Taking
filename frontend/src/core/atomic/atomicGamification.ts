/**
 * Pure deterministic Gamification Engine for Atomic Learning (System A).
 * Derives Daily Streak, Streak Freezes, XP, Levels, Weekly Challenge, and Achievements
 * directly from recorded attempts and scanned Atomic units — zero extra database needed.
 */

import type { AtomicAreaTrack, AtomicGamificationStats, AtomicAchievement } from "./atomicTypes";

export interface GamificationAttemptSample {
  at: string; // ISO datetime
  score: number;
  hintsUsed?: number;
  seconds?: number;
}

const DAILY_GOAL_XP = 50;
const WEEKLY_GOAL_XP = 300;
const XP_PER_LEVEL = 150;

function toLocalDayKey(iso: string): string | null {
  if (!iso || typeof iso !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(iso.trim());
  return m ? m[1]! : null;
}

function addDaysUtc(dayKey: string, delta: number): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) + delta * 86_400_000);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function todayLocalDayKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function computeAtomicGamification(
  areas: readonly AtomicAreaTrack[],
  attempts: readonly GamificationAttemptSample[],
  todayKey = todayLocalDayKey(),
): AtomicGamificationStats {
  const activeDays = new Set<string>();
  let dailyXp = 0;
  let weeklyXp = 0;
  let noHintPerfectCount = 0;
  let totalPerfectAttempts = 0;
  const weekStartKey = addDaysUtc(todayKey, -6);

  for (const att of attempts) {
    const day = toLocalDayKey(att.at);
    if (!day) continue;
    activeDays.add(day);
    const passed = Number(att.score) >= 100;
    const noHint = passed && (Number(att.hintsUsed) || 0) === 0;
    const earned = passed ? (noHint ? 35 : 25) : 5;
    if (passed) totalPerfectAttempts += 1;
    if (noHint) noHintPerfectCount += 1;
    if (day === todayKey) dailyXp += earned;
    if (day >= weekStartKey && day <= todayKey) weeklyXp += earned;
  }

  // Count weekly active days (last 7 days including today)
  let weeklyActiveDays = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    if (activeDays.has(addDaysUtc(todayKey, -offset))) weeklyActiveDays += 1;
  }

  // Compute daily streak (if not active today yet, streak still alive if active yesterday)
  const activeToday = activeDays.has(todayKey);
  let streakDays = 0;
  let cursor = activeToday ? todayKey : addDaysUtc(todayKey, -1);
  while (activeDays.has(cursor)) {
    streakDays += 1;
    cursor = addDaysUtc(cursor, -1);
  }
  const streakFreezes = Math.min(2, Math.floor(streakDays / 7));

  // Aggregate structural XP from mastered exercises, atoms, purple mastery, remediations, capstones
  let masteredExercises = 0;
  let masteredAtoms = 0;
  let purpleMasteredAtoms = 0;
  let masteredRemediations = 0;
  let masteredPhases = 0;

  for (const area of areas) {
    for (const phase of area.phases) {
      if (phase.gate === "mastered") masteredPhases += 1;
      for (const atom of phase.atoms) {
        masteredExercises += atom.masteredCount;
        if (atom.gate === "mastered") masteredAtoms += 1;
        if (atom.purpleMastered) purpleMasteredAtoms += 1;
        for (const rem of atom.remediations ?? []) {
          if (rem.gate === "mastered") masteredRemediations += 1;
        }
      }
    }
  }

  const totalXp =
    masteredExercises * 25 +
    noHintPerfectCount * 10 +
    masteredAtoms * 50 +
    purpleMasteredAtoms * 100 +
    masteredRemediations * 40 +
    masteredPhases * 150;

  const level = Math.floor(totalXp / XP_PER_LEVEL) + 1;
  const xpIntoLevel = totalXp % XP_PER_LEVEL;
  const xpForNextLevel = XP_PER_LEVEL;
  const levelPct = Math.round((xpIntoLevel / xpForNextLevel) * 100);
  const dailyGoalPct = Math.min(100, Math.round((dailyXp / DAILY_GOAL_XP) * 100));

  const achievements: AtomicAchievement[] = [
    {
      id: "first-100",
      title: "First 100/100",
      description: "Master your very first Atomic exercise.",
      unlocked: masteredExercises >= 1 || totalPerfectAttempts >= 1,
      progress: `${Math.min(1, masteredExercises)}/1`,
    },
    {
      id: "streak-3",
      title: "3-Day Flame",
      description: "Practice 3 days in a row.",
      unlocked: streakDays >= 3,
      progress: `${Math.min(3, streakDays)}/3d`,
    },
    {
      id: "streak-7",
      title: "7-Day Unstoppable",
      description: "Keep a 7-day streak (earns 1 Streak Freeze).",
      unlocked: streakDays >= 7,
      progress: `${Math.min(7, streakDays)}/7d`,
    },
    {
      id: "error-hunter",
      title: "Error Hunter",
      description: "Resolve 3 error-practice sub-paths (N.1).",
      unlocked: masteredRemediations >= 3,
      progress: `${Math.min(3, masteredRemediations)}/3`,
    },
    {
      id: "purple-legend",
      title: "Purple Mastery",
      description: "Complete 1 Atom at Purple Mastery level.",
      unlocked: purpleMasteredAtoms >= 1,
      progress: `${Math.min(1, purpleMasteredAtoms)}/1`,
    },
    {
      id: "zero-hint-pro",
      title: "No-Hint Precision",
      description: "Score 100/100 five times without using hints.",
      unlocked: noHintPerfectCount >= 5,
      progress: `${Math.min(5, noHintPerfectCount)}/5`,
    },
    {
      id: "phase-finisher",
      title: "Phase Finisher",
      description: "Master every Atom in a full Phase.",
      unlocked: masteredPhases >= 1,
      progress: `${Math.min(1, masteredPhases)}/1`,
    },
  ];

  return {
    streakDays,
    streakFreezes,
    activeToday,
    dailyXp,
    dailyGoalXp: DAILY_GOAL_XP,
    dailyGoalPct,
    weeklyActiveDays,
    weeklyXp,
    weeklyGoalXp: WEEKLY_GOAL_XP,
    totalXp,
    level,
    xpIntoLevel,
    xpForNextLevel,
    levelPct,
    masteredAtoms,
    purpleMasteredAtoms,
    masteredRemediations,
    achievements,
  };
}
