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

const invoke = vi.fn(async (method: string, args: unknown[] = []): Promise<unknown> => {
  if (method === "ex_readiness") return empty;
  if (method === "ex_checkin_save") {
    const f = args[1] as Record<string, unknown>;
    return f.plan ? { ...reduced, plan: f.plan } : reduced;
  }
  return { ok: true };
});
(window as unknown as { nv: unknown }).nv = { invoke };

import { ReadinessCard, useReadiness } from "./Readiness";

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
