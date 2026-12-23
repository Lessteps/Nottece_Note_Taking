import { Check, Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { useApp } from "../../store/app";
import { GhostButton } from "../common/forms";
import { cn, IconButton } from "../ui";
import { Group, Row, Switch } from "./parts";
import { useRendering } from "./useRendering";

const THEMES = [{ id: "dark", label: "Oscuro" }, { id: "light", label: "Claro" }] as const;

/** A small drawing of the app with the real colours of the theme. */
function ThemePreview({ theme }: { theme: "dark" | "light" }) {
  return (
    <span data-theme={theme} aria-hidden="true" className="flex h-24 overflow-hidden rounded-lg border border-line bg-bg">
      <span className="flex w-1/4 flex-col gap-1.5 border-r border-line bg-panel p-2">
        <span className="h-1.5 w-full rounded bg-accent" />
        <span className="h-1.5 w-3/4 rounded bg-line-strong" />
        <span className="h-1.5 w-3/4 rounded bg-line-strong" />
      </span>
      <span className="flex flex-1 flex-col gap-1.5 p-2.5">
        <span className="h-2 w-1/2 rounded bg-text" />
        <span className="h-1.5 w-full rounded bg-dim opacity-60" />
        <span className="h-1.5 w-4/5 rounded bg-dim opacity-60" />
        <span className="mt-auto h-4 w-12 rounded bg-accent" />
      </span>
    </span>
  );
}

export function AppearanceSection() {
  const theme = useApp((s) => s.theme);
  const setTheme = useApp((s) => s.setTheme);
  const { rendering, update } = useRendering();
  const [zoom, setZoom] = useState(100);
  useEffect(() => {
    const read = () => void api.zoomPercent().then(setZoom).catch(() => undefined);
    read();
    window.addEventListener("resize", read); // also when it changes with the keyboard
    return () => window.removeEventListener("resize", read);
  }, []);
  const resize = (action: "in" | "out" | "reset") => void api.zoomSet(action).then(setZoom).catch((e) => useApp.getState().toast("error", (e as Error).message));

  return (
    <>
      <section aria-label="Tema" data-setting="Tema" className="space-y-2">
        <h3 className="px-1 text-[12px] font-semibold text-dim">Tema</h3>
        <div className="grid grid-cols-2 gap-3">
          {THEMES.map((t) => (
            <button key={t.id} type="button" aria-pressed={theme === t.id} aria-label={t.label} onClick={() => setTheme(t.id)}
              className={cn("rounded-xl border p-2.5 text-left transition-colors", theme === t.id ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-line-strong")}>
              <ThemePreview theme={t.id} />
              <span className="mt-2 flex items-center gap-1.5 px-0.5 text-[13px] font-medium text-text">
                {t.label}{theme === t.id && <Check size={14} className="text-accent-text" />}
              </span>
            </button>
          ))}
        </div>
      </section>
      <Group title="Interfaz">
        <Row label="Tamaño de la interfaz" hint="También con Ctrl + y Ctrl −.">
          <IconButton title="Achicar" onClick={() => resize("out")}><Minus size={14} /></IconButton>
          <output aria-label="Tamaño actual" className="w-12 text-center text-[13px] tabular-nums text-text">{zoom} %</output>
          <IconButton title="Agrandar" onClick={() => resize("in")}><Plus size={14} /></IconButton>
          {zoom !== 100 && <GhostButton onClick={() => resize("reset")}>Restablecer</GhostButton>}
        </Row>
        <Row label="Reducir animaciones" hint="Quita las transiciones que no son necesarias.">
          <Switch label="Reducir animaciones" checked={rendering.reduceMotion} onChange={(reduceMotion) => void update({ reduceMotion })} />
        </Row>
        <Row label="Reducir efectos visuales" hint="Quita transparencias, desenfoques y sombras. Ayuda en equipos sin tarjeta gráfica.">
          <Switch label="Reducir efectos visuales" checked={rendering.liteEffects} onChange={(liteEffects) => void update({ liteEffects })} />
        </Row>
      </Group>
    </>
  );
}
