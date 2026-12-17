import { create } from "zustand";
import { api } from "../lib/bridge";

const KEY = "nv.mentorTestingMode";

function saved(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function persistLocal(enabled: boolean): void {
  try {
    localStorage.setItem(KEY, enabled ? "1" : "0");
  } catch {
    /* keep working in-memory */
  }
}

/**
 * Mentor Testing Mode (Zero-Persistence Sandbox).
 * Synchronizes with backend `~/.notevault/settings.json` (`mentorTestingMode`) so both UI
 * (bypassing the Daily Practice foundation gate) and API (blocking all Mentor/Practice disk writes)
 * stay strictly in sync.
 */
export const useMentorTesting = create<{
  enabled: boolean;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
}>((set) => ({
  enabled: saved(),
  hydrated: false,
  hydrate: async () => {
    try {
      const res = await api.getMentorTestingMode();
      const next = Boolean(res?.enabled);
      persistLocal(next);
      set({ enabled: next, hydrated: true });
    } catch {
      set({ hydrated: true });
    }
  },
  setEnabled: async (enabled: boolean) => {
    const next = Boolean(enabled);
    persistLocal(next);
    set({ enabled: next, hydrated: true });
    try {
      await api.setMentorTestingMode(next);
    } catch {
      /* local state remains updated even if bridge is unavailable in unit tests */
    }
  },
}));
