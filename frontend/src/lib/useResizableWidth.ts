import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";

export interface ResizableWidthOptions {
  defaultWidth: number;
  min: number;
  max: number;
  /** Which side of the viewport the panel is docked on ("right" shrinks as cursor moves right). */
  side?: "left" | "right";
  cursor?: "col-resize" | "ew-resize";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readStoredWidth(storageKey: string, defaultWidth: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return defaultWidth;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < min) return defaultWidth;
    return clamp(parsed, min, max);
  } catch {
    return defaultWidth;
  }
}

/**
 * Persisted horizontal panel resize hook.
 * Attaches window mouse listeners only while actively dragging and cleans up on unmount.
 */
export function useResizableWidth(
  storageKey: string,
  { defaultWidth, min, max, side = "right", cursor = "col-resize" }: ResizableWidthOptions,
): { width: number; onResizeStart: (e: ReactMouseEvent) => void } {
  const [width, setWidth] = useState(() => readStoredWidth(storageKey, defaultWidth, min, max));
  const widthRef = useRef(width);
  widthRef.current = width;

  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    cleanupRef.current?.();
  }, []);

  const onResizeStart = useCallback(
    (e: ReactMouseEvent) => {
      cleanupRef.current?.();

      const startX = e.clientX;
      const startWidth = widthRef.current;
      document.body.style.cursor = cursor;

      const onMove = (ev: MouseEvent) => {
        const delta = side === "left" ? ev.clientX - startX : startX - ev.clientX;
        const next = clamp(startWidth + delta, min, max);
        widthRef.current = next;
        setWidth(next);
      };

      const stop = (persist: boolean) => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        document.body.style.cursor = "";
        cleanupRef.current = null;
        if (persist) {
          try {
            localStorage.setItem(storageKey, String(widthRef.current));
          } catch {
            /* ignore storage quota/security errors */
          }
        }
      };

      const onUp = () => stop(true);

      cleanupRef.current = () => stop(false);
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [storageKey, min, max, side, cursor],
  );

  return { width, onResizeStart };
}
