import { describe, expect, it } from "vitest";
import {
  buildAdaptiveDrillBatch,
  buildGymGeneratePrompt,
  buildGymVerifyPrompt,
  computeAdaptiveDifficulty,
  emptyGymState,
  parseGymDrillJson,
  parseGymGradeJson,
  pickNextAdaptiveSeed,
  type GymErrorSignal,
  type GymState,
} from "./skillGym";

describe("skillGym (3-Axis Adaptive, 0-Repeat, Error-Driven Deliberate Practice)", () => {
  it("never repeats a previously seen fingerprint on consecutive picks", () => {
    const state: GymState = emptyGymState();
    const keys = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const seed = pickNextAdaptiveSeed("frontend", state, { mediumId: "html-css" });
      expect(keys.has(seed.fingerprintKey)).toBe(false);
      keys.add(seed.fingerprintKey);
      state.fingerprints.push({
        key: seed.fingerprintKey,
        trackId: seed.track.id,
        pattern: seed.pattern,
        domain: seed.domain,
        constraint: seed.constraint,
        mediumId: seed.medium.id,
        difficulty: seed.difficulty,
        at: new Date().toISOString(),
      });
    }
    expect(keys.size).toBe(12);
  });

  it("escalates difficulty after two 100/100 passes and allows switching language/engine independently", () => {
    const state: GymState = {
      ...emptyGymState(),
      difficultyByTrack: { logic: 1 },
      weakPatternByTrack: { logic: "Frequency Map & Hashing" },
      completed: [
        {
          drillId: "g1",
          fingerprintKey: "k1",
          trackId: "logic",
          title: "t1",
          pattern: "Frequency Map & Hashing",
          difficulty: 1,
          score: 100,
          answer: "ok",
          feedback: "ok",
          completedAt: "2026-12-17",
        },
        {
          drillId: "g2",
          fingerprintKey: "k2",
          trackId: "logic",
          title: "t2",
          pattern: "Frequency Map & Hashing",
          difficulty: 1,
          score: 100,
          answer: "ok",
          feedback: "ok",
          completedAt: "2026-12-17",
        },
      ],
    };

    expect(computeAdaptiveDifficulty("logic", state)).toBe(2);
    const tsSeed = pickNextAdaptiveSeed("logic", state, { mediumId: "typescript" });
    expect(tsSeed.medium.id).toBe("typescript");
    expect(tsSeed.difficulty).toBe(2);

    const nosqlSeed = pickNextAdaptiveSeed("databases", state, { mediumId: "nosql-mongo" });
    expect(nosqlSeed.medium.lab).toBe("nosql");
  });

  it("prioritizes unresolved user errors in catalog Slots 1-2 and injects error context into prompts", () => {
    const state = emptyGymState();
    const errors: GymErrorSignal[] = [
      {
        id: "err_sql_null",
        category: "logical",
        topic: "LEFT JOIN NULL handling",
        discipline: "databases",
        skill: "LEFT JOIN con NULL y COALESCE",
        explanation: "Olvidó usar COALESCE y devolvió NULL en sumas sin órdenes.",
        fix_en: "Wrap SUM(...) in COALESCE(..., 0)",
        repeat_count: 3,
        last_seen: "2026-12-17",
      },
    ];

    const batch = buildAdaptiveDrillBatch("databases", state, {
      count: 6,
      mediumId: "postgresql",
      activeErrors: errors,
    });
    expect(batch).toHaveLength(6);
    expect(batch[0]!.isErrorRemediation).toBe(true);
    expect(batch[0]!.sourceError?.id).toBe("err_sql_null");
    expect(batch[0]!.sqlSeed).toContain("CREATE TABLE");

    const seed = pickNextAdaptiveSeed("databases", state, { mediumId: "postgresql", sourceError: errors[0] });
    const prompt = buildGymGeneratePrompt(seed, state.fingerprints, "web");
    expect(prompt).toContain("ACTIVE USER ERROR TO REMEDIATE");
    expect(prompt).toContain("COALESCE");

    const drill = parseGymDrillJson(
      '```json\n{"title":"Navbar Pattern","statement":"Build a sticky navbar","rubric":["Semantic nav","WCAG AA"],"solution":"<nav/>"}\n```',
      seed,
    );
    expect(drill.title).toBe("Navbar Pattern");

    const vPrompt = buildGymVerifyPrompt(drill, "SELECT 1;", "agent");
    expect(vPrompt).toContain("Navbar Pattern");

    const grade = parseGymGradeJson('{"score": 100, "verdict": "correct", "rubric": [true, true], "errors": [], "feedback": "Excelente"}');
    expect(grade.score).toBe(100);
    expect(grade.verdict).toBe("correct");
  });
});
