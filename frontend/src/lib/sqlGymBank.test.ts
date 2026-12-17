import { describe, expect, it } from "vitest";
import {
  computeCategoryProgress,
  computeDeterministicXp,
  computePlacementAssignments,
  computeSkillDecay,
  computeUnifiedStreak,
  GYM_SKILLS,
  isEngineCompatibleWithSkill,
  projectGymEvents,
  type GymEvent,
} from "./skillGymV3";
import { SQL_VERTICAL_SLICE_BANK } from "./sqlGymBank";
import { runSqlContentGate } from "./sqlGymRunner";

describe("SQL Vertical Slice Bank (99 exercises) & PGlite Content Gate", () => {
  it("contains 165 unique R0-R3 exercises (60 R0, 45 R1, 54 R2, 6 R3) with >=2 datasets each", () => {
    expect(SQL_VERTICAL_SLICE_BANK).toHaveLength(165);
    const r0 = SQL_VERTICAL_SLICE_BANK.filter((e) => e.rank === "R0");
    const r1 = SQL_VERTICAL_SLICE_BANK.filter((e) => e.rank === "R1");
    const r2 = SQL_VERTICAL_SLICE_BANK.filter((e) => e.rank === "R2");
    const r3 = SQL_VERTICAL_SLICE_BANK.filter((e) => e.rank === "R3");
    expect(r0).toHaveLength(60);
    expect(r1).toHaveLength(45);
    expect(r2).toHaveLength(54);
    expect(r3).toHaveLength(6);

    const fps = new Set(SQL_VERTICAL_SLICE_BANK.map((e) => e.fingerprintKey));
    expect(fps.size).toBe(165);

    for (const ex of SQL_VERTICAL_SLICE_BANK) {
      expect(ex.datasets.length).toBeGreaterThanOrEqual(2);
      expect(ex.datasets.some((d) => d.visibility === "visible")).toBe(true);
      expect(ex.datasets.some((d) => d.visibility === "hidden")).toBe(true);
    }
  });

  it("passes the real PGlite Content Gate across all 10 SQL skills (reference PASS, buggy FAIL, anti-hardcoding)", async () => {
    const dbSkills = GYM_SKILLS.filter((s) => s.categoryId === "databases" && s.minRank !== "R3" && s.minRank !== "R4");
    expect(dbSkills).toHaveLength(10);

    for (const skill of dbSkills) {
      const sample = SQL_VERTICAL_SLICE_BANK.find((e) => e.skillIds[0] === skill.id)!;
      expect(sample).toBeTruthy();
      const report = await runSqlContentGate(sample);
      expect(report.passed, `Gate failed for ${skill.id}: ${report.errorLog}`).toBe(true);
      expect(report.referencePassedAll).toBe(true);
      expect(report.buggyFailedAtLeastOne).toBe(true);
      expect(report.hardcodedVisibleRejected).toBe(true);
    }
  }, 60000);

  it("enforces Skill × Engine compatibility, deterministic XP anti-farming, decay, placement inference, and unified streak", () => {
    expect(isEngineCompatibleWithSkill("db.sql.select_where", "pglite")).toBe(true);
    expect(isEngineCompatibleWithSkill("db.sql.select_where", "git-cli")).toBe(false);
    expect(isEngineCompatibleWithSkill("tool.git.safe_branch", "pglite")).toBe(false);

    // Deterministic XP & Anti-farming (raised R0=50, R1=80, R2=120)
    expect(computeDeterministicXp({ exerciseRank: "R1", userSkillRank: "R1", hintsUsed: 0, weeklyRepeatsOfPattern: 0 })).toBe(80);
    expect(computeDeterministicXp({ exerciseRank: "R0", userSkillRank: "R2", hintsUsed: 0, weeklyRepeatsOfPattern: 0 })).toBe(8); // round(50 * 0.15)
    expect(computeDeterministicXp({ exerciseRank: "R1", userSkillRank: "R1", hintsUsed: 0, weeklyRepeatsOfPattern: 3 })).toBe(0); // repeated 3+ times

    // Conservative placement inference
    const assigned = computePlacementAssignments("databases", [
      { skillId: "db.sql.left_join_null", rank: "R2", passed: true },
    ]);
    expect(assigned["db.sql.left_join_null"]?.rank).toBe("R2");
    expect(assigned["db.sql.inner_join"]?.rank).toBe("R1");
    expect(assigned["db.sql.inner_join"]?.strength).toBe(70);
    expect(assigned["db.sql.ddl_constraints"]?.rank).toBe("R0"); // unassessed stays R0·1

    // Event projection + Decay + Blocking error + Unified streak
    const events: GymEvent[] = [
      {
        id: "e1",
        type: "attempt_recorded",
        at: "2026-12-01T10:00:00Z",
        payload: { skillId: "db.sql.select_where", exerciseId: "sql_r0_select_where_1", deterministicPassed: true, seconds: 45, hintsUsed: 0, xpAwarded: 20 },
      },
      {
        id: "e2",
        type: "error_opened",
        at: "2026-12-01T10:05:00Z",
        payload: { skillId: "db.sql.select_where", errorId: "err_det_1" },
      },
    ];
    const proj = projectGymEvents(events);
    expect(proj.masteryBySkill["db.sql.select_where"]?.openErrorIds).toContain("err_det_1");

    // 14 days later -> nextReviewDate was Dec 4, so 10 days overdue -> strength 100 - 50 = 50 (< 60 blocks exam!)
    const { strength, review } = computeSkillDecay(proj.masteryBySkill["db.sql.select_where"]!, "2026-12-14");
    expect(strength).toBe(50);
    expect(review?.status).toBe("overdue");

    const catProg = computeCategoryProgress("databases", proj, "2026-12-14");
    expect(catProg.exam.unlocked).toBe(false);
    expect(catProg.exam.blockingReasons.some((r) => r.includes("decaído"))).toBe(true);

    const streak = computeUnifiedStreak({
      gymActiveDates: ["2026-12-16", "2026-12-17"],
      gymDailyXpByDate: { "2026-12-17": 35 },
      atomicActiveDates: ["2026-12-15"],
      atomicDailyXp: 50,
      todayIso: "2026-12-17",
    });
    expect(streak.streakDays).toBe(3);
    expect(streak.gymTodayXp).toBe(35);
    expect(streak.atomicTodayXp).toBe(50);
  });
});
