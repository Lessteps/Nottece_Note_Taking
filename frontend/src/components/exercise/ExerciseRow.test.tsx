// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn(async (method: string): Promise<unknown> => {
  if (method === "ex_list") return [];
  if (method === "ex_days")
    return [
      {
        date: "2026-10-01",
        day: "jueves",
        exercises: [
          {
            id: "e1",
            day: "jueves",
            name: "Bench Press",
            video: "bench.mp4",
            video_path: "",
            series_reps: "4×5",
            rest: "2-3 min",
            how_to: "Escápulas retraídas",
            has_video: true,
            video_name: "bench.mp4",
            muscles: { primary: ["pectoral"], secondary: [] },
          },
          {
            id: "e2",
            day: "jueves",
            name: "Pull-ups",
            video: "",
            video_path: "",
            series_reps: "4×6",
            rest: "2-3 min",
            how_to: "",
            has_video: false,
            video_name: "",
            muscles: { primary: ["lats"], secondary: [] },
          },
        ],
        log: {},
        pct: 0,
      },
    ];
  if (method === "ex_meta") return { days: [{ key: "jueves", name: "Jueves", subtitle: "Top B", glyph: "x" }] };
  if (method === "ex_stats") {
    return {
      year: 2026,
      today: { done: 0, total: 2, pct: 0 },
      week: { done: 0, total: 0, pct: 0, trained: 0, due: 0 },
      month: { done: 0, total: 0, pct: 0, trained: 0, due: 0 },
      anual: { done: 0, total: 0, pct: 0, trained: 0, due: 0 },
      streak: { current: 0, best: 0 },
    };
  }
  return { ok: true };
});
(window as unknown as { nv: unknown }).nv = { invoke };

import { ExerciseRow } from "./ExerciseRow";
import type { Exercise } from "../../lib/types";

function render(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(node));
  return { host, cleanup: () => act(() => root.unmount()) };
}

const CON_VIDEO = {
  id: "e1",
  day: "jueves",
  name: "Bench Press",
  video: "bench.mp4",
  video_path: "",
  series_reps: "4×5",
  rest: "2-3 min",
  how_to: "",
  has_video: true,
  video_name: "bench.mp4",
  muscles: { primary: ["pectoral"], secondary: [] },
} as unknown as Exercise;

const SIN_VIDEO = { ...CON_VIDEO, id: "e2", name: "Pull-ups", video: "", has_video: false, video_name: "" } as unknown as Exercise;

describe("la fila de un ejercicio", () => {
  beforeEach(() => {
    invoke.mockClear();
  });

  it("con video, un solo control para abrirlo", () => {
    // Antes el nombre era un botón con un ▶ *y* además salía un botón «▶ Video»
    // al final: dos controles para la misma acción, separados por los campos.
    const { host, cleanup } = render(
      <ExerciseRow day="2026-10-01" ex={CON_VIDEO} entry={{}} onChanged={() => undefined} onVideo={() => undefined} />,
    );
    try {
      const controles = host.querySelectorAll(
        '[title^="Ver video"], button',
      );
      const abrenVideo = [...controles].filter(
        (b) => b.getAttribute("title")?.startsWith("Ver video") || b.textContent?.includes("Video"),
      );
      expect(abrenVideo).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  it("sin video, no hay ningún control de video", () => {
    const { host, cleanup } = render(
      <ExerciseRow day="2026-10-01" ex={SIN_VIDEO} entry={{}} onChanged={() => undefined} onVideo={() => undefined} />,
    );
    try {
      expect(host.querySelector('[title^="Ver video"]')).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("el control abre el video del ejercicio", () => {
    const abiertos: string[] = [];
    const { host, cleanup } = render(
      <ExerciseRow day="2026-10-01" ex={CON_VIDEO} entry={{}} onChanged={() => undefined} onVideo={(e) => abiertos.push(e.id)} />,
    );
    try {
      const control = host.querySelector('[title="Ver video: Bench Press"]') as HTMLElement;
      act(() => {
        control.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      expect(abiertos).toEqual(["e1"]);
    } finally {
      cleanup();
    }
  });

  it("letras o negativos en kg/reps avisan y no se guardan", async () => {
    const { host, cleanup } = render(
      <ExerciseRow day="2026-10-01" ex={SIN_VIDEO} entry={{}} onChanged={() => undefined} onVideo={() => undefined} />,
    );
    try {
      const kg = host.querySelector('input[aria-label="Peso serie 1: Pull-ups"]') as HTMLInputElement;
      await act(async () => {
        kg.focus();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(kg, "abc");
        kg.dispatchEvent(new Event("input", { bubbles: true }));
        kg.dispatchEvent(new Event("change", { bubbles: true }));
        await Promise.resolve();
      });
      await act(async () => {
        kg.blur();
        await Promise.resolve();
        await Promise.resolve();
      });
      const error = host.querySelector("[data-row-error]");
      expect(error).not.toBeNull();
      expect(error!.textContent).toContain("Solo números");
      expect(invoke.mock.calls.some((c) => c[0] === "ex_mark")).toBe(false);
      // Al corregirlo, el error se va y guarda.
      await act(async () => {
        kg.focus();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(kg, "80");
        kg.dispatchEvent(new Event("input", { bubbles: true }));
        kg.dispatchEvent(new Event("change", { bubbles: true }));
        await Promise.resolve();
      });
      await act(async () => {
        kg.blur();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(host.querySelector("[data-row-error]")).toBeNull();
      expect(invoke.mock.calls.some((c) => c[0] === "ex_mark")).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("tras un fallo al guardar ofrece reintentar en la fila", async () => {
    invoke.mockImplementation(async (method: string) => {
      if (method === "ex_mark") throw new Error("Fallo de disco");
      return { ok: true };
    });
    const { host, cleanup } = render(
      <ExerciseRow day="2026-10-01" ex={SIN_VIDEO} entry={{}} onChanged={() => undefined} onVideo={() => undefined} />,
    );
    try {
      const check = host.querySelector('input[aria-label="Hecho: Pull-ups"]') as HTMLInputElement;
      await act(async () => {
        check.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await Promise.resolve();
        await Promise.resolve();
      });
      const retry = host.querySelector("[data-row-retry]") as HTMLButtonElement | null;
      expect(retry).not.toBeNull();
      invoke.mockImplementation(async () => ({ ok: true }));
      await act(async () => {
        retry!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(host.querySelector("[data-row-status]")!.textContent).toContain("✓");
    } finally {
      cleanup();
    }
  });

  it("el descanso y el «cómo hacerlo» se ven siempre", () => {
    // `compact` los ocultaba, pero nadie lo usaba: cuatro ramas muertas.
    const { host, cleanup } = render(
      <ExerciseRow
        day="2026-10-01"
        ex={{ ...CON_VIDEO, how_to: "Escápulas retraídas" } as Exercise}
        entry={{}}
        onChanged={() => undefined}
        onVideo={() => undefined}
      />,
    );
    try {
      expect(host.textContent).toContain("2-3 min");
      expect(host.textContent).toContain("Escápulas retraídas");
    } finally {
      cleanup();
    }
  });

  it("el descanso abre un temporizador con los segundos del texto", () => {
    const { host, cleanup } = render(
      <ExerciseRow day="2026-10-01" ex={CON_VIDEO} entry={{}} onChanged={() => undefined} onVideo={() => undefined} />,
    );
    try {
      act(() => {
        (host.querySelector("[data-rest-timer]") as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      // "2-3 min" → cota alta: 3:00.
      expect(host.querySelector("[data-rest-countdown]")!.textContent).toContain("03:00");
    } finally {
      cleanup();
    }
  });

  it("si el descanso no se entiende, pide segundos a mano", () => {
    const { host, cleanup } = render(
      <ExerciseRow
        day="2026-10-01"
        ex={{ ...CON_VIDEO, rest: "cuando puedas" } as Exercise}
        entry={{}}
        onChanged={() => undefined}
        onVideo={() => undefined}
      />,
    );
    try {
      act(() => {
        (host.querySelector("[data-rest-timer]") as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      expect(host.querySelector("[data-rest-manual]")).not.toBeNull();
    } finally {
      cleanup();
    }
  });

  it("el temporizador suma 15 s y se puede cerrar", () => {
    vi.useFakeTimers();
    try {
      const { host, cleanup } = render(
        <ExerciseRow day="2026-10-01" ex={{ ...CON_VIDEO, rest: "90s" } as Exercise} entry={{}} onChanged={() => undefined} onVideo={() => undefined} />,
      );
      try {
        act(() => {
          (host.querySelector("[data-rest-timer]") as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        act(() => {
          (host.querySelector("[data-rest-start]") as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        act(() => {
          vi.advanceTimersByTime(10000);
        });
        expect(host.querySelector("[data-rest-remaining]")!.textContent).toContain("01:20");
        act(() => {
          (host.querySelector("[data-rest-add]") as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(host.querySelector("[data-rest-remaining]")!.textContent).toContain("01:35");
        act(() => {
          (host.querySelector("[data-rest-close]") as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(host.querySelector("[data-rest-countdown]")).toBeNull();
      } finally {
        cleanup();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("muestra la última sesión y al hacer clic copia todas sus series", async () => {
    invoke.mockImplementation(async (method: string): Promise<unknown> => {
      if (method === "ex_history") {
        return [
          { date: "2026-09-20", weight: 70, reps: 10 },
          { date: "2026-09-27", weight: 75, reps: 8, sets: [{ weight: 75, reps: 8 }, { weight: 72.5, reps: 8 }] },
        ];
      }
      return { ok: true };
    });

    const { host, cleanup } = render(
      <ExerciseRow
        day="2026-10-01"
        ex={CON_VIDEO}
        entry={{}}
        onChanged={() => undefined}
        onVideo={() => undefined}
      />,
    );

    try {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      const prevBtn = host.querySelector("[data-last-session]");
      expect(prevBtn).not.toBeNull();
      expect(prevBtn!.textContent).toContain("75kg");
      expect(prevBtn!.textContent).toContain("8");
      expect(prevBtn!.textContent).toContain("2 series");

      await act(async () => {
        prevBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await Promise.resolve();
      });

      const value = (label: string) => (host.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement).value;
      expect(value("Peso serie 1: Bench Press")).toBe("75");
      expect(value("Reps serie 1: Bench Press")).toBe("8");
      expect(value("Peso serie 2: Bench Press")).toBe("72.5");
      // 4×5 planned: two copied sets plus two empty lines still to do.
      expect(value("Peso serie 4: Bench Press")).toBe("");

      expect(invoke).toHaveBeenCalledWith("ex_mark", [
        "2026-10-01", "e1", false, 75, 8, "", [{ weight: 75, reps: 8 }, { weight: 72.5, reps: 8 }],
      ]);
    } finally {
      cleanup();
    }
  });

  it("una línea por serie planificada, con lo de la sesión anterior como guía", async () => {
    invoke.mockImplementation(async (method: string): Promise<unknown> => {
      if (method === "ex_history") return [{ date: "2026-09-24", weight: 60, reps: 6, sets: [{ weight: 60, reps: 6 }, { weight: 60, reps: 5 }] }];
      return { ok: true };
    });
    const { host, cleanup } = render(
      <ExerciseRow day="2026-10-01" ex={SIN_VIDEO} entry={{}} onChanged={() => undefined} />,
    );
    try {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(host.querySelectorAll("[data-set-row]")).toHaveLength(4);
      const kg2 = host.querySelector('input[aria-label="Peso serie 2: Pull-ups"]') as HTMLInputElement;
      expect(kg2.placeholder).toBe("60");
      expect(host.querySelectorAll("[data-set-previous]")[1]!.textContent).toBe("60kg × 5");
    } finally {
      cleanup();
    }
  });

  it("✓ en una serie vacía copia la de la sesión anterior, guarda y el último ✓ marca el ejercicio", async () => {
    invoke.mockImplementation(async (method: string): Promise<unknown> => {
      if (method === "ex_history") return [{ date: "2026-09-24", weight: 60, reps: 6, sets: [{ weight: 60, reps: 6 }, { weight: 60, reps: 5 }] }];
      return { ok: true };
    });
    const ex = { ...SIN_VIDEO, series_reps: "2x6", rest: "" } as unknown as Exercise;
    const { host, cleanup } = render(
      <ExerciseRow day="2026-10-01" ex={ex} entry={{}} onChanged={() => undefined} />,
    );
    try {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      const click = async (sel: string) =>
        act(async () => {
          host.querySelector(sel)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          await Promise.resolve();
          await Promise.resolve();
        });
      await click('[data-set-log="0"]');
      let marks = invoke.mock.calls.filter((c) => c[0] === "ex_mark");
      expect((marks.at(-1) as unknown[])[1]).toEqual(["2026-10-01", "e2", false, 60, 6, "", [{ weight: 60, reps: 6 }]]);
      await click('[data-set-log="1"]');
      marks = invoke.mock.calls.filter((c) => c[0] === "ex_mark");
      expect((marks.at(-1) as unknown[])[1]).toEqual(["2026-10-01", "e2", true, 60, 6, "", [{ weight: 60, reps: 6 }, { weight: 60, reps: 5 }]]);
      expect((host.querySelector('input[aria-label="Hecho: Pull-ups"]') as HTMLInputElement).checked).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("marcar hecho conserva las series que ya tenía el día", async () => {
    invoke.mockImplementation(async () => ({ ok: true }));
    const { host, cleanup } = render(
      <ExerciseRow
        day="2026-10-01"
        ex={SIN_VIDEO}
        entry={{ sets: [{ weight: 40, reps: 12, kind: "warmup" }, { weight: 80, reps: 5 }] }}
        onChanged={() => undefined}
      />,
    );
    try {
      await act(async () => {
        host.querySelector('input[aria-label="Hecho: Pull-ups"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await Promise.resolve();
        await Promise.resolve();
      });
      const mark = invoke.mock.calls.filter((c) => c[0] === "ex_mark").at(-1)!;
      expect((mark as unknown[])[1]).toEqual(["2026-10-01", "e2", true, 80, 5, "", [{ weight: 40, reps: 12, kind: "warmup" }, { weight: 80, reps: 5 }]]);
    } finally {
      cleanup();
    }
  });

  it("las series que guarda el temporizador aparecen en la fila", async () => {
    const { announceSetsSaved } = await import("../../lib/exerciseEvents");
    const { host, cleanup } = render(
      <ExerciseRow day="2026-10-01" ex={SIN_VIDEO} entry={{}} onChanged={() => undefined} />,
    );
    try {
      await act(async () => {
        announceSetsSaved({ day: "2026-10-01", exerciseId: "e2", sets: [{ weight: 90, reps: 3 }], done: false });
        await Promise.resolve();
      });
      expect((host.querySelector('input[aria-label="Peso serie 1: Pull-ups"]') as HTMLInputElement).value).toBe("90");
    } finally {
      cleanup();
    }
  });

  it("sugiere la próxima carga y al tocarla completa las series pendientes", async () => {
    invoke.mockImplementation(async (method: string): Promise<unknown> => {
      if (method === "ex_history") return [{ date: "2026-09-24", weight: 60, reps: 8, sets: [{ weight: 60, reps: 8 }, { weight: 60, reps: 8 }] }];
      return { ok: true, pct: 0, record: null };
    });
    const ex = { ...SIN_VIDEO, series_reps: "2x6-8", rest: "" } as unknown as Exercise;
    const { host, cleanup } = render(<ExerciseRow day="2026-10-01" ex={ex} entry={{}} onChanged={() => undefined} />);
    try {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      const chip = host.querySelector('[data-suggestion="up"]')!;
      expect(chip.textContent).toContain("62.5kg × 6");
      await act(async () => {
        chip.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await Promise.resolve();
        await Promise.resolve();
      });
      const mark = invoke.mock.calls.filter((c) => c[0] === "ex_mark").at(-1)! as unknown[];
      expect(mark[1]).toEqual(["2026-10-01", "e2", false, 62.5, 6, "", [{ weight: 62.5, reps: 6 }, { weight: 62.5, reps: 6 }]]);
    } finally {
      cleanup();
    }
  });

  it("tras 3 sesiones sin superar la mejor marca propone una descarga", async () => {
    invoke.mockImplementation(async (method: string): Promise<unknown> => {
      if (method === "ex_history") {
        return [
          { date: "2026-09-01", weight: 100, reps: 5, e1rm: 116.7 },
          { date: "2026-09-08", weight: 100, reps: 4, e1rm: 113.3 },
          { date: "2026-09-15", weight: 100, reps: 4, e1rm: 113.3 },
          { date: "2026-09-22", weight: 100, reps: 3, e1rm: 110, sets: [{ weight: 100, reps: 3 }] },
        ];
      }
      return { ok: true, pct: 0, record: null };
    });
    const ex = { ...SIN_VIDEO, series_reps: "3x5", rest: "" } as unknown as Exercise;
    const { host, cleanup } = render(<ExerciseRow day="2026-10-01" ex={ex} entry={{}} onChanged={() => undefined} />);
    try {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      const chip = host.querySelector('[data-suggestion="deload"]')!;
      expect(chip.textContent).toContain("90kg × 5");
    } finally {
      cleanup();
    }
  });

  it("dentro de una superserie, registrar una serie no arranca el descanso salvo en el último", async () => {
    invoke.mockImplementation(async () => ({ ok: true, pct: 0, record: null }));
    const { useRestTimer } = await import("../../store/restTimer");
    const start = vi.spyOn(useRestTimer.getState(), "start");
    const ex = { ...SIN_VIDEO, series_reps: "3x10", rest: "60s" } as unknown as Exercise;
    for (const restAfterSet of [false, true]) {
      start.mockClear();
      const { host, cleanup } = render(
        <ExerciseRow day="2026-10-01" ex={ex} entry={{}} onChanged={() => undefined} restAfterSet={restAfterSet} />,
      );
      try {
        const reps = host.querySelector('input[aria-label="Reps serie 1: Pull-ups"]') as HTMLInputElement;
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(reps, "10");
          reps.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await act(async () => {
          (host.querySelector('[aria-label="Registrar serie 1: Pull-ups"]') as HTMLButtonElement).click();
          await Promise.resolve();
        });
        expect(start).toHaveBeenCalledTimes(restAfterSet ? 1 : 0);
      } finally {
        cleanup();
      }
    }
  });

  it("muestra la prescripción adaptada de hoy y atenúa lo que toca saltar", async () => {
    invoke.mockImplementation(async () => ({ ok: true, pct: 0, record: null }));
    for (const [today, text] of [[{ sets: 2, skip: false }, "Hoy: 2 series"], [{ sets: 0, skip: true }, "Hoy: sáltalo"]] as const) {
      const { host, cleanup } = render(
        <ExerciseRow day="2026-10-01" ex={SIN_VIDEO} entry={{}} onChanged={() => undefined} today={today} />,
      );
      try {
        expect(host.querySelector("[data-today-plan]")?.textContent).toBe(text);
        expect(host.querySelector("[data-today-skip]") !== null).toBe(today.skip);
      } finally {
        cleanup();
      }
    }
    const { host, cleanup } = render(<ExerciseRow day="2026-10-01" ex={SIN_VIDEO} entry={{}} onChanged={() => undefined} />);
    expect(host.querySelector("[data-today-plan]")).toBeNull();
    cleanup();
  });

  it("el RPE de una serie se guarda y muestra su RIR", async () => {
    invoke.mockImplementation(async () => ({ ok: true, pct: 0, record: null }));
    const { host, cleanup } = render(
      <ExerciseRow day="2026-10-01" ex={SIN_VIDEO} entry={{ sets: [{ weight: 80, reps: 5 }] }} onChanged={() => undefined} />,
    );
    try {
      const rpe = host.querySelector('select[aria-label="RPE serie 1: Pull-ups"]') as HTMLSelectElement;
      expect([...rpe.options].map((o) => o.textContent)).toContain("RPE 8 · RIR 2");
      await act(async () => {
        rpe.value = "8";
        rpe.dispatchEvent(new Event("change", { bubbles: true }));
        await Promise.resolve();
        await Promise.resolve();
      });
      const mark = invoke.mock.calls.filter((c) => c[0] === "ex_mark").at(-1)! as unknown[];
      expect((mark[1] as unknown[])[6]).toEqual([{ weight: 80, reps: 5, rpe: 8 }]);
    } finally {
      cleanup();
    }
  });

  it("un ejercicio por tiempo se anota en minutos y km y muestra el ritmo", async () => {
    invoke.mockImplementation(async () => ({ ok: true, pct: 0, record: null }));
    const ex = { ...SIN_VIDEO, name: "Correr", series_reps: "30 min", rest: "" } as unknown as Exercise;
    const { host, cleanup } = render(<ExerciseRow day="2026-10-01" ex={ex} entry={{}} onChanged={() => undefined} />);
    try {
      expect(host.querySelector('input[aria-label="Peso serie 1: Correr"]')).toBeNull();
      const min = host.querySelector('input[aria-label="Minutos serie 1: Correr"]') as HTMLInputElement;
      const km = host.querySelector('input[aria-label="Distancia serie 1: Correr"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      await act(async () => {
        setter.call(min, "26:00");
        min.dispatchEvent(new Event("input", { bubbles: true }));
        setter.call(km, "5");
        km.dispatchEvent(new Event("input", { bubbles: true }));
        km.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(host.querySelector("[data-set-pace]")!.textContent).toBe("5:12 /km");
      const mark = invoke.mock.calls.filter((c) => c[0] === "ex_mark").at(-1)! as unknown[];
      expect((mark[1] as unknown[])[6]).toEqual([{ weight: 0, reps: 0, duration_sec: 1560, distance_km: 5 }]);
    } finally {
      cleanup();
    }
  });

  it("avisa en la fila cuando la serie guardada es un récord", async () => {
    invoke.mockImplementation(async (method: string): Promise<unknown> => {
      if (method === "ex_mark") return { ok: true, pct: 0, record: { kind: "reps", id: "e2", name: "Pull-ups", weight: 20, reps: 6, e1rm: 24, previous: 17.5 } };
      return [];
    });
    const { host, cleanup } = render(<ExerciseRow day="2026-10-01" ex={SIN_VIDEO} entry={{}} onChanged={() => undefined} />);
    try {
      const kg = host.querySelector('input[aria-label="Peso serie 1: Pull-ups"]') as HTMLInputElement;
      const reps = host.querySelector('input[aria-label="Reps serie 1: Pull-ups"]') as HTMLInputElement;
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(kg, "20");
        kg.dispatchEvent(new Event("input", { bubbles: true }));
        setter.call(reps, "6");
        reps.dispatchEvent(new Event("input", { bubbles: true }));
        reps.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
        await Promise.resolve();
        await Promise.resolve();
      });
      const banner = host.querySelector("[data-row-record]")!.textContent;
      expect(banner).toContain("Nuevo récord");
      expect(banner).toContain("lo más pesado para 6 reps (antes 17.5 kg)");
    } finally {
      cleanup();
    }
  });

  it("renderiza las 3 imágenes de ejecución y los pasos de técnica ordenados", () => {
    const exWithSteps = {
      ...CON_VIDEO,
      name: "Bench Press",
      source: "bench-press",
      how_to: "1. Retrae escápulas.\n2. Baja la barra al pecho medio.\n3. Empuja hacia arriba.",
    };

    const { host, cleanup } = render(
      <ExerciseRow day="2026-10-01" ex={exWithSteps} entry={{}} onChanged={() => undefined} onVideo={() => undefined} />,
    );
    try {
      const frames = host.querySelectorAll("[data-exercise-frames] img");
      expect(frames).toHaveLength(3);
      expect(frames[0]!.getAttribute("src")).toContain("workout-guide-assets/bench-press/frame-1.png");
      expect(frames[1]!.getAttribute("src")).toContain("workout-guide-assets/bench-press/frame-2.png");
      expect(frames[2]!.getAttribute("src")).toContain("workout-guide-assets/bench-press/frame-3.png");

      const steps = host.querySelectorAll("[data-exercise-steps] li");
      expect(steps).toHaveLength(3);
      expect(steps[0]!.textContent).toBe("Retrae escápulas.");
      expect(steps[1]!.textContent).toBe("Baja la barra al pecho medio.");
      expect(steps[2]!.textContent).toBe("Empuja hacia arriba.");
    } finally {
      cleanup();
    }
  });
});

it("giving an exercise its hour changes only that exercise", async () => {
  invoke.mockClear();
  const { host, cleanup } = render(<ExerciseRow ex={CON_VIDEO} day="2026-10-01" entry={{}} onChanged={() => undefined} />);
  const button = (title: string) => host.querySelector<HTMLButtonElement>(`button[title="${title}"]`)!;
  await act(async () => button("Asignar horario para el calendario").click());
  const time = host.querySelector<HTMLInputElement>('input[type="time"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(time, "18:00");
    time.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => button("Guardar horario").click());
  const saved = invoke.mock.calls.filter(([method]) => /update/.test(method)) as unknown[][];
  expect(saved).toEqual([["ex_schedules_update", [{ e1: { time: "18:00", duration_min: 20, in_calendar: true } }]]]);
  cleanup();
});
