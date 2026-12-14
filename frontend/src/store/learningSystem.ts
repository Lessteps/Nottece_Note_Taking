import { create } from "zustand";
import type { LearningSystem } from "../lib/atomicTypes";

const STORAGE_KEY = "nv.mentor.learningSystem";

function loadInitial(): LearningSystem {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === "atomic" || raw === "note_canvas") return raw;
  } catch {
    // ignore storage errors in non-browser tests
  }
  return "note_canvas";
}

interface LearningSystemState {
  system: LearningSystem;
  setSystem: (system: LearningSystem) => void;
}

export const useLearningSystem = create<LearningSystemState>((set) => ({
  system: loadInitial(),
  setSystem: (system) => {
    try {
      localStorage.setItem(STORAGE_KEY, system);
    } catch {
      // ignore storage errors
    }
    set({ system });
  },
}));
