// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { PlateCalculator } from "./PlateCalculator";

describe("PlateCalculator", () => {
  it("shows the plates per side for the weight and recomputes with another bar", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(<PlateCalculator initial={100} onClose={() => undefined} />));
    const plates = () => [...host.querySelectorAll("[data-plate]")].map((p) => p.textContent);
    expect(plates()).toEqual(["25", "15"]);
    const bar = host.querySelector('select[aria-label="Barra"]') as HTMLSelectElement;
    act(() => {
      bar.value = "15";
      bar.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(plates()).toEqual(["25", "15", "2.5"]);
    const input = host.querySelector('input[aria-label="Peso objetivo"]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "16");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // 16 kg on a 15 kg bar needs 0.5 kg per side: no plate that small, so the closest lower load.
    expect(host.querySelector("[data-plates-inexact]")!.textContent).toBe("Lo más cercano: 15 kg");
    act(() => root.unmount());
  });
});
