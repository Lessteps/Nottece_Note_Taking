// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { Exercise } from "../../lib/types";

let routines: Array<{ id: string; name: string; exercise_ids: string[] }> = [];
const invoke = vi.fn(async (method: string, args: unknown[] = []): Promise<unknown> => {
  if (method === "ex_routines") return routines;
  if (method === "ex_routine_save") {
    const r = { id: "r_push", ...(args[0] as { name: string; exercise_ids: string[] }) };
    routines = [r];
    return r;
  }
  if (method === "ex_session") return { session: null, summary: { exercises: 0, sets: 0, volume: 0, duration_min: null, records: [] } };
  if (method === "ex_session_start") {
    return { session: { start: new Date().toISOString(), end: null, routine: args[0] }, summary: { exercises: 0, sets: 0, volume: 0, duration_min: null, records: [] } };
  }
  return { ok: true };
});
(window as unknown as { nv: unknown }).nv = { invoke };

import { RoutineManager } from "./Routines";
import { SessionPanel } from "./Sessions";
import { useExercise } from "../../store/exercise";

async function render(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
    await Promise.resolve();
  });
  return { host, cleanup: () => act(() => root.unmount()) };
}

describe("routines", () => {
  it("creates a routine with the exercises in the order they were picked", async () => {
    routines = [];
    useExercise.setState({
      days: [{ key: "lunes", name: "Lunes", subtitle: "", glyph: "" }, { key: "jueves", name: "Jueves", subtitle: "", glyph: "" }],
      list: [
        { id: "press", day: "lunes", name: "Press" } as Exercise,
        { id: "fly", day: "jueves", name: "Aperturas" } as Exercise,
      ],
    });
    const { cleanup } = await render(<RoutineManager onClose={() => undefined} />);
    try {
      await act(async () => (document.querySelector("[data-routine-new]") as HTMLButtonElement).click());
      const name = document.querySelector('input[aria-label="Nombre de la rutina"]') as HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Push");
        name.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => (document.querySelector('[data-routine-pick="fly"]') as HTMLButtonElement).click());
      await act(async () => (document.querySelector('[data-routine-pick="press"]') as HTMLButtonElement).click());
      await act(async () => {
        (document.querySelector("[data-routine-save]") as HTMLButtonElement).click();
        await Promise.resolve();
      });
      const save = invoke.mock.calls.find((c) => c[0] === "ex_routine_save")!;
      expect((save[1] as unknown[])[0]).toEqual({ name: "Push", exercise_ids: ["fly", "press"] });
      expect(document.querySelector('[data-routine="r_push"]')!.textContent).toContain("Aperturas · Press");
    } finally {
      cleanup();
    }
  });

  it("starts today's workout with the chosen routine and tells the day to reload", async () => {
    routines = [{ id: "r_push", name: "Push", exercise_ids: ["press"] }];
    const onChanged = vi.fn();
    const { host, cleanup } = await render(<SessionPanel date="2026-10-01" isToday version={0} onChanged={onChanged} />);
    try {
      await act(async () => await Promise.resolve());
      const pick = host.querySelector('select[aria-label="Rutina"]') as HTMLSelectElement;
      await act(async () => {
        pick.value = "r_push";
        pick.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await act(async () => {
        (host.querySelector("[data-session-start]") as HTMLButtonElement).click();
        await Promise.resolve();
        await Promise.resolve();
      });
      const start = invoke.mock.calls.find((c) => c[0] === "ex_session_start")!;
      expect(start[1]).toEqual(["r_push"]);
      expect(onChanged).toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });
});
