import { describe, expect, it } from "vitest";
import {
  buildGymGeneratePrompt,
  buildGymVerifyPrompt,
  buildInstantAdaptiveDrill,
  computeAdaptiveDifficulty,
  emptyGymState,
  parseGymDrillJson,
  parseGymGradeJson,
  pickNextAdaptiveSeed,
  type GymState,
} from "./skillGym";

describe("skillGym (Adaptive, 0-Repeat Deliberate Practice)", () => {
  it("never repeats a previously seen fingerprint on consecutive picks", () => {
    const state: GymState = emptyGymState();
    const keys = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const seed = pickNextAdaptiveSeed("frontend-ui", state);
      expect(keys.has(seed.fingerprintKey)).toBe(false);
      keys.add(seed.fingerprintKey);
      state.fingerprints.push({
        key: seed.fingerprintKey,
        trackId: seed.track.id,
        pattern: seed.pattern,
        domain: seed.domain,
        constraint: seed.constraint,
        difficulty: seed.difficulty,
        at: new Date().toISOString(),
      });
    }
    expect(keys.size).toBe(12);
  });

  it("applies Variation Theory to weak patterns and escalates difficulty after two 100/100 passes", () => {
    const state: GymState = {
      fingerprints: [],
      difficultyByTrack: { "python-logic": 1 },
      weakPatternByTrack: { "python-logic": "Frequency Map & Hashing" },
      completed: [
        {
          drillId: "g1",
          fingerprintKey: "k1",
          trackId: "python-logic",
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
          trackId: "python-logic",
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

    expect(computeAdaptiveDifficulty("python-logic", state)).toBe(2);
    const seed = pickNextAdaptiveSeed("python-logic", state);
    expect(seed.pattern).toBe("Frequency Map & Hashing");
    expect(seed.difficulty).toBe(2);
    expect(seed.variationReason).toContain("Variation Theory");
  });

  it("switches track in Interleaving mode and parses Web/API JSON payloads cleanly", () => {
    const state = emptyGymState();
    state.fingerprints.push({
      key: "python-logic::a::b::c",
      trackId: "python-logic",
      pattern: "a",
      domain: "b",
      constraint: "c",
      difficulty: 1,
      at: "2026-12-17",
    });

    const seed = pickNextAdaptiveSeed("python-logic", state, { interleaving: true });
    expect(seed.interleaved).toBe(true);
    expect(seed.track.id).not.toBe("python-logic");

    const prompt = buildGymGeneratePrompt(seed, state.fingerprints, "web");
    expect(prompt).toContain("Previously Seen Fingerprints");

    const drill = parseGymDrillJson(
      '```json\n{"title":"Navbar Pattern","statement":"Build a sticky navbar","rubric":["Semantic nav","WCAG AA"],"solution":"<nav/>"}\n```',
      seed,
    );
    expect(drill.title).toBe("Navbar Pattern");

    const vPrompt = buildGymVerifyPrompt(drill, "<nav>Home</nav>", "agent");
    expect(vPrompt).toContain("100/100");

    const grade = parseGymGradeJson('{"score":100,"verdict":"correct","rubric":[true,true],"errors":[],"feedback":"Great!"}');
    expect(grade.score).toBe(100);
    expect(grade.verdict).toBe("correct");

    const instant = buildInstantAdaptiveDrill(seed);
    expect(instant.rubric.length).toBeGreaterThanOrEqual(2);
  });
});
