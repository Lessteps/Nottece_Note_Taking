// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { DayReadiness } from "../../lib/bridge";

const reduced: DayReadiness = {
  date: "2026-12-16",
  checkin: { sleep_h: 5, energy: 2, soreness: 2 },
  readiness: {
    score: 30,
    level: "baja",
    plan: "reduced",
    factors: [],
    advice: "Dormiste 5 h: hoy haz solo las series principales, sin las accesorias.",
  },
  suggested_plan: "reduced",
  plan: "reduced",
  adapted: [],
  inputs: { nutrition: null, calendar: { busy_min: 0, events: [] } },
};
const empty: DayReadiness = { ...reduced, checkin: null, plan: "full", suggested_plan: "full" };

let insights: unknown = null;
const invoke = vi.fn(async (method: string, args: unknown[] = []): Promise<unknown> => {
  if (method === "ex_readiness") return empty;
  if (method === "ex_missed") return { missed: { date: "2026-12-15", day: "martes", names: ["Sentadilla", "Prensa"] }, slot: { date: "2026-12-16", start: "18:00" } };
  if (method === "ex_reschedule") return { from: args[0], to: args[1], start: args[2] };
  if (method === "ex_reschedule_undo") return true;
  if (method === "ex_insights") return insights;
  if (method === "ex_checkin_save") {
    const f = args[1] as Record<string, unknown>;
    return f.plan ? { ...reduced, plan: f.plan } : reduced;
  }
  return { ok: true };
});
(window as unknown as { nv: unknown }).nv = { invoke };

import { MissedSessionBanner, MovedNote, ReadinessCard, useReadiness, WhatWorks } from "./Readiness";

function Harness() {
  const { readiness, save } = useReadiness("2026-12-16", true);
  return readiness ? <ReadinessCard readiness={readiness} onSave={(f) => void save(f)} /> : null;
}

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

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe("ReadinessCard", () => {
  it("asks the three questions, saves them and shows the adapted plan with its reason", async () => {
    const { host, cleanup } = await render(<Harness />);
    try {
      await flush();
      const submit = [...host.querySelectorAll("button")].find((b) => b.textContent === "Ajustar mi sesión")!;
      expect(submit.disabled).toBe(true);
      const sleep = host.querySelector('select[aria-label="Horas de sueño"]') as HTMLSelectElement;
      await act(async () => {
        sleep.value = "5";
        sleep.dispatchEvent(new Event("change", { bubbles: true }));
      });
      const pick = (group: string, name: string) =>
        [...host.querySelectorAll(`[aria-label="${group}"] [role="radio"]`)].find((b) => b.textContent === name) as HTMLButtonElement;
      await act(async () => pick("Energía", "Cansado").click());
      await act(async () => pick("Dolor muscular", "Poco").click());
      await act(async () => submit.click());
      await flush();
      expect(invoke).toHaveBeenCalledWith("ex_checkin_save", ["2026-12-16", { sleep_h: 5, energy: 2, soreness: 2 }]);
      expect(host.querySelector("[data-readiness]")?.getAttribute("data-readiness")).toBe("reduced");
      expect(host.querySelector("[data-readiness-score]")?.textContent).toBe("30 %");
      expect(host.querySelector("[data-readiness-advice]")?.textContent).toContain("solo las series principales");
    } finally {
      cleanup();
    }
  });

  it("without Alimentación installed, the check-in does not promise to use your food", async () => {
    const { host, cleanup } = await render(<ReadinessCard readiness={{ ...empty, sources: { nutrition: false } }} onSave={() => undefined} />);
    try {
      expect(host.querySelector("[data-checkin-form] p")?.textContent).toBe(
        "¿Cómo llegas hoy? Con esto, tu calendario y tus últimos entrenamientos ajusto la sesión.",
      );
    } finally {
      cleanup();
    }
  });

  it("lets you pick another session than the suggested one", async () => {
    const { host, cleanup } = await render(<ReadinessCard readiness={reduced} onSave={(f) => void invoke("ex_checkin_save", ["2026-12-16", f])} />);
    try {
      const select = host.querySelector('select[aria-label="Sesión de hoy"]') as HTMLSelectElement;
      expect([...select.options].find((o) => o.value === "reduced")?.textContent).toBe("Solo lo principal (sugerida)");
      await act(async () => {
        select.value = "full";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(invoke).toHaveBeenLastCalledWith("ex_checkin_save", ["2026-12-16", { plan: "full" }]);
    } finally {
      cleanup();
    }
  });
});

describe("missed sessions", () => {
  it("offers the nearest free hour and moves the session there in one click", async () => {
    const onMoved = vi.fn();
    const { host, cleanup } = await render(<MissedSessionBanner today="2026-12-16" onMoved={onMoved} />);
    try {
      await flush();
      expect(host.textContent).toContain("El martes no entrenaste (Sentadilla, Prensa).");
      expect(host.textContent).toContain("hoy a las 18:00");
      await act(async () => (host.querySelector("[data-missed-move]") as HTMLButtonElement).click());
      await flush();
      expect(invoke).toHaveBeenCalledWith("ex_reschedule", ["2026-12-15", "2026-12-16", "18:00"]);
      expect(onMoved).toHaveBeenCalled();
      expect(host.querySelector("[data-missed-session]")).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("marks where a session came from and lets you undo a move from the original day", async () => {
    const onUndone = vi.fn();
    const { host, cleanup } = await render(
      <>
        <MovedNote day={{ date: "2026-12-16", moved_from: "2026-12-15" }} today="2026-12-16" onUndone={onUndone} />
        <MovedNote day={{ date: "2026-12-15", moved_to: "2026-12-17" }} today="2026-12-16" onUndone={onUndone} />
      </>,
    );
    try {
      expect(host.querySelector("[data-moved-from]")?.textContent).toBe("Sesión movida del 15/12");
      expect(host.querySelector("[data-moved-to]")?.textContent).toContain("Movida a mañana");
      await act(async () => (host.querySelector("[data-moved-to] button") as HTMLButtonElement).click());
      await flush();
      expect(invoke).toHaveBeenCalledWith("ex_reschedule_undo", ["2026-12-15"]);
      expect(onUndone).toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });
});

describe("WhatWorks", () => {
  it("shows the headline and its evidence", async () => {
    insights = {
      insights: [{ factor: "sleep", threshold: 7, above: { days: 5, records: 4 }, below: { days: 5, records: 0 }, text: "Tus récords llegan cuando duermes 7 h o más: récord en 4 de 5." }],
      headline: "Tus récords llegan cuando duermes 7 h o más.",
      missing: { sleep: 0, protein: 8 },
      training_days: 10,
      records: 4,
    };
    const { host, cleanup } = await render(<WhatWorks />);
    try {
      await flush();
      expect(host.querySelector("[data-what-works-headline]")?.textContent).toBe("Tus récords llegan cuando duermes 7 h o más.");
      expect(host.textContent).toContain("10 entrenamientos, 4 con récord");
    } finally {
      cleanup();
    }
  });

  it("without a pattern, says what data is missing", async () => {
    insights = { insights: [], headline: null, missing: { sleep: 5, protein: 0 }, training_days: 3, records: 1 };
    const { host, cleanup } = await render(<WhatWorks />);
    try {
      await flush();
      expect(host.querySelector("[data-what-works-empty]")?.textContent).toBe(
        "Todavía no se ve un patrón. Anota el chequeo de la mañana en 5 entrenamientos más para ver cómo te afecta el sueño.",
      );
    } finally {
      cleanup();
    }
  });
});
