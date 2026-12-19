import { describe, expect, it } from "vitest";
import { runPatternExerciseDeterministic } from "./allAreasGymRunner";
import {
  localDateFromIso,
  projectGymEvents,
  type ApprovedGymExercise,
  type GymEvent,
} from "./skillGymV3";
import { runSqlExerciseDeterministic } from "./sqlGymRunner";

function makePatternExercise(spec: Record<string, unknown>): ApprovedGymExercise {
  return {
    id: "pat_invalid_regex",
    title: "Invalid Regex Test",
    statement: "Test invalid regex handling.",
    categoryId: "frontend",
    subcategoryId: "html-css",
    skillIds: ["fe_html_semantics"],
    engineId: "browser",
    rank: "R0",
    sublevel: 1,
    difficultyTotal: 5,
    starterCode: "",
    hints: [],
    datasets: [
      {
        id: "ds1",
        visibility: "visible",
        label: "visible",
        seedSql: JSON.stringify(spec),
      },
    ],
    scaffoldingKind: "from_scratch",
    targetSeconds: 60,
    status: "approved",
  } as unknown as ApprovedGymExercise;
}

describe("Block B Skill Gym & runner regressions", () => {
  it("preserves date-only strings and converts ISO timestamps to local date", () => {
    expect(localDateFromIso("2026-12-17")).toBe("2026-12-17");

    const ts = "2026-12-19T02:30:00.000Z";
    const d = new Date(ts);
    const expected = `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    expect(localDateFromIso(ts)).toBe(expected);
  });

  it("promotes sublevel both when error_resolved arrives before and after attempt_recorded", () => {
    const skillId = "db.sql.select_where";
    const baseEvents: GymEvent[] = [
      {
        id: "e1",
        type: "error_opened",
        at: "2026-12-17T10:00:00.000Z",
        payload: { skillId, errorId: "err1" },
      },
    ];

    const resolvedBefore: GymEvent[] = [
      ...baseEvents,
      {
        id: "e2",
        type: "error_resolved",
        at: "2026-12-17T10:05:00.000Z",
        payload: { skillId, errorId: "err1" },
      },
      {
        id: "e3",
        type: "attempt_recorded",
        at: "2026-12-17T10:06:00.000Z",
        payload: { skillId, exerciseId: "ex1", deterministicPassed: true, seconds: 20, hintsUsed: 0, xpAwarded: 250 },
      },
    ];

    const resolvedAfter: GymEvent[] = [
      ...baseEvents,
      {
        id: "e2",
        type: "attempt_recorded",
        at: "2026-12-17T10:05:00.000Z",
        payload: { skillId, exerciseId: "ex1", deterministicPassed: true, seconds: 20, hintsUsed: 0, xpAwarded: 250 },
      },
      {
        id: "e3",
        type: "error_resolved",
        at: "2026-12-17T10:06:00.000Z",
        payload: { skillId, errorId: "err1" },
      },
    ];

    const pBefore = projectGymEvents(resolvedBefore).masteryBySkill[skillId]!;
    const pAfter = projectGymEvents(resolvedAfter).masteryBySkill[skillId]!;

    expect(pBefore.openErrorIds).toEqual([]);
    expect(pBefore.sublevel).toBeGreaterThan(1);
    expect(pAfter.openErrorIds).toEqual([]);
    expect(pAfter.sublevel).toBe(pBefore.sublevel);
    expect(pAfter.xp).toBe(pBefore.xp);
  });

  it("handles invalid regex specs in allAreasGymRunner without throwing", async () => {
    const ex = makePatternExercise({
      required: [{ label: "broken req", pattern: "[unclosed" }],
      forbidden: [{ label: "broken forb", pattern: "(unclosed" }],
    });

    const res = await runPatternExerciseDeterministic(ex, "<main>ok</main>");
    expect(res.passed).toBe(false);
    expect(res.datasetResults[0]?.error).toContain("Patrón inválido");
  });

  it("recovers shared PGlite session after an aborted transaction", async () => {
    const ex: ApprovedGymExercise = {
      id: "sql_tx_recovery",
      title: "Recovery",
      statement: "Select 1.",
      categoryId: "databases",
      subcategoryId: "sql-core",
      skillIds: ["db_select_where"],
      engineId: "postgres",
      rank: "R0",
      sublevel: 1,
      difficultyTotal: 5,
      starterCode: "",
      hints: [],
      datasets: [
        {
          id: "d1",
          visibility: "visible",
          label: "d1",
          seedSql: "SELECT 1;",
          expectedRows: [{ n: 1 }],
        },
      ],
      scaffoldingKind: "from_scratch",
      targetSeconds: 60,
      status: "approved",
    } as unknown as ApprovedGymExercise;

    const failed = await runSqlExerciseDeterministic(ex, "BEGIN; SELECT 1/0;");
    expect(failed.passed).toBe(false);

    const recovered = await runSqlExerciseDeterministic(ex, "SELECT 1 AS n;");
    expect(recovered.passed).toBe(true);
  });
});
