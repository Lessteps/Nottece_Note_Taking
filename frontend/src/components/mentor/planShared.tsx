// Mentor — Plan: piezas compartidas entre el resumen de planes y la sub-interfaz de un plan (carga con reintento de
// la vault fría, etiquetas y colores de estado, ayudantes de formato). Sin interfaz propia.

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import type { MentorDeliverableStatus, MentorPlanGet, MentorPlanStatus, MentorSubplan, MentorTopicState } from "../../lib/types";
import { useApp } from "../../store/app";
import { useGoals } from "../../store/goals";
import { useMentor } from "../../store/mentor";
import { useNavState } from "../../store/navState";
import { useModuleVisible } from "../ModuleHost";
import { todayIso } from "../../lib/tasks";

export type Loaded = Extract<MentorPlanGet, { loading: false }>;

export const COLD_RETRY_MS = 1500;
export const COLD_RETRY_MAX = 40;
export const coldRetryDelay = (attempt: number): number => Math.min(800, 100 + attempt * 120);

export const PALETTE = ["#2383e2", "#33b679", "#e67c73", "#f6bf26", "#8e24aa", "#0b8043", "#d50000", "#039be5"];

export const STATE_LABEL: Record<MentorTopicState, string> = {
  sin_tratar: "Sin tratar",
  practicando: "Practicando",
  consolidado: "Consolidado",
  completo: "Completo",
  examen_pendiente: "Examen pendiente",
  no_encontrado: "No encontrado",
};
export const STATE_COLOUR: Record<MentorTopicState, string> = {
  sin_tratar: "var(--nv-faint)",
  practicando: "var(--nv-accent)",
  consolidado: "var(--nv-warn)",
  completo: "var(--nv-mint)",
  examen_pendiente: "var(--nv-warn)",
  no_encontrado: "var(--nv-danger)",
};
/** Un símbolo por estado: el estado no depende solo del color. */
export const STATE_GLYPH: Record<MentorTopicState, string> = { sin_tratar: "○", practicando: "◐", consolidado: "◑", completo: "●", examen_pendiente: "◔", no_encontrado: "⚠" };
export const DELIVERABLE_LABEL: Record<MentorDeliverableStatus, string> = { idea: "Idea", en_curso: "En curso", hecho: "Hecho" };
export const DELIVERABLE_COLOUR: Record<MentorDeliverableStatus, string> = { idea: "var(--nv-faint)", en_curso: "var(--nv-accent)", hecho: "var(--nv-mint)" };
export const STATUS_LABEL: Record<MentorPlanStatus, string> = { activo: "Activo", futuro: "Futuro", terminado: "Terminado", propuesto: "Propuesto" };
export const STATUS_COLOUR: Record<MentorPlanStatus, string> = { activo: "var(--nv-mint)", futuro: "var(--nv-accent)", terminado: "var(--nv-faint)", propuesto: "var(--nv-warn)" };

export const monthNow = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
export const monthLabel = (m: string): string => {
  const [y, mm] = m.split("-").map(Number);
  const t = new Date(y!, mm! - 1, 1).toLocaleDateString("es", { month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
export const DAY_SHORT = ["L", "M", "X", "J", "V", "S", "D"];
export const DAY_LONG = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
export const num1 = (n: number): string => String(Math.round(n * 10) / 10).replace(".", ",");
/** «3 Desktop Apps (Electron)» → «Desktop Apps (Electron)». */
export const cleanBranch = (n: string): string => n.replace(/^[\d.\s_-]+/, "");

/** La rama de la vault a la que pertenece sobre todo un subplan (el 2.º tramo de la ruta de sus temas), para rotular su tarjeta. */
export function branchOf(sub: MentorSubplan): string {
  const count = new Map<string, number>();
  for (const t of sub.topics) {
    const seg = t.folder.split("/")[1];
    if (seg) count.set(seg, (count.get(seg) ?? 0) + 1);
  }
  const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return top ? cleanBranch(top) : "";
}

export async function openGoalInMetas(id: string): Promise<void> {
  if (useApp.getState().info?.goals_available === false) return;
  await useGoals.getState().open(id);
  useApp.getState().setModule("metas");
}

export async function openProjectInProyectos(id: string): Promise<void> {
  if (useApp.getState().info?.projects_available === false) return;
  const { useProjects } = await import("../../store/projects");
  if (useApp.getState().info?.projects_available === false) return;
  await useProjects.getState().open(id);
  useApp.getState().setModule("proyectos");
}

/** Clave de la pestaña recordada de un plan (el mismo almacén que la navegación persistida). */
export const planTabKey = (planId: string): string => `mentor.planTab.${planId}`;
/**
 * Modo GLOBAL del Mentor («planeacion» | «ejecucion»), elegido en la barra lateral: manda sobre todos los planes. Sin elegir, un plan
 * mantenido abre en ejecución y uno propuesto (aún por decidir) en planeación (ver `defaultModeOf` en mentorNav.ts).
 */
export const MODE_KEY = "mentor.mode";
export const PLAN_TABS = ["plan", "agenda", "practica", "entregables", "cambios"] as const;
export type PlanTab = (typeof PLAN_TABS)[number];

/** Clave de la vista recordada de la Agenda (dia · semana · mes · calendario), por plan. */
export const agendaViewKey = (planId: string): string => `mentor.agendaView.${planId}`;

/** Clave del área elegida en la barra (subplan o «__bases»; vacío = Vista general): la misma que usaba el filtro de la Agenda. */
export const agendaAreaKey = (planId: string): string => `mentor.agendaArea.${planId}`;
/** Clave de la pestaña de una página del plan (Vista general, un área o Bases): `semana` · `calendario` · `temas`/`area` · `proyectos` · `detalles`. */
export const pageTabKey = (planId: string, scope: string): string => `mentor.pageTab.${planId}.${scope}`;

/** Clave de la sub-vista recordada de «Mi plan» (Resumen, Temas, Cobertura, Ejecutar plan…), por plan. */
export const planSectionKey = (planId: string): string => `mentor.planSection.${planId}`;
/** La opción elegida dentro de «Preparar» (ejecutar · cobertura · antigravity), por plan. */
export const prepareTabKey = (planId: string): string => `mentor.prepareTab.${planId}`;

/**
 * Abre una sub-vista de «Mi plan» (`id` con o sin el prefijo `sec-`: «ejecutar», «sec-ejecutar») y, ya pintada, se coloca en ella.
 * Sustituye al antiguo «saltar a la sección» de la tabla de contenido: ahora cada sección es una sub-vista, no un tramo de la página.
 * Quien la llame desde otra pestaña debe cambiar también la pestaña (`openPlanTab` / `changeTab("plan")`).
 */
export function openPlanSection(planId: string, id: string): void {
  const key = id.replace(/^sec-/, "");
  useNavState.getState().set(planSectionKey(planId), key);
  if (key === "ejecutar" || key === "cobertura" || key === "antigravity") useNavState.getState().set(prepareTabKey(planId), key);
  setTimeout(() => {
    const el = document.getElementById(`sec-${key}`);
    el?.scrollIntoView?.({ block: "start" });
    el?.focus?.({ preventScroll: true });
  }, 60);
}

/** Abre un plan en una pestaña concreta (enlace profundo interno: «Ver cambios», «Ver entregables»…). */
export function openPlanTab(planId: string, tab: PlanTab): void {
  const nav = useNavState.getState();
  nav.set(planTabKey(planId), tab);
  nav.set(MODE_KEY, "planeacion");
  nav.set("mentor.view", `plan:${planId}`);
}

/** Abre la página de un ÁREA del plan (Agenda → área → pestaña «Temas»): «Ver en el plan» tras añadir temas de referencia. */
export function openPlanAreaTopics(planId: string, subplanId: string): void {
  const nav = useNavState.getState();
  nav.set(agendaAreaKey(planId), subplanId);
  nav.set(pageTabKey(planId, subplanId), "temas");
  nav.set(planTabKey(planId), "agenda");
  nav.set(MODE_KEY, "planeacion");
  nav.set("mentor.view", `plan:${planId}`);
}

/** Abre la sub-vista «Registros» del plan (desde la Ejecución, el botón «Registros»). */
export function openPlanRecords(planId: string): void {
  openPlanTab(planId, "plan");
  openPlanSection(planId, "registros");
}

/**
 * Fecha pedida para la Agenda de un plan (AAAA-MM-DD), escrita por un enlace profundo («ver este mes en la Agenda») y consumida una sola
 * vez: la Agenda puede leerla al montarse; si no lo hace, la sub-interfaz del plan la aplica con el selector «Ir a la fecha».
 */
export const agendaDateKey = (planId: string): string => `mentor.agendaDate.${planId}`;

/** Abre la pestaña Agenda de un plan en una fecha y una vista (por defecto, la vista Mes de ese mes). */
export function openAgendaAt(planId: string, date: string, view: "dia" | "semana" | "mes" | "calendario" = "mes"): void {
  const nav = useNavState.getState();
  nav.set(agendaViewKey(planId), view);
  nav.set(agendaDateKey(planId), date);
  nav.set(planTabKey(planId), "agenda");
  nav.set(MODE_KEY, "planeacion");
  nav.set("mentor.view", `plan:${planId}`);
}

/** Entre dos recargas por volver a la ventana pasa al menos esto (focus y visibilitychange saltan juntos; FileWatcher ya avisa cambios reales). */
const REFOCUS_MIN_MS = 60_000;

/** Caché de última lectura (1 solo plan activo en memoria): si el módulo se desmonta y vuelve a montarse con la misma versión, pinta al instante sin retener planes antiguos. */
let planDataCache: { key: string; version: number; getFn: typeof api.mentorPlanGet; data: Loaded } | null = null;
export function clearPlanDataCache(): void {
  planDataCache = null;
}

/** Carga un plan (o, sin id, el resumen: el plan por defecto con todos los planes) con el reintento de la vault fría. */
export function usePlanData(id: string | undefined) {
  const planVersion = useMentor((s) => s.planVersion);
  const visible = useModuleVisible();
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const cacheKey = id ?? "__default__";
  const initialHit = planDataCache && planDataCache.key === cacheKey && planDataCache.getFn === api.mentorPlanGet ? planDataCache : null;
  const [data, setDataState] = useState<Loaded | null>(() => initialHit?.data ?? null);
  const [warming, setWarming] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);
  // petición en curso y número de la última: una lectura más nueva manda (no se pisa con una vieja que llega tarde) y el refresco al volver
  // a la ventana no lanza otra mientras hay una en vuelo
  const inflight = useRef(0);
  const seq = useRef(0);
  const setData: React.Dispatch<React.SetStateAction<Loaded | null>> = useCallback(
    (updater) => {
      setDataState((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        if (next) planDataCache = { key: cacheKey, version: useMentor.getState().planVersion, getFn: api.mentorPlanGet, data: next };
        return next;
      });
    },
    [cacheKey],
  );
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    const current = (): boolean => alive.current && seq.current === mine;
    inflight.current++;
    setError("");
    try {
      for (let i = 0; i < COLD_RETRY_MAX; i++) {
        const r = id ? await api.mentorPlanGet(id, { skipItems: true }) : await api.mentorPlanGet(id);
        if (!current()) return;
        if (!r.loading) {
          planDataCache = { key: cacheKey, version: useMentor.getState().planVersion, getFn: api.mentorPlanGet, data: r };
          setDataState(r);
          setWarming(false);
          return;
        }
        setWarming(true);
        await new Promise((ok) => setTimeout(ok, coldRetryDelay(i)));
        if (!current()) return;
      }
      throw new Error("El índice de la vault tarda demasiado en estar listo. Inténtalo de nuevo en un momento.");
    } catch (e) {
      if (current()) {
        setWarming(false);
        setError((e as Error).message);
      }
    } finally {
      inflight.current--;
    }
  }, [id, cacheKey]);
  useEffect(() => {
    if (planDataCache && planDataCache.key === cacheKey && planDataCache.version === planVersion && planDataCache.getFn === api.mentorPlanGet) {
      setDataState(planDataCache.data);
      return;
    }
    void load();
  }, [load, planVersion, cacheKey]);
  // Refresca al cambiar de día. Recuperar el foco también sirve de respaldo al vigilante.
  useEffect(() => {
    let last = Date.now();
    let lastDay = todayIso();
    const refresh = (): void => {
      if (!visibleRef.current) return;
      const nowDay = todayIso();
      const dayChanged = nowDay !== lastDay;
      if (document.visibilityState === "hidden" || (!dayChanged && Date.now() - last < REFOCUS_MIN_MS) || inflight.current > 0) return;
      last = Date.now();
      lastDay = nowDay;
      void load();
    };
    const dayTimer = window.setInterval(() => {
      if (!visibleRef.current) return;
      const nowDay = todayIso();
      if (nowDay !== lastDay && inflight.current === 0) {
        lastDay = nowDay;
        last = Date.now();
        void load();
      }
    }, 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(dayTimer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);
  return { data, warming, error, reload: load, setData };
}
