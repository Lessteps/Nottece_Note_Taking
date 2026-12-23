// The hour of each exercise in the calendar. Exercise and the gym habit both show and change them.
import { create } from "zustand";
import { api } from "../lib/bridge";
import type { ExerciseSchedules } from "../lib/exerciseTypes";
import { useApp } from "./app";

interface ExerciseSchedulesState {
  schedules: ExerciseSchedules;
  load: () => Promise<void>;
  /** Only the exercises it names; null takes the hour away. */
  update: (changes: Record<string, ExerciseSchedules[string] | null>) => Promise<void>;
}

const fail = (e: unknown) => useApp.getState().toast("error", (e as Error).message);
let loading: Promise<void> | null = null;

export const useExerciseSchedules = create<ExerciseSchedulesState>((set) => ({
  schedules: {},
  // Every row of the routine asks for them at once: one read is enough.
  load: () => loading ??= api.exSchedules().then((schedules) => set({ schedules }), fail).finally(() => { loading = null; }),
  update: async (changes) => {
    try {
      set({ schedules: await api.exSchedulesUpdate(changes) });
    } catch (e) {
      fail(e);
    }
  },
}));
