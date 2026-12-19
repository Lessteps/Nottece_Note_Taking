import { useEffect } from "react";
import { api } from "../../lib/bridge";
import { phaseOver } from "../../lib/pomodoro";
import { localDay, type WorkKind } from "../../lib/timeLog";
import { useApp } from "../../store/app";
import { usePomodoro } from "../../store/pomodoro";

const beep = (): void => {
  try {
    const Ctx = (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    try {
      const osc = ctx.createOscillator();
      osc.connect(ctx.destination);
      osc.frequency.value = 880;
      osc.onended = () => {
        void ctx.close().catch(() => {});
      };
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } catch (err) {
      void ctx.close().catch(() => {});
      throw err;
    }
  } catch {
    /* sin sonido: el aviso visual basta */
  }
};

/** Guarda un bloque de foco en el registro y avisa a los paneles. */
export async function logFocus(planId: string, areaKey: string, minutes: number, note = "", kind: "pomodoro" | "manual" = "pomodoro", extra: { work?: WorkKind | null; topics?: ReadonlyArray<{ folder: string }> } = {}): Promise<void> {
  if (minutes < 1) return;
  const folders = (extra.topics ?? []).filter((t) => !t.folder.startsWith("manual:")).map((t) => t.folder);
  await api.mentorTimeLogAdd({ id: planId, areaKey, date: localDay(), minutes, kind, ...(note ? { note } : {}), ...(extra.work ? { work: extra.work } : {}), ...(folders.length ? { topics: folders } : {}) });
  usePomodoro.getState().bump();
}

/** La nota del bloque con los temas que se le asignaron: «[4.2 HTTP, 4.3 REST]». */
export const topicsNote = (topics: ReadonlyArray<{ title: string }>): string => (topics.length ? `[${topics.map((t) => t.title).join(", ")}]` : "");

/** Vigila el reloj: al acabar un foco guarda el bloque entero y pasa al descanso; al acabar el descanso vuelve a reposo. UNA sola vez en toda la app (`App.tsx`). */
export function PomodoroTicker() {
  const toast = useApp((s) => s.toast);
  const phase = usePomodoro((s) => s.p.phase);
  const running = usePomodoro((s) => s.p.running);
  useEffect(() => {
    if (phase === "idle" || !running) return;
    const t = setInterval(() => {
      const st = usePomodoro.getState();
      if (!phaseOver(st.p, Date.now())) return;
      const was = st.p.phase;
      const note = topicsNote(st.p.assignedTopics);
      const r = st.next();
      beep();
      if (was === "focus") {
        void logFocus(r.planId, r.areaKey, r.minutes, note, "pomodoro", { work: r.work, topics: r.topics })
          .then(() => toast("info", `Foco terminado: ${r.minutes} min guardados. Toca descansar.`))
          .catch((e: Error) => toast("error", `No se pudo guardar el bloque: ${e.message}`));
      } else toast("info", "Descanso terminado. ¿Otro bloque de foco?");
    }, 500);
    return () => clearInterval(t);
  }, [phase, running, toast]);
  return null;
}
