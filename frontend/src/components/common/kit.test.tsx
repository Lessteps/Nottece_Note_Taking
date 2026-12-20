// @vitest-environment jsdom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DeltaBadge, EmptyState, ProgressBar, ratioTone } from "./kit";
import { StatTile } from "./StatTile";

let host: HTMLDivElement;
let root: Root;
const render = (el: React.ReactNode) => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(el));
};
afterEach(() => {
  if (!root) return;
  act(() => root.unmount());
  host.remove();
  root = undefined as unknown as Root;
});

describe("finance kit", () => {
  it("ratioTone: calm under 75%, warn up to the limit, bad beyond it", () => {
    expect(ratioTone(0.4)).toBe("good");
    expect(ratioTone(0.75)).toBe("warn");
    expect(ratioTone(0.99)).toBe("warn");
    expect(ratioTone(1)).toBe("bad");
    expect(ratioTone(1.4)).toBe("bad");
  });

  it("ProgressBar clamps the fill and exposes it to assistive tech", () => {
    render(<ProgressBar value={150} max={100} label="Comida" />);
    const bar = host.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute("aria-valuenow")).toBe("100");
    expect(bar.getAttribute("aria-label")).toBe("Comida");
    expect((bar.firstElementChild as HTMLElement).style.width).toBe("100%");
  });

  it("ProgressBar with a zero max is empty, not NaN", () => {
    render(<ProgressBar value={10} max={0} />);
    expect(host.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("0");
  });

  it("DeltaBadge shows direction and renders nothing without a value", () => {
    render(<><DeltaBadge value={4.26} /><DeltaBadge value={-2} /><DeltaBadge value={null} /></>);
    expect(host.textContent).toBe("▲4.3%▼2%");
  });

  it("EmptyState shows title, hint and action", () => {
    render(<EmptyState title="Nada aún" hint="Empieza registrando" action={<button>Crear</button>} />);
    expect(host.textContent).toContain("Nada aún");
    expect(host.textContent).toContain("Empieza registrando");
    expect(host.querySelector("button")?.textContent).toBe("Crear");
  });

  it("StatTile keeps value before label in the DOM and still works without the new props", () => {
    render(<StatTile value="$10" label="Gastos" />);
    expect(host.textContent).toBe("$10Gastos");
  });
});
