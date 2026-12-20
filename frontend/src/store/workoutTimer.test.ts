// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

const invoke = vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ ok: true, pct: 0 }));
(window as unknown as { nv: unknown }).nv = { invoke };

import { parseSeriesCount, useWorkoutTimer } from "./workoutTimer";
import { onSetsSaved } from "../lib/exerciseEvents";

describe("workoutTimer store", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useWorkoutTimer.getState().reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parseSeriesCount extrae el número de series correctamente", () => {
    expect(parseSeriesCount("4x10-12")).toBe(4);
    expect(parseSeriesCount("3 × 15")).toBe(3);
    expect(parseSeriesCount("5")).toBe(5);
    expect(parseSeriesCount("")).toBe(3);
    expect(parseSeriesCount(undefined)).toBe(3);
  });

  it("inicia una serie y cuenta los segundos transcurridos", () => {
    const timer = useWorkoutTimer.getState();
    timer.openTimer({ id: "ex1", name: "Press banca", series_reps: "4x10", rest: "60s" }, "2026-11-07");

    expect(useWorkoutTimer.getState().exerciseName).toBe("Press banca");
    expect(useWorkoutTimer.getState().totalSets).toBe(4);
    expect(useWorkoutTimer.getState().phase).toBe("idle");

    useWorkoutTimer.getState().startSet();
    expect(useWorkoutTimer.getState().phase).toBe("work");
    expect(useWorkoutTimer.getState().running).toBe(true);

    vi.advanceTimersByTime(3000);
    expect(useWorkoutTimer.getState().elapsedSeconds).toBe(3);
  });

  it("completar una serie inicia automáticamente el descanso", async () => {
    const timer = useWorkoutTimer.getState();
    timer.openTimer({ id: "ex1", name: "Press banca", series_reps: "3x10", rest: "30s" }, "2026-11-07");
    timer.startSet();

    vi.advanceTimersByTime(20000); // 20s de trabajo
    await useWorkoutTimer.getState().finishSet(10, 50);

    const s = useWorkoutTimer.getState();
    expect(s.completedSets).toHaveLength(1);
    expect(s.completedSets[0]!.reps).toBe(10);
    expect(s.completedSets[0]!.weight).toBe(50);
    expect(s.currentSet).toBe(2);
    expect(s.phase).toBe("rest");
    expect(s.remainingSeconds).toBe(30);

    // Contar 10s de descanso
    vi.advanceTimersByTime(10000);
    expect(useWorkoutTimer.getState().remainingSeconds).toBe(20);

    // Añadir 15s de descanso
    useWorkoutTimer.getState().addSeconds(15);
    expect(useWorkoutTimer.getState().remainingSeconds).toBe(35);
  });

  it("guarda todas las series, conserva las que ya había y las notas, y avisa a la fila", async () => {
    invoke.mockClear();
    const heard: unknown[] = [];
    const off = onSetsSaved((d) => heard.push(d));
    const timer = useWorkoutTimer.getState();
    timer.openTimer(
      { id: "ex9", name: "Remo", series_reps: "2x10", rest: "30s" },
      "2026-11-08",
      { sets: [{ weight: 20, reps: 10, kind: "warmup" }], notes: "rodilla ok", done: false },
    );
    timer.startSet();
    await useWorkoutTimer.getState().finishSet(10, 50);
    useWorkoutTimer.getState().startSet();
    await useWorkoutTimer.getState().finishSet(8, 55);
    off();
    const marks = invoke.mock.calls.filter((c) => c[0] === "ex_mark");
    expect(marks).toHaveLength(2);
    // First set: not done yet. Second (last planned) set: done, with every set and the notes.
    expect((marks[0]![1] as unknown[])[2]).toBe(false);
    expect(marks[1]![1]).toEqual([
      "2026-11-08", "ex9", true, 55, 8, "rodilla ok",
      [{ weight: 20, reps: 10, kind: "warmup" }, { weight: 50, reps: 10 }, { weight: 55, reps: 8 }],
    ]);
    expect(heard).toHaveLength(2);
    expect(heard[1]).toMatchObject({ day: "2026-11-08", exerciseId: "ex9", done: true });
  });

  it("reabrir el mismo ejercicio en otro día empieza de cero en ese día", () => {
    const timer = useWorkoutTimer.getState();
    timer.openTimer({ id: "ex1", name: "Press", series_reps: "3x10" }, "2026-11-07");
    useWorkoutTimer.getState().openTimer({ id: "ex1", name: "Press", series_reps: "3x10" }, "2026-11-14");
    expect(useWorkoutTimer.getState().day).toBe("2026-11-14");
  });
});
