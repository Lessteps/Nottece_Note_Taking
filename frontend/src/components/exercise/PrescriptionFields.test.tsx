// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { PrescriptionFields } from "./PrescriptionFields";

function Harness({ initial }: { initial: { series_reps: string; rest: string } }) {
  const [v, setV] = useState(initial);
  return (
    <>
      <PrescriptionFields seriesReps={v.series_reps} rest={v.rest} onChange={(p) => setV((x) => ({ ...x, ...p }))} />
      <output data-stored>{`${v.series_reps}|${v.rest}`}</output>
      <button type="button" data-external onClick={() => setV({ series_reps: "5×5", rest: "3 min" })} />
    </>
  );
}

function render(initial: { series_reps: string; rest: string }) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(<Harness initial={initial} />));
  return { host, cleanup: () => act(() => root.unmount()) };
}

function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const field = (host: HTMLElement, label: string) => host.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;

describe("PrescriptionFields", () => {
  it("shows the stored text as numbers and writes numbers back as text", () => {
    const { host, cleanup } = render({ series_reps: "4×8-12", rest: "2-3 min" });
    try {
      expect(field(host, "Series").value).toBe("4");
      expect(field(host, "Reps mínimas").value).toBe("8");
      expect(field(host, "Reps máximas").value).toBe("12");
      expect(field(host, "Descanso").value).toBe("180");
      type(field(host, "Series"), "5");
      type(field(host, "Reps máximas"), "10");
      type(field(host, "Descanso"), "90");
      expect(host.querySelector("[data-stored]")!.textContent).toBe("5×8-10|1:30");
      expect(host.querySelector("[data-prescription-warning]")).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("flags text it cannot read instead of silently assuming a default, and keeps it until edited", () => {
    const { host, cleanup } = render({ series_reps: "AMRAP", rest: "cuando puedas" });
    try {
      const warnings = [...host.querySelectorAll("[data-prescription-warning]")].map((w) => w.textContent);
      expect(warnings).toHaveLength(2);
      expect(warnings[0]).toContain("«AMRAP»");
      expect(host.querySelector("[data-stored]")!.textContent).toBe("AMRAP|cuando puedas");
      type(field(host, "Series"), "3");
      expect(host.querySelector("[data-stored]")!.textContent).toBe("3|cuando puedas");
      expect(host.querySelectorAll("[data-prescription-warning]")).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  it("a timed block is minutes, and an outside change (a library pick) replaces the fields", () => {
    const { host, cleanup } = render({ series_reps: "20-30 min", rest: "" });
    try {
      expect((host.querySelector("[data-prescription-timed]") as HTMLInputElement).checked).toBe(true);
      expect(field(host, "Minutos").value).toBe("30");
      act(() => host.querySelector("[data-external]")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
      expect(field(host, "Series").value).toBe("5");
      expect(field(host, "Descanso").value).toBe("180");
    } finally {
      cleanup();
    }
  });
});
