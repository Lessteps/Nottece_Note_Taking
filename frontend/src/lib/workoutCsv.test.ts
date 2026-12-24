import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { parseCsvDateTime, parseWorkoutCsv } from "./workoutCsv";

const STRONG = `Date;Workout Name;Duration;Exercise Name;Set Order;Weight;Reps;Distance;Seconds;Notes;Workout Notes;RPE
2024-01-15 08:30:00;Push;1h 5m;Bench Press (Barbell);W;40;10;0;0;;;
2024-01-15 08:30:00;Push;1h 5m;Bench Press (Barbell);1;80;8;0;0;"Felt strong; good";;8
2024-01-15 08:30:00;Push;1h 5m;Bench Press (Barbell);2;80;7;0;0;;;
2024-01-15 08:30:00;Push;1h 5m;Running;1;0;0;5;1560;;;
`;

const HEVY = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_lbs","reps","distance_km","duration_seconds","rpe"
"Legs","15 Jan 2024, 18:00","15 Jan 2024, 19:10","","Squat (Barbell)","","","0","warmup","135","5","","",""
"Legs","15 Jan 2024, 18:00","15 Jan 2024, 19:10","","Squat (Barbell)","","","1","normal","225","5","","","8.5"
"Legs","15 Jan 2024, 18:00","15 Jan 2024, 19:10","","Squat (Barbell)","","","2","failure","225","4","","",""
`;

describe("workout CSV import", () => {
  it("reads quoted cells with the delimiter inside and detects ; or ,", () => {
    expect(parseCsv('a;b\n"x;y";"say ""hi"""\n')).toEqual([["a", "b"], ["x;y", 'say "hi"']]);
    expect(parseCsv("a,b\r\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("reads the date formats of both apps", () => {
    expect(parseCsvDateTime("2024-01-15 08:30:00")).toBe("2024-01-15T08:30:00");
    expect(parseCsvDateTime("15 Jan 2024, 18:00")).toBe("2024-01-15T18:00:00");
    expect(parseCsvDateTime("hola")).toBeNull();
  });

  it("turns a Strong export into a workout with set kinds, RPE, cardio and its duration", () => {
    const p = parseWorkoutCsv(STRONG);
    expect(p.source).toBe("strong");
    expect(p.workouts).toHaveLength(1);
    const w = p.workouts[0]!;
    expect(w).toMatchObject({ date: "2024-01-15", start: "2024-01-15T08:30:00", end: "2024-01-15T09:35:00" });
    expect(w.exercises.map((e) => e.name)).toEqual(["Bench Press (Barbell)", "Running"]);
    expect(w.exercises[0]!.sets).toEqual([
      { weight: 40, reps: 10, kind: "warmup" },
      { weight: 80, reps: 8, rpe: 8 },
      { weight: 80, reps: 7 },
    ]);
    expect(w.exercises[0]!.notes).toBe("Felt strong; good");
    expect(w.exercises[1]!.sets).toEqual([{ weight: 0, reps: 0, duration_sec: 1560, distance_km: 5 }]);
  });

  it("converts Strong weights exported in pounds when told so", () => {
    const sets = parseWorkoutCsv(STRONG, "lb").workouts[0]!.exercises[0]!.sets;
    expect(sets[1]!.weight).toBe(36.29);
  });

  it("turns a Hevy export into kg from its weight_lbs column", () => {
    const p = parseWorkoutCsv(HEVY);
    expect(p.source).toBe("hevy");
    const w = p.workouts[0]!;
    expect(w).toMatchObject({ date: "2024-01-15", start: "2024-01-15T18:00:00", end: "2024-01-15T19:10:00" });
    expect(w.exercises[0]!.sets).toEqual([
      { weight: 61.23, reps: 5, kind: "warmup" },
      { weight: 102.06, reps: 5, rpe: 8.5 },
      { weight: 102.06, reps: 4, kind: "failure" },
    ]);
  });

  it("explains which files it can read", () => {
    expect(() => parseWorkoutCsv("a,b\n1,2")).toThrow("Strong");
  });
});
