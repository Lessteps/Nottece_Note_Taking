// The exercise the learner is practising right now, and the tab that owns it.

import { create } from "zustand";

export interface PracticeContext {
  /** Vault-relative path of the open exercise note. */
  path: string;
  /** The tab that opened it. */
  owner: unknown;
}

interface PracticeHistoryState {
  context: PracticeContext | null;
  setContext: (context: PracticeContext | null) => void;
}

export const usePracticeHistory = create<PracticeHistoryState>((set) => ({
  context: null,
  setContext: (context) => set({ context }),
}));
