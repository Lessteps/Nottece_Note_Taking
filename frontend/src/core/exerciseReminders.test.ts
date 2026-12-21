import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExerciseManager } from "./exerciseManager";
import { computeExerciseReminders, remindersToAnnounce, streakBefore } from "./exerciseReminders";

let dir: string;
let em: ExerciseManager;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "exrem-"));
  em = new ExerciseManager(dir);
  // Monday and Wednesday are training days; the rest are rest days.
  em.addExercise("Sentadilla", "lunes", "", "3x5", "", "");
  em.addExercise("Press banca", "miercoles", "", "3x5", "", "");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const mon = (day: number, hour = 12) => new Date(2026, 9, day, hour); // October 2026: the 5th, 12th and 19th are Mondays

describe("exercise reminders", () => {
  it("nudges on a training day with nothing done, from the evening on, once per day", () => {
    expect(computeExerciseReminders(em, mon(19, 12))).toEqual([]);
    const evening = computeExerciseReminders(em, mon(19, 18));
    expect(evening).toEqual([
      expect.objectContaining({ id: "train:2026-10-19", kind: "training_day", title: "Hoy toca entrenar" }),
    ]);
    expect(evening[0]!.body).toContain("Sentadilla");
    expect(remindersToAnnounce(evening, { "train:2026-10-19": "2026-10-19" })).toEqual([]);
  });

  it("says nothing on a rest day or once something is done", () => {
    expect(computeExerciseReminders(em, new Date(2026, 9, 20, 21))).toEqual([]); // Tuesday
    em.markDone(new Date(2026, 9, 19), em.exercisesForDay("lunes")[0]!.id, true);
    expect(computeExerciseReminders(em, mon(19, 21))).toEqual([]);
  });

  it("warns at night when a streak of 2+ training days would break", () => {
    const sq = em.exercisesForDay("lunes")[0]!.id;
    const bp = em.exercisesForDay("miercoles")[0]!.id;
    em.markDone(new Date(2026, 9, 12), sq, true); // Mon
    em.markDone(new Date(2026, 9, 14), bp, true); // Wed (Tue is a rest day: skipped)
    expect(streakBefore(em, new Date(2026, 9, 19))).toBe(2);
    const night = computeExerciseReminders(em, mon(19, 21)).map((r) => r.id);
    expect(night).toEqual(["train:2026-10-19", "streak:2026-10-19"]);
    expect(computeExerciseReminders(em, mon(19, 18)).map((r) => r.id)).toEqual(["train:2026-10-19"]);
  });

  it("stays quiet when reminders are turned off", () => {
    em.saveProfile({ reminders: false });
    expect(computeExerciseReminders(em, mon(19, 21))).toEqual([]);
  });
});
