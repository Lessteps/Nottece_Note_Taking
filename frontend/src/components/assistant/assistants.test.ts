// @vitest-environment jsdom
(window as unknown as { nv: unknown }).nv = { invoke: async () => ({}) };
import { beforeEach, describe, expect, it } from "vitest";
import type { AppInfo } from "../../lib/types";
import { useApp } from "../../store/app";
import { assistantChoices, currentAssistant, useAssistantChoice } from "./assistants";

const info = (flags: Partial<AppInfo> = {}) => flags as AppInfo;

describe("who answers in the right panel", () => {
  beforeEach(() => {
    useApp.setState({ module: "notas" });
    useAssistantChoice.setState({ picked: null });
  });

  it("each module opens with its own assistant, and the rest with the general one", () => {
    for (const id of ["ejercicio", "finanzas", "alimentacion", "mentor"] as const) expect(currentAssistant(id, info(), null)).toBe(id);
    for (const id of ["home", "tareas", "habits", "metas", "proyectos", "notas"] as const) expect(currentAssistant(id, info(), null)).toBe("general");
  });

  it("another one can be picked without leaving the module", () => {
    expect(currentAssistant("notas", info(), "finanzas")).toBe("finanzas");
    expect(currentAssistant("finanzas", info(), "general")).toBe("general");
  });

  it("an uninstalled module takes its assistant with it", () => {
    const without = info({ finance_available: false });
    expect(assistantChoices("notas", without)).not.toContain("finanzas");
    expect(currentAssistant("notas", without, "finanzas")).toBe("general");
  });

  it("the Mentor is only offered in its own screen", () => {
    expect(assistantChoices("notas", info())).not.toContain("mentor");
    expect(assistantChoices("mentor", info())).toContain("mentor");
  });

  it("going to another module forgets the pick", () => {
    useAssistantChoice.getState().pick("finanzas");
    useApp.setState({ activeTabId: "x" } as never);
    expect(useAssistantChoice.getState().picked).toBe("finanzas");
    useApp.setState({ module: "tareas" });
    expect(useAssistantChoice.getState().picked).toBeNull();
  });
});
