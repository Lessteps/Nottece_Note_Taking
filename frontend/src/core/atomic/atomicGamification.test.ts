import { describe, expect, it } from "vitest";
import { computeAtomicGamification, xpRequiredForLevel } from "./atomicGamification";
import type { AtomicAreaTrack } from "./atomicTypes";

describe("computeAtomicGamification", () => {
  it("computes streak, freezes, daily XP, levels, Purple Mastery XP, and achievements", () => {
    const areas: AtomicAreaTrack[] = [
      {
        space: "Programación",
        area: "2.1 Python",
        totalAtoms: 1,
        masteredAtoms: 1,
        unresolvedErrors: 0,
        phases: [
          {
            id: "p01",
            order: 1,
            title: "Phase 01",
            folder: "Programación/_atomic/2.1 Python/Phase 01",
            area: "2.1 Python",
            space: "Programación",
            gate: "mastered",
            masteredAtoms: 1,
            totalAtoms: 1,
            unresolvedErrors: 0,
            atoms: [
              {
                id: "a01",
                order: 1,
                title: "print()",
                folder: "Programación/_atomic/2.1 Python/Phase 01/A01",
                atomFile: "Programación/_atomic/2.1 Python/Phase 01/A01/atom.md",
                phaseId: "p01",
                area: "2.1 Python",
                space: "Programación",
                language: "python",
                concept: "c",
                exampleCode: "print(1)",
                exampleLang: "python",
                exampleOutput: "1",
                exampleExplanation: "e",
                pitfall: "",
                prerequisites: [],
                exercises: [],
                gate: "mastered",
                masteredCount: 2,
                totalExercises: 2,
                unresolvedErrors: 0,
                purpleMastered: true,
                remediations: [
                  {
                    id: "r01",
                    order: 1,
                    title: "Fix sep",
                    folder: "Programación/_atomic/2.1 Python/Phase 01/A01/_remediation/R01",
                    atomFile: "Programación/_atomic/2.1 Python/Phase 01/A01/_remediation/R01/atom.md",
                    phaseId: "p01",
                    area: "2.1 Python",
                    space: "Programación",
                    language: "python",
                    concept: "c",
                    exampleCode: "print(1)",
                    exampleLang: "python",
                    exampleOutput: "1",
                    exampleExplanation: "e",
                    pitfall: "",
                    prerequisites: [],
                    exercises: [],
                    gate: "mastered",
                    masteredCount: 1,
                    totalExercises: 1,
                    unresolvedErrors: 0,
                    isRemediation: true,
                  },
                ],
              },
            ],
          },
        ],
      },
    ];

    const attempts = [
      { at: "2026-12-15T10:00:00", score: 100, hintsUsed: 0, seconds: 20 },
      { at: "2026-12-15T10:05:00", score: 100, hintsUsed: 0, seconds: 25 },
      { at: "2026-12-14T18:00:00", score: 100, hintsUsed: 0, seconds: 30 },
      { at: "2026-12-13T18:00:00", score: 100, hintsUsed: 0, seconds: 30 },
    ];

    const stats = computeAtomicGamification(areas, attempts, "2026-12-15");
    expect(stats.streakDays).toBe(3);
    expect(stats.activeToday).toBe(true);
    expect(stats.dailyXp).toBe(70); // 2 x 35 (perfect + no hints)
    expect(stats.dailyGoalPct).toBe(100);
    expect(stats.purpleMasteredAtoms).toBe(1);
    expect(stats.masteredRemediations).toBe(1);
    // 2*25 + 4*10 + 1*50 + 1*100 + 1*40 + 1*150 = 430 XP
    // Progressive curve: Lv1->2 needs 100, Lv2->3 needs 175 (total 275), Lv3->4 needs 300 -> Lv 3 (155/300)
    expect(stats.totalXp).toBe(430);
    expect(stats.level).toBe(3);
    expect(stats.xpIntoLevel).toBe(155);
    expect(stats.xpForNextLevel).toBe(300);
    expect(xpRequiredForLevel(1)).toBe(100);
    expect(xpRequiredForLevel(2)).toBe(175);
    expect(xpRequiredForLevel(3)).toBe(300);
    expect(xpRequiredForLevel(4)).toBe(475);
    // Max freezes expands to 3 at Level 3+ perk
    expect(stats.maxFreezes).toBe(3);
    expect(stats.weekDays).toHaveLength(7);
    expect(stats.weekDays[0]?.label).toBe("Mon");
    expect(stats.weekDays[6]?.label).toBe("Sun");
    expect(stats.perks.find((p) => p.level === 2)?.unlocked).toBe(true);
    expect(stats.perks.find((p) => p.level === 3)?.unlocked).toBe(true);
    expect(stats.perks.find((p) => p.level === 5)?.unlocked).toBe(false);
    expect(stats.achievements.find((a) => a.id === "streak-3")?.unlocked).toBe(true);
    expect(stats.achievements.find((a) => a.id === "streak-5")?.unlocked).toBe(false);
    expect(stats.achievements.find((a) => a.id === "purple-legend")?.unlocked).toBe(true);
    expect(stats.achievements.find((a) => a.id === "phase-finisher")?.unlocked).toBe(true);
  });

  it("awards 1 streak freeze every 5 consecutive days of streak", () => {
    const attempts = [
      { at: "2026-12-15T10:00:00", score: 100, hintsUsed: 0, seconds: 15 },
      { at: "2026-12-14T10:00:00", score: 100, hintsUsed: 0, seconds: 15 },
      { at: "2026-12-13T10:00:00", score: 100, hintsUsed: 0, seconds: 15 },
      { at: "2026-12-12T10:00:00", score: 100, hintsUsed: 0, seconds: 15 },
      { at: "2026-12-11T10:00:00", score: 100, hintsUsed: 0, seconds: 15 },
    ];
    const stats = computeAtomicGamification([], attempts, "2026-12-15");
    expect(stats.streakDays).toBe(5);
    expect(stats.streakFreezes).toBe(1);
    expect(stats.achievements.find((a) => a.id === "streak-5")?.unlocked).toBe(true);
  });
});
