import { create } from "zustand";

type Context = { path: string; owner: string | null };
export const usePracticeHistory = create<{ open: boolean; context: Context | null; setOpen: (open: boolean) => void; setContext: (context: Context | null) => void }>((set) => ({
  open: false, context: null, setOpen: (open) => set({ open }), setContext: (context) => set({ context, ...(context ? {} : { open: false }) }),
}));
