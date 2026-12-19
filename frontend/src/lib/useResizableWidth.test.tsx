// @vitest-environment jsdom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act, type MouseEvent as ReactMouseEvent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useResizableWidth, type ResizableWidthOptions } from "./useResizableWidth";

function mountHook(storageKey: string, opts: ResizableWidthOptions) {
  let current: ReturnType<typeof useResizableWidth> | null = null;
  function Probe() {
    current = useResizableWidth(storageKey, opts);
    return null;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  act(() => {
    root.render(<Probe />);
  });
  return {
    get: () => current!,
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

describe("useResizableWidth", () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.style.cursor = "";
  });

  afterEach(() => {
    document.body.style.cursor = "";
  });

  it("uses defaultWidth when localStorage is empty, invalid, or below min", () => {
    const empty = mountHook("test.width", { defaultWidth: 340, min: 320, max: 720 });
    expect(empty.get().width).toBe(340);
    empty.unmount();

    localStorage.setItem("test.width", "not-a-number");
    const invalid = mountHook("test.width", { defaultWidth: 340, min: 320, max: 720 });
    expect(invalid.get().width).toBe(340);
    invalid.unmount();

    localStorage.setItem("test.width", "120");
    const tooSmall = mountHook("test.width", { defaultWidth: 340, min: 320, max: 720 });
    expect(tooSmall.get().width).toBe(340);
    tooSmall.unmount();
  });

  it("reads stored width and clamps it to max", () => {
    localStorage.setItem("test.width", "500");
    const valid = mountHook("test.width", { defaultWidth: 340, min: 320, max: 720 });
    expect(valid.get().width).toBe(500);
    valid.unmount();

    localStorage.setItem("test.width", "9999");
    const clamped = mountHook("test.width", { defaultWidth: 340, min: 320, max: 720 });
    expect(clamped.get().width).toBe(720);
    clamped.unmount();
  });

  it("drags right-docked panel, clamps to min/max, and persists on mouseup", () => {
    const h = mountHook("test.width", { defaultWidth: 340, min: 320, max: 720, side: "right", cursor: "ew-resize" });

    act(() => {
      h.get().onResizeStart({ clientX: 500 } as ReactMouseEvent);
    });
    expect(document.body.style.cursor).toBe("ew-resize");

    // Moving left increases width of a right-docked panel.
    act(() => {
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 400 }));
    });
    expect(h.get().width).toBe(440);

    // Moving far left clamps to max.
    act(() => {
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 0 }));
    });
    expect(h.get().width).toBe(720);

    // Moving far right clamps to min.
    act(() => {
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 900 }));
    });
    expect(h.get().width).toBe(320);

    // Set final width and release.
    act(() => {
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 390 }));
      window.dispatchEvent(new MouseEvent("mouseup"));
    });
    expect(h.get().width).toBe(450);
    expect(document.body.style.cursor).toBe("");
    expect(localStorage.getItem("test.width")).toBe("450");
    h.unmount();
  });

  it("supports left-docked panels and cleans up cursor/listeners on unmount mid-drag", () => {
    const h = mountHook("test.left", { defaultWidth: 300, min: 200, max: 600, side: "left" });

    act(() => {
      h.get().onResizeStart({ clientX: 300 } as ReactMouseEvent);
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 380 }));
    });
    expect(h.get().width).toBe(380);
    expect(document.body.style.cursor).toBe("col-resize");

    h.unmount();
    expect(document.body.style.cursor).toBe("");
  });
});
