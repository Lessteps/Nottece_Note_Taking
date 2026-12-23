// What is being written in Settings > Instructions and is not saved yet: it survives closing the window. One draft for each
// text, by its key, so nothing written for one can end up in another.
import { create } from "zustand";

export interface OwnDraft { name: string; text: string; isNew: boolean }

interface InstructionDrafts {
  texts: Record<string, string>;
  own: Record<string, OwnDraft>;
  /** `null` drops the draft. */
  setText: (key: string, text: string | null) => void;
  setOwn: (key: string, draft: OwnDraft | null) => void;
}

function put<T>(all: Record<string, T>, key: string, value: T | null): Record<string, T> {
  const { [key]: _old, ...rest } = all;
  return value === null ? rest : { ...rest, [key]: value };
}

export const useInstructionDrafts = create<InstructionDrafts>((set) => ({
  texts: {},
  own: {},
  setText: (key, text) => set((s) => ({ texts: put(s.texts, key, text) })),
  setOwn: (key, draft) => set((s) => ({ own: put(s.own, key, draft) })),
}));
