// How a goal is shown, for Metas and for Mentor.
import { shortDate, todayIso } from "../../lib/tasks";
import type { GoalCard } from "../../lib/types";

/** Its dates in words, and the colour they go in. */
export function dateLine(g: GoalCard): [string, string] {
  const today = todayIso();
  if (!g.start && !g.end) return ["Sin fechas", "var(--nv-faint)"];
  const span = `${g.start ? shortDate(g.start) : "…"} → ${g.end ? shortDate(g.end) : "…"}`;
  if (!g.end) return [span, "var(--nv-faint)"];
  if (g.overdue) return [`${span} · vencida`, "var(--nv-danger)"];
  if (g.end === today) return [`${span} · termina hoy`, "var(--nv-warn)"];
  const left = g.days_left ?? 0;
  return [`${span} · faltan ${left}d`, left <= 7 ? "var(--nv-warn)" : "var(--nv-faint)"];
}

const CAT_COLOURS = ["#2383e2", "#a855f7", "#33b679", "#ff9632", "#f2555a", "#38bdf8", "#facc15", "#fb7185"];
export function catColour(c: string): string {
  let h = 0;
  for (const ch of c) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CAT_COLOURS[h % CAT_COLOURS.length]!;
}
