import { create } from "zustand";

const panel = () => create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

export const useSourcesPanel = panel();
export const useRecordingsPanel = panel();
