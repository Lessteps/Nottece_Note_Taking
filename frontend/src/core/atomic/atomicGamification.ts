/**
 * Pure deterministic Gamification Engine for Atomic Learning (System A).
 * - Daily Streak + Mon–Sun weekly calendar strip
 * - 1 Streak Freeze earned every 5 days of streak (max 2, or 3 at Level 3+)
 * - Progressive XP level curve (scales in difficulty each level)
 * - Level Perks (concrete benefits unlocked at Levels 2, 3, 5, 7, 10)
 * - Deterministic Achievements
 */

import type {
  AtomicAchievement,
  AtomicAreaTrack,
  AtomicGamificationStats,
  AtomicLevelPerk,
  AtomicWeekDayStatus,
} from "./atomicTypes";

export interface GamificationAttemptSample {
  at: string; // ISO datetime
  score: number;
  hintsUsed?: number;
  seconds?: number;
}

const DAILY_GOAL_XP = 50;
const WEEKLY_GOAL_XP = 300;
const FREEZE_STREAK_STEP = 5;
const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Progressive XP required to advance from `level` to `level + 1` (Lv1: 100, Lv2: 175, Lv3: 300, Lv4: 475...). */
export function xpRequiredForLevel(level: number): number {
  const n = Math.max(1, Math.trunc(level)) - 1;
  return 100 + n * 50 + n * n * 25;
}

export function computeLevelFromXp(totalXp: number): {
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  levelPct: number;
} {
  let level = 1;
  let remaining = Math.max(0, Math.floor(totalXp));
  while (true) {
    const req = xpRequiredForLevel(level);
    if (remaining < req) {
      return {
        level,
        xpIntoLevel: remaining,
        xpForNextLevel: req,
        levelPct: Math.min(100, Math.round((remaining / req) * 100)),
      };
    }
    remaining -= req;
    level += 1;
  }
}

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

/** Build the Monday -> Sunday calendar week containing `todayKey`. */
function buildCurrentWeekDays(todayKey: string, activeDays: ReadonlySet<string>): AtomicWeekDayStatus[] {
  const [y, m, d] = todayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
  // JS getUTCDay(): Sun=0, Mon=1..Sat=6 -> convert to Mon=0..Sun=6
  const monOffset = (dt.getUTCDay() + 6) % 7;
  const mondayKey = addDaysUtc(todayKey, -monOffset);
  return WEEKDAY_LABELS.map((label, idx) => {
    const dayKey = addDaysUtc(mondayKey, idx);
    return {
      dayKey,
      label,
      active: activeDays.has(dayKey),
      isToday: dayKey === todayKey,
      isPast: dayKey < todayKey,
    };
  });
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

  const weekDays = buildCurrentWeekDays(todayKey, activeDays);
  const weeklyActiveDays = weekDays.filter((d) => d.active).length;

  // Compute daily streak (if not active today yet, streak still alive if active yesterday)
  const activeToday = activeDays.has(todayKey);
  let streakDays = 0;
  let cursor = activeToday ? todayKey : addDaysUtc(todayKey, -1);
  while (activeDays.has(cursor)) {
    streakDays += 1;
    cursor = addDaysUtc(cursor, -1);
  }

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

  const baseTotalXp =
    masteredExercises * 25 +
    noHintPerfectCount * 10 +
    masteredAtoms * 50 +
    purpleMasteredAtoms * 100 +
    masteredRemediations * 40 +
    masteredPhases * 150;

  // Compute level on progressive curve; Level 5+ unlocks a 1.15x XP multiplier
  const prelim = computeLevelFromXp(baseTotalXp);
  const totalXp = prelim.level >= 5 ? Math.round(baseTotalXp * 1.15) : baseTotalXp;
  const { level, xpIntoLevel, xpForNextLevel, levelPct } = computeLevelFromXp(totalXp);

  // Freezes: 1 earned every 5 days of streak; max 2 (increases to 3 at Level 3+)
  const maxFreezes = level >= 3 ? 3 : 2;
  const streakFreezes = Math.min(maxFreezes, Math.floor(streakDays / FREEZE_STREAK_STEP));
  const dailyGoalPct = Math.min(100, Math.round((dailyXp / DAILY_GOAL_XP) * 100));

  const perks: AtomicLevelPerk[] = [
    {
      level: 2,
      title: "Quick Hint Shield",
      description: "Your first hint on any exercise carries zero XP penalty.",
      unlocked: level >= 2,
    },
    {
      level: 3,
      title: "Extra Freeze Slot",
      description: "Increases max Streak Freezes from 2 to 3.",
      unlocked: level >= 3,
    },
    {
      level: 5,
      title: "1.15× XP Multiplier",
      description: "Earn +15% bonus XP across all mastered exercises & Purple Mastery.",
      unlocked: level >= 5,
    },
    {
      level: 7,
      title: "Penalty Recovery Boost",
      description: "Reduces failed-lesson penalty recovery from 2× to 1 extra drill.",
      unlocked: level >= 7,
    },
    {
      level: 10,
      title: "Master Architect Emblem",
      description: "Displays a verified Master emblem on your GitHub Portfolio.",
      unlocked: level >= 10,
    },
  ];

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
      id: "streak-5",
      title: "5-Day Freeze Earner",
      description: "Keep a 5-day streak (earns 1 Streak Freeze).",
      unlocked: streakDays >= 5,
      progress: `${Math.min(5, streakDays)}/5d`,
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
      description: "Complete 1 Atom at Extensive Review (Purple) level.",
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
    maxFreezes,
    activeToday,
    dailyXp,
    dailyGoalXp: DAILY_GOAL_XP,
    dailyGoalPct,
    weeklyActiveDays,
    weeklyXp,
    weeklyGoalXp: WEEKLY_GOAL_XP,
    weekDays,
    totalXp,
    level,
    xpIntoLevel,
    xpForNextLevel,
    levelPct,
    masteredAtoms,
    purpleMasteredAtoms,
    masteredRemediations,
    perks,
    achievements,
  };
}
