// Every functionality the user has visited stays mounted.
//
// Switching a top-bar tab changes the active functionality, but the view is
// hidden instead of destroyed — that is what keeps its internal sub-tab, its
// scroll and whatever the user had half-typed. The first mount happens while the
// view is visible (a module is mounted the first time it is activated), so
// nothing measures its layout while it has no size.

import { createContext, useContext, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { cn } from "./ui";
import { ErrorBoundary } from "./common/ErrorBoundary";
import type { ModuleId } from "../store/app";

/**
 * Whether the functionality that owns the tree is the one on screen. A module
 * that paints outside the DOM (the browser's native view) needs to know: hiding
 * its container with CSS does not hide what the main process draws.
 */
export const ModuleVisible = createContext(true);

export function useModuleVisible(): boolean {
  return useContext(ModuleVisible);
}

/** Retiene solo el módulo activo + los 2 más recientes para limitar DOM, CodeMirror y memoria del Mentor en segundo plano. */
const MAX_RETAINED_MODULES = 3;

export function ModuleHost({
  module,
  render,
}: {
  module: ModuleId;
  /** How to render one functionality; the app passes the real module map. */
  render: (id: ModuleId) => ReactNode;
}) {
  const [mounted, setMounted] = useState<ModuleId[]>([module]);
  const lruTick = useRef(0);
  const lastUsed = useRef<Map<ModuleId, number>>(new Map([[module, ++lruTick.current]]));

  useEffect(() => {
    lastUsed.current.set(module, ++lruTick.current);
    setMounted((current) => {
      // El módulo "web" aloja un <webview> nativo de Chromium: nunca se retiene en segundo plano.
      let next = current.filter((id) => id === module || id !== "web");
      const already = next.includes(module);
      if (!already) {
        // Conserva el orden estable de los nodos existentes (evita reparentar el DOM y perder scroll/recalcular estilos al cambiar de pestaña).
        next = [...next, module];
      }
      while (next.length > MAX_RETAINED_MODULES) {
        let victimIdx = -1;
        let oldest = Infinity;
        for (let i = 0; i < next.length; i++) {
          const id = next[i]!;
          if (id === module) continue;
          const t = lastUsed.current.get(id) ?? 0;
          if (t < oldest) {
            oldest = t;
            victimIdx = i;
          }
        }
        if (victimIdx < 0) break;
        next = [...next.slice(0, victimIdx), ...next.slice(victimIdx + 1)];
      }
      if (next.length === current.length && next.every((id, i) => id === current[i])) return current;
      return next;
    });
  }, [module]);

  return (
    <>
      {mounted.map((id) => {
        const isActive = id === module;
        return (
          <div
            key={id}
            // `hidden` + `inert` instead of unmounting: state survives, and the
            // hidden functionality cannot be reached by tab or by screen reader.
            className={cn("flex min-h-0 min-w-0 flex-1", !isActive && "hidden")}
            aria-hidden={!isActive}
            inert={!isActive}
          >
            <ModuleVisible.Provider value={isActive}><ErrorBoundary what={id === "mentor" ? "El Mentor" : "Esta sección"}>{render(id)}</ErrorBoundary></ModuleVisible.Provider>
          </div>
        );
      })}
    </>
  );
}

/** The lazy-loaded module components, keyed by module id. */
export type ModuleMap = Partial<Record<ModuleId, ComponentType>>;

export function moduleRenderer(MODULES: ModuleMap, fallback: (id: ModuleId) => ReactNode) {
  return (id: ModuleId): ReactNode => {
    const View = MODULES[id];
    return View ? <View /> : fallback(id);
  };
}
