import { create } from "zustand";

export const useReviewPanel = create<{ open: boolean; setOpen: (v: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

export const useSourcesPanel = create<{ open: boolean; setOpen: (v: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

export const useRecordingsPanel = create<{ open: boolean; setOpen: (v: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

export const useReviewCalendar = create<{ open: boolean; set: (v: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

export type SettingsSection = "general" | "appearance" | "ai" | "permissions" | "instructions" | "reminders" | "shortcuts" | "modules" | "mentor" | "performance" | "about";

export const useSettingsDialog = create<{
  open: boolean; section: SettingsSection;
  /** Opens it on the first section, or closes it. */
  set: (open: boolean) => void;
  /** Opens it on a section, or moves to it. */
  show: (section: SettingsSection) => void;
}>((set) => ({
  open: false,
  section: "general",
  set: (open) => set({ open, section: "general" }),
  show: (section) => set({ open: true, section }),
}));

export const useVaultDialog = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));
