import { useEffect, type RefObject } from "react";
import { copyText } from "../../lib/clipboard";

/** Clicking a code window's button copies its text, as in the reading view. */
export function useCodeCopy(root: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const button = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-copy]");
      if (!button) return;
      e.preventDefault();
      const code = button.closest(".code-block")?.querySelector("pre")?.textContent ?? "";
      void copyText(code).then((ok) => {
        button.textContent = ok ? "Copiado" : "Error";
        window.setTimeout(() => {
          button.textContent = "Copiar";
        }, 1200);
      });
    };
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  }, [root]);
}
