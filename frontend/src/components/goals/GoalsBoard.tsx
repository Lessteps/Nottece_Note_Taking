// Minimalist, communicative Goals Board inspired by the clean Projects layout:
// Breadcrumb header, Tablero / Lista toggle, search, clean progress bars,
// next actionable step visible from the board, and 1-click Mentor Plan linking.

import { ArrowRight, GraduationCap, LayoutGrid, List, Plus, Search, Target } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/bridge";
import { shortDate, todayIso } from "../../lib/tasks";
import type { GoalCard, GoalTreeNode } from "../../lib/types";
import { useApp } from "../../store/app";
import { pct, useGoals } from "../../store/goals";
import { GhostButton, inputBase, PrimaryButton } from "../common/forms";
import { cn, openMenu } from "../ui";
import { LinkMentorPlanDialog } from "./LinkMentorPlanDialog";

const SORTS: Array<[string, string]> = [
  ["priority", "Prioridad"],
  ["progress", "Progreso"],
  ["end", "Fecha de fin"],
  ["name", "Nombre"],
  ["manual", "Manual"],
];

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

export function GoalsBoard() {
  const cards = useGoals((s) => s.cards);
  const areas = useGoals((s) => s.areas);
  const meta = useGoals((s) => s.meta);
  const open = useGoals((s) => s.open);
  const setEditing = useGoals((s) => s.setEditing);
  const loadAll = useGoals((s) => s.loadAll);
  const toast = useApp((s) => s.toast);

  const [sort, setSort] = useState("priority");
  const [layout, setLayout] = useState<"board" | "list">("board");
  const [query, setQuery] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [topSubmetasByGoal, setTopSubmetasByGoal] = useState<Record<string, GoalTreeNode[]>>({});

  useEffect(() => {
    let alive = true;
    void api
      .goalsTree()
      .then((trees) => {
        if (!alive) return;
        const map: Record<string, GoalTreeNode[]> = {};
        for (const t of trees ?? []) {
          if (t?.goal?.id) map[t.goal.id] = Array.isArray(t.items) ? t.items : [];
        }
        setTopSubmetasByGoal(map);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [cards]);

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? cards.filter(
          (g) =>
            (g.name ?? "").toLowerCase().includes(q) ||
            (g.description ?? "").toLowerCase().includes(q),
        )
      : cards;
    return [...list].sort((a, b) => {
      if (sort === "end") return (a.end ?? "9999").localeCompare(b.end ?? "9999");
      if (sort === "progress") return b.progress - a.progress;
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "manual") return (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name);
      return b.priority - a.priority || (a.end ?? "9999").localeCompare(b.end ?? "9999");
    });
  }, [cards, query, sort]);

  const activeCount = useMemo(() => cards.filter((c) => c.status === "activa").length, [cards]);
  const doneCount = useMemo(() => cards.filter((c) => c.status === "completada").length, [cards]);

  const setStatus = async (g: GoalCard, status: string) => {
    try {
      await api.goalsUpdate(g.id, { status });
      await loadAll();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-bg">
      {/* Top Breadcrumb Bar (Projects style) */}
      <header className="flex h-12 items-center justify-between border-b border-line bg-panel px-6">
        <div className="flex items-center gap-1.5 text-[12px] text-dim">
          <span>Workspace</span>
          <span>›</span>
          <span>Metas</span>
          <span>›</span>
          <span className="font-medium text-text">{layout === "board" ? "Tablero" : "Lista"}</span>
        </div>
        <div className="flex items-center gap-2">
          <GhostButton onClick={() => setLinkOpen(true)} data-testid="goals-link-mentor-btn">
            <GraduationCap size={14} /> Vincular plan Mentor
          </GhostButton>
          <PrimaryButton onClick={() => setEditing("")}>
            <Plus size={14} /> Nueva meta
          </PrimaryButton>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-5 px-6 py-6">
        {/* Clean Title + Concise Summary */}
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-card text-accent-text">
              <Target size={16} />
            </span>
            <h1 className="text-[22px] font-bold tracking-tight text-text">Metas</h1>
          </div>
          <p className="text-[12.5px] text-dim">
            {filteredCards.length} de {cards.length} metas · {activeCount} en curso · {doneCount} completadas
          </p>
        </div>

        {/* Toolbar: Tablero / Lista + Search + Sort */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div className="inline-flex rounded-lg border border-line bg-panel p-0.5">
            <button
              type="button"
              onClick={() => setLayout("board")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[12px] font-medium transition-colors",
                layout === "board" ? "bg-card text-text shadow-xs" : "text-dim hover:text-text",
              )}
            >
              <LayoutGrid size={13} /> Tablero
            </button>
            <button
              type="button"
              onClick={() => setLayout("list")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[12px] font-medium transition-colors",
                layout === "list" ? "bg-card text-text shadow-xs" : "text-dim hover:text-text",
              )}
            >
              <List size={13} /> Lista
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar metas…"
                className={cn(inputBase, "w-52 py-1 pl-8 text-[12px]")}
              />
            </div>
            <select
              className={cn(inputBase, "py-1 text-[12px]")}
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              {SORTS.map(([k, l]) => (
                <option key={k} value={k}>Ordenar: {l}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Empty State */}
        {filteredCards.length === 0 && (
          <div className="rounded-2xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
            <p className="text-[13.5px] font-medium text-text">No hay metas todavía</p>
            <p className="mx-auto mt-1 max-w-md text-[12px] text-dim">
              Crea una meta manual o vincula directamente tu plan de Mentor para dividir sus fases en submetas que se autocompletan solas.
            </p>
            <div className="mt-4 flex items-center justify-center gap-2">
              <GhostButton onClick={() => setLinkOpen(true)}>
                <GraduationCap size={14} /> Vincular plan Mentor
              </GhostButton>
              <PrimaryButton onClick={() => setEditing("")}>
                <Plus size={14} /> Nueva meta
              </PrimaryButton>
            </div>
          </div>
        )}

        {/* Board Layout (Clean Projects-style Cards) */}
        {layout === "board" && filteredCards.length > 0 && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredCards.map((g) => {
              const progressPct = Math.round((g.progress || 0) * 100);
              const areaObj = areas.find((a) => a.id === g.area);
              const isMentorLinked = (g.description ?? "").includes("Mentor") || g.icon === "🎓";
              const counts = Array.isArray(g.counts) ? g.counts : [0, 0];
              const pending = Math.max(0, (counts[1] ?? 0) - (counts[0] ?? 0));
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => void open(g.id)}
                  onContextMenu={(e) =>
                    openMenu(e, [
                      { label: "Abrir", onSelect: () => void open(g.id) },
                      { label: "Editar…", onSelect: () => setEditing(g.id) },
                      ...(meta?.statuses ?? [])
                        .filter((s) => s !== g.status)
                        .map((s) => ({ label: `Marcar «${s}»`, onSelect: () => void setStatus(g, s) })),
                    ])
                  }
                  className="group flex flex-col justify-between gap-4 rounded-xl border border-line bg-card p-4 text-left transition-colors hover:border-accent/60"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-panel text-[16px]">
                        {g.icon || "🎯"}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[10.5px] text-faint">
                          {areaObj && <span className="truncate">{areaObj.name}</span>}
                          {isMentorLinked && (
                            <span className="rounded bg-accent/15 px-1.5 py-0.5 font-mono text-[9.5px] text-accent-text">
                              Mentor
                            </span>
                          )}
                        </div>
                        <h3 className="truncate text-[14.5px] font-semibold text-text">{g.name}</h3>
                      </div>
                    </div>
                    <span
                      className="shrink-0 rounded-md border border-line bg-panel px-2 py-0.5 text-[10.5px] font-medium capitalize text-dim"
                    >
                      {g.status}
                    </span>
                  </div>

                  {/* Clean Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="text-dim">Progreso</span>
                      <span className="font-mono text-text">
                        {g.counts[0]}/{g.counts[1]} submetas · {progressPct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${progressPct}%`, background: g.colour || "var(--nv-accent)" }}
                      />
                    </div>
                  </div>

                  {/* Per-area / top submeta progress preview directly from the overview board */}
                  {(topSubmetasByGoal[g.id]?.length ?? 0) > 0 && (
                    <div className="space-y-1.5 rounded-lg border border-line/60 bg-panel/60 p-2.5">
                      {topSubmetasByGoal[g.id]!.slice(0, 5).map((sub) => {
                        const subPct = Math.round((sub.progress || 0) * 100);
                        return (
                          <div key={sub.id} className="space-y-0.5">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="truncate text-dim">{sub.name}</span>
                              <span className="shrink-0 font-mono text-[10.5px] text-text">{subPct}%</span>
                            </div>
                            <div className="h-1 w-full overflow-hidden rounded-full bg-bg">
                              <div
                                className="h-full rounded-full bg-accent/80 transition-all"
                                style={{ width: `${subPct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                      {(topSubmetasByGoal[g.id]?.length ?? 0) > 5 && (
                        <div className="text-[10.5px] text-faint">
                          +{topSubmetasByGoal[g.id]!.length - 5} áreas/submetas más…
                        </div>
                      )}
                    </div>
                  )}

                  {/* Footer: Next actionable step + arrow */}
                  <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2.5 text-[11.5px] text-dim">
                    <span className="truncate">
                      {g.next
                        ? `Siguiente: ${g.next.name}`
                        : pending > 0
                          ? `${pending} pendiente${pending !== 1 ? "s" : ""}`
                          : g.counts[1] > 0
                            ? "Todas completadas ✓"
                            : "Sin submetas aún"}
                    </span>
                    <ArrowRight size={13} className="shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-text" />
                  </div>
                </button>
              );
            })}

            {/* Dashed "+ Nueva meta" Card (Projects style) */}
            <button
              type="button"
              onClick={() => setEditing("")}
              className="flex min-h-[156px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line bg-panel/30 p-4 text-[12.5px] font-medium text-dim transition-colors hover:border-accent/60 hover:text-text"
            >
              <Plus size={16} />
              <span>Nueva meta</span>
            </button>
          </div>
        )}

        {/* List Layout */}
        {layout === "list" && filteredCards.length > 0 && (
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
            {filteredCards.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => void open(g.id)}
                className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-hover/50"
              >
                <span className="text-[16px]">{g.icon || "🎯"}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-semibold text-text">{g.name}</div>
                  {g.next && <div className="truncate text-[11.5px] text-dim">Siguiente: {g.next.name}</div>}
                </div>
                <span className="hidden font-mono text-[11.5px] text-dim sm:inline">
                  {g.counts[0]}/{g.counts[1]} · {pct(g.progress)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-[10.5px] capitalize text-dim">
                  {g.status}
                </span>
                <ArrowRight size={13} className="text-faint" />
              </button>
            ))}
          </div>
        )}
      </div>

      <LinkMentorPlanDialog open={linkOpen} onClose={() => setLinkOpen(false)} />
    </div>
  );
}
