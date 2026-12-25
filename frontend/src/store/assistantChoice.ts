// Which assistant the person has in front, when it is not the one of the module on screen.

import { create } from "zustand";
import { useApp } from "./app";

export type AssistantId = "general" | "alimentacion" | "ejercicio" | "finanzas" | "mentor";

/** Picked by hand, or by an action that writes in that chat. It lasts until they go to another module. */
export const useAssistantChoice = create<{ picked: AssistantId | null; pick: (id: AssistantId) => void }>((set) => ({
  picked: null,
  pick: (picked) => set({ picked }),
}));
useApp.subscribe((s, before) => {
  if (s.module !== before.module) useAssistantChoice.setState({ picked: null });
});
