// Mentor — buscador global del plan en la barra lateral: busca en TODAS las áreas y TODOS los temas del plan activo.

import { Check, Search, X } from "lucide-react";
import { useMemo } from "react";
import { basesClassifier, orderedAreas } from "../../lib/planTopicsByArea";
import { topicFolderName } from "../../lib/topicFolderName";
import type { MentorPlan, MentorPlanDerived } from "../../lib/types";
import { focusColour } from "./agendaKit";

export interface PlanSearchAreaHit {
  subplanId: string;
  area: string;
  areaId: string;
  done: number;
  total: number;
}

export interface PlanSearchTopicHit {
  subplanId: string;
  area: string;
  areaId: string;
  folder: string;
  title: string;
  groupLabel: string;
  done: boolean;
  isBase: boolean;
  skipped: boolean;
}

export interface PlanSearchResult {
  areas: PlanSearchAreaHit[];
  topics: PlanSearchTopicHit[];
}

const MAX_TOPICS_SHOWN = 60;

export function normPlanQuery(s: string): string {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function searchPlan(
  plan: Pick<MentorPlan, "subplans">,
  rawQuery: string,
  derived?: Pick<MentorPlanDerived, "subplans"> | null,
): PlanSearchResult {
  const q = normPlanQuery(rawQuery);
  if (!q) return { areas: [], topics: [] };
  const tokens = q.split(/\s+/).filter(Boolean);
  const matchesAll = (haystack: string): boolean => tokens.every((t) => haystack.includes(t));

  const doneSet = new Set<string>();
  for (const sp of derived?.subplans ?? []) {
    for (const t of sp.topics) {
      if (t.state === "completo") doneSet.add(t.folder);
    }
  }

  const isBase = basesClassifier(plan);
  const ordered = orderedAreas(plan);
  const subById = new Map(plan.subplans.map((s) => [s.id, s]));

  const areas: PlanSearchAreaHit[] = [];
  const topics: PlanSearchTopicHit[] = [];

  for (const ord of ordered) {
    const sp = subById.get(ord.subplanId);
    if (!sp) continue;
    const areaId = sp.areaId ?? sp.id;
    const groupById = new Map((sp.groups ?? []).map((g) => [g.id, g.title]));

    let total = 0;
    let done = 0;
    for (const t of sp.topics) {
      if (t.route !== "skipped") {
        total++;
        if (t.completedAt || doneSet.has(t.folder)) done++;
      }
    }

    const areaHaystack = normPlanQuery(`${sp.area} ${sp.objective || ""} ${sp.id}`);
    if (matchesAll(areaHaystack)) {
      areas.push({ subplanId: sp.id, area: sp.area, areaId, done, total });
    }

    for (const t of sp.topics) {
      const displayTitle = (t.title || "").trim() || topicFolderName(t.folder);
      const groupLabel = t.group ? groupById.get(t.group) ?? "" : "";
      const topicHaystack = normPlanQuery(
        `${displayTitle} ${t.folder} ${topicFolderName(t.folder)} ${sp.area} ${groupLabel} ${(t.skills ?? []).join(" ")} ${(t.tags ?? []).join(" ")}`,
      );
      if (matchesAll(topicHaystack)) {
        topics.push({
          subplanId: sp.id,
          area: sp.area,
          areaId,
          folder: t.folder,
          title: displayTitle,
          groupLabel,
          done: Boolean(t.completedAt || doneSet.has(t.folder)),
          isBase: isBase({ subplanId: sp.id, group: t.group }),
          skipped: t.route === "skipped",
        });
      }
    }
  }

  return { areas, topics };
}

export function PlanSidebarSearchInput({
  query,
  onChange,
  onEnter,
}: {
  query: string;
  onChange: (next: string) => void;
  onEnter: () => void;
}) {
  return (
    <div className="flex-none border-b border-line px-2 py-2" data-testid="plan-sidebar-search-wrap">
      <div className="relative flex items-center">
        <Search size={13} className="pointer-events-none absolute left-2.5 text-faint" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault();
              onChange("");
            } else if (e.key === "Enter" && query.trim()) {
              e.preventDefault();
              onEnter();
            }
          }}
          placeholder="Buscar área o tema…"
          aria-label="Buscar en todas las áreas y temas del plan"
          data-testid="plan-sidebar-search"
          className="h-8 w-full rounded-lg border border-line bg-surface pl-8 pr-7 text-[12.5px] text-text placeholder:text-faint focus:border-accent focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Limpiar búsqueda"
            data-testid="plan-sidebar-search-clear"
            className="absolute right-1.5 grid h-5 w-5 place-items-center rounded text-faint hover:bg-hover hover:text-text"
          >
            <X size={12} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}

export function PlanSidebarSearchResults({
  query,
  results,
  onSelectArea,
  onSelectTopic,
}: {
  query: string;
  results: PlanSearchResult;
  onSelectArea: (hit: PlanSearchAreaHit) => void;
  onSelectTopic: (hit: PlanSearchTopicHit) => void;
}) {
  const visibleTopics = useMemo(() => results.topics.slice(0, MAX_TOPICS_SHOWN), [results.topics]);
  const totalHits = results.areas.length + results.topics.length;

  if (totalHits === 0) {
    return (
      <p className="px-2.5 py-3 text-[12px] text-faint" data-testid="plan-sidebar-search-empty">
        Sin resultados para «{query.trim()}».
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1" data-testid="plan-sidebar-search-results">
      <p className="px-2 pb-1 font-mono text-[10px] uppercase tracking-wider text-faint">
        {results.areas.length} {results.areas.length === 1 ? "área" : "áreas"} · {results.topics.length} {results.topics.length === 1 ? "tema" : "temas"}
      </p>

      {results.areas.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <p className="px-2 pt-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-faint">
            Áreas
          </p>
          {results.areas.map((a) => (
            <button
              key={a.subplanId}
              type="button"
              onClick={() => onSelectArea(a)}
              data-testid={`plan-search-area-${a.subplanId}`}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-dim transition-colors hover:bg-hover hover:text-text"
            >
              <span
                aria-hidden
                className="inline-block h-2 w-2 flex-none rounded-full"
                style={{ background: focusColour(a.areaId) }}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium text-text">{a.area}</span>
                <span className="block truncate text-[10.5px] text-faint">
                  {a.done}/{a.total} temas
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      {visibleTopics.length > 0 && (
        <div className="mt-1 flex flex-col gap-0.5">
          <p className="px-2 pt-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-faint">
            Temas
          </p>
          {visibleTopics.map((t) => (
            <button
              key={`${t.subplanId}:${t.folder}`}
              type="button"
              onClick={() => onSelectTopic(t)}
              data-testid={`plan-search-topic-${t.folder}`}
              className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-left text-dim transition-colors hover:bg-hover hover:text-text"
            >
              <span
                aria-hidden
                className="mt-1.5 inline-block h-2 w-2 flex-none rounded-full"
                style={{ background: focusColour(t.areaId) }}
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1">
                  <span className={`block truncate text-[12.5px] ${t.skipped ? "text-faint line-through" : "text-text"}`}>
                    {t.title}
                  </span>
                  {t.done && <Check size={12} className="flex-none text-mint" aria-label="Completado" />}
                </span>
                <span className="block truncate text-[10.5px] text-faint">
                  {t.area}{t.groupLabel ? ` · ${t.groupLabel}` : ""}
                </span>
              </span>
            </button>
          ))}
          {results.topics.length > MAX_TOPICS_SHOWN && (
            <p className="px-2 pt-1 text-[11px] text-faint">
              Mostrando {MAX_TOPICS_SHOWN} de {results.topics.length} temas — afina la búsqueda.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
