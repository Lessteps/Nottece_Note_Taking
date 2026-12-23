import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import type { RenderingSettings } from "../../lib/types";
import { applyRenderingSettings, useApp } from "../../store/app";

const DEFAULTS: RenderingSettings = { mode: "auto", angle: "default", liteEffects: false, reduceMotion: false };

/** How the app opened: the mode and the graphics API only change when it opens again. */
let opened: RenderingSettings | null = null;

export function useRendering() {
  const [rendering, setRendering] = useState(DEFAULTS);
  const toast = useApp((s) => s.toast);
  useEffect(() => {
    api.getRendering().then((cfg) => { opened ??= cfg; setRendering(cfg); }).catch((e) => toast("error", (e as Error).message));
  }, [toast]);
  const update = async (patch: Partial<RenderingSettings>) => {
    const next = { ...rendering, ...patch };
    setRendering(next);
    applyRenderingSettings(next);
    try {
      await api.setRendering(patch);
    } catch (e) {
      setRendering(rendering);
      applyRenderingSettings(rendering);
      toast("error", (e as Error).message);
    }
  };
  const restartNeeded = opened !== null && (rendering.mode !== opened.mode || rendering.angle !== opened.angle);
  return { rendering, update, restartNeeded };
}
