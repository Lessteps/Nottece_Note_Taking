// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BodyMeasurements, ProgressPhotos } from "./BodyProgress";
import { useExercise } from "../../store/exercise";
import type { BodyProfile } from "../../lib/exerciseTypes";

const base: BodyProfile = { goal: "salud", goal_note: "", weight_history: [] };
const invoke = vi.fn(async (method: string, args: unknown[] = []): Promise<unknown> => {
  if (method === "ex_measure_add") {
    const v = args[0] as Record<string, string>;
    return { ...base, measurements: [{ date: v.date, waist: Number(v.waist) }] };
  }
  if (method === "ex_photo_data") return { url: "data:image/png;base64,AA==" };
  return {};
});
(window as unknown as { nv: unknown }).nv = { invoke };

async function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return { host, cleanup: () => act(() => root.unmount()) };
}

describe("BodyMeasurements", () => {
  beforeEach(() => invoke.mockClear());

  it("shows the measurements and the total change per field", async () => {
    useExercise.setState({
      profile: { ...base, measurements: [{ date: "2026-05-01", waist: 86, arm: 35 }, { date: "2026-06-01", waist: 83.5 }] },
    });
    const { host, cleanup } = await mount(<BodyMeasurements />);
    try {
      expect(host.querySelectorAll("[data-measurement-row]")).toHaveLength(2);
      const change = host.querySelector("[data-measurement-change]")!.textContent!;
      expect(change).toContain("-2.5 cm"); // waist 86 → 83.5
      expect(change).toContain("—"); // arm measured once only
    } finally {
      cleanup();
    }
  });

  it("saves what was typed for the chosen day", async () => {
    useExercise.setState({ profile: { ...base, measurements: [] } });
    const { host, cleanup } = await mount(<BodyMeasurements />);
    try {
      const waist = host.querySelector('input[aria-label="Cintura"]') as HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(waist, "84");
        waist.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const save = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Guardar medidas"))!;
      await act(async () => {
        save.click();
      });
      const call = invoke.mock.calls.find((c) => c[0] === "ex_measure_add")!;
      expect((call[1] as unknown[])[0]).toMatchObject({ waist: "84" });
      expect(useExercise.getState().profile?.measurements?.[0]?.waist).toBe(84);
    } finally {
      cleanup();
    }
  });
});

describe("ProgressPhotos", () => {
  it("puts the first and the latest photo side by side", async () => {
    useExercise.setState({
      profile: {
        ...base,
        photos: [
          { date: "2026-03-01", file: "2026-03-01.jpg" },
          { date: "2026-04-01", file: "2026-04-01.jpg" },
          { date: "2026-05-01", file: "2026-05-01.jpg" },
        ],
      },
    });
    const { host, cleanup } = await mount(<ProgressPhotos />);
    try {
      const compare = [...host.querySelectorAll("[data-photo-compare] [data-photo]")].map((f) => f.getAttribute("data-photo"));
      expect(compare).toEqual(["2026-03-01.jpg", "2026-05-01.jpg"]);
      expect(host.querySelector("[data-photo] img")!.getAttribute("src")).toBe("data:image/png;base64,AA==");
    } finally {
      cleanup();
    }
  });
});
