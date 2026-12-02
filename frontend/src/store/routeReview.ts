import { create } from "zustand";

const KEY = "nv.routeReviewMode";
function saved(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

/** A local viewing preference, not a permission boundary or a change to the plan. */
export const useRouteReview = create<{ enabled: boolean; setEnabled: (enabled: boolean) => void }>((set) => ({
  enabled: saved(),
  setEnabled: (enabled) => {
    try { localStorage.setItem(KEY, enabled ? "1" : "0"); } catch { /* The mode still works for this session. */ }
    set({ enabled });
  },
}));
