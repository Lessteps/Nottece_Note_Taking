import { describe, expect, it } from "vitest";
import { nextInPracticeSession, nextInTopic } from "./practiceNavigation";
import type { StudyExerciseRef } from "./types";

const ref = (path: string): StudyExerciseRef => ({
  path, note_id: path, title: path, discipline: "programming", skill: "s", mode: "implement", difficulty: 1,
});

describe("nextInTopic", () => {
  const list = [ref("T/Ejercicios/a.md"), ref("T/Ejercicios/b.md"), ref("T/Ejercicios/c.md")];

  it("returns the exercise that follows the current one", () => {
    expect(nextInTopic(list, "T/Ejercicios/a.md")).toBe("T/Ejercicios/b.md");
  });

  it("returns an empty string after the last exercise", () => {
    expect(nextInTopic(list, "T/Ejercicios/c.md")).toBe("");
  });

  it("returns an empty string when the current exercise is not in the topic", () => {
    expect(nextInTopic(list, "Other/x.md")).toBe("");
    expect(nextInTopic([], "T/Ejercicios/a.md")).toBe("");
  });
});

describe("nextInPracticeSession", () => {
  it("returns null when no practice session is running, so the topic order applies", () => {
    expect(nextInPracticeSession("/vault", "T/Ejercicios/a.md")).toBeNull();
  });
});
