// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { WorkoutImport } from "./WorkoutImport";
import { useExercise } from "../../store/exercise";
import type { Exercise } from "../../lib/types";

const invoke = vi.fn(async (method: string, _args: unknown[] = []): Promise<unknown> => {
  if (method === "ex_import_preview") {
    return {
      source: "strong", workouts: 2, first: "2024-01-15", last: "2024-01-17", skipped_rows: 0,
      names: [
        { name: "Bench Press (Barbell)", sets: 3, workouts: 2, match: "lunes_bench" },
        { name: "Cable Fly", sets: 1, workouts: 1, match: null },
      ],
    };
  }
  if (method === "ex_import_apply") return { imported: 2, kept: 0, days: 2, sessions: 2, created: ["Cable Fly"] };
  return [];
});
(window as unknown as { nv: unknown }).nv = { invoke };

describe("WorkoutImport", () => {
  it("previews the file, keeps the name matches, and imports with the chosen destinations", async () => {
    useExercise.setState({
      list: [{ id: "lunes_bench", day: "lunes", name: "Bench Press (Barbell)" } as Exercise],
      refresh: vi.fn(async () => undefined),
    });
    const onImported = vi.fn();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<WorkoutImport onImported={onImported} />));
    await act(async () => (host.querySelector("[data-import-open]") as HTMLButtonElement).click());

    const input = document.querySelector('input[aria-label="Archivo CSV"]') as HTMLInputElement;
    const file = new File(["Date;Exercise Name\n"], "strong.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", { value: async () => "Date;Exercise Name\n" });
    Object.defineProperty(input, "files", { value: [file] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
    });
    expect(document.querySelector("[data-import-summary]")!.textContent).toContain("2 entrenamientos");
    const fly = document.querySelector('select[aria-label="Destino de Cable Fly"]') as HTMLSelectElement;
    expect((document.querySelector('select[aria-label="Destino de Bench Press (Barbell)"]') as HTMLSelectElement).value).toBe("lunes_bench");
    expect(fly.value).toBe("skip");
    await act(async () => {
      fly.value = "new:miercoles";
      fly.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => (document.querySelector("[data-import-apply]") as HTMLButtonElement).click());
    const apply = invoke.mock.calls.find((c) => c[0] === "ex_import_apply")!;
    expect((apply[1] as unknown[])[2]).toEqual({ "Bench Press (Barbell)": "lunes_bench", "Cable Fly": "new:miercoles" });
    expect(onImported).toHaveBeenCalled();
    act(() => root.unmount());
  });
});
