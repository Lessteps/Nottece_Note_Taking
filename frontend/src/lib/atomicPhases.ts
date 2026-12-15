/**
 * Pure phase-grouping helper for Atomic Learning.
 * Ensures NO area ever dumps 50-100+ topics into one flat list:
 * - Groups plan topics by their subject/group AND parent unit number (e.g. 2.1.2, 4.1, 6.0)
 *   and splits any remaining large chunk into sequential Phases of at most MAX_TOPICS_PER_PHASE (8).
 * - Maps unresolved errors and corrections to their exact Phase (never dumping them in one global wall).
 */

import type { AtomicErrorSummary, AtomicScanResult, AtomicUnit } from "./atomicTypes";
import type { MentorPlan } from "./types";

export const MAX_TOPICS_PER_PHASE = 8;

export interface PhaseTopicItem {
  key: string;
  area: string;
  subplanId: string;
  phaseOrder: number;
  phaseTitle: string;
  atomOrder: number;
  /** Continuous 1-based position across the active path/area (1, 2, 3, ..., 10, ...) without resetting per phase. */
  sequenceNumber: number;
  title: string;
  description: string;
  prerequisites: string[];
  language: string;
  /** True when this node is the integrative end-of-phase Capstone combining all topics in the phase. */
  isCapstone?: boolean;
  generatedAtom?: AtomicUnit;
}

export interface PhaseErrorEntry {
  id: string;
  category: string;
  description: string;
  repeatCount: number;
  exerciseNoteId: string;
}

export interface PhaseCorrectionEntry {
  exerciseTitle: string;
  noteId: string;
  bestScore: number;
  attempts: number;
  mastered: boolean;
}

export interface AtomicPhaseGroup {
  key: string;
  order: number;
  title: string;
  area: string;
  trackId: string;
  trackTitle: string;
  topics: PhaseTopicItem[];
  generatedCount: number;
  masteredCount: number;
  totalCount: number;
  progressPct: number;
  gate: "locked" | "unlocked" | "mastered" | "ungenerated";
  errors: PhaseErrorEntry[];
  corrections: PhaseCorrectionEntry[];
}

export interface AtomicTrackSummary {
  id: string;
  title: string;
  masteredCount: number;
  totalCount: number;
}

export interface AtomicAreaSection {
  id: string;
  area: string;
  objective?: string;
  activeTrackId?: string;
  activeTrackTitle?: string;
  tracks: AtomicTrackSummary[];
  phases: AtomicPhaseGroup[];
  generatedCount: number;
  masteredCount: number;
  totalCount: number;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function inferLanguage(area: string, groupTitle: string): string {
  const txt = `${area} ${groupTitle}`.toLowerCase();
  if (txt.includes("python")) return "python";
  if (txt.includes("typescript")) return "typescript";
  if (txt.includes("javascript")) return "javascript";
  if (txt.includes("sql") || txt.includes("database")) return "sql";
  if (txt.includes("html")) return "html";
  if (txt.includes("css")) return "css";
  if (txt.includes("shell") || txt.includes("terminal") || txt.includes("git") || txt.includes("tooling")) return "shell";
  return "python";
}

/** Extracts parent unit key like "2.1.2" from "2.1.2.3 Booleans", or "4.1" from "4.1.2 Stateless". */
function parentUnitKey(title: string): string | null {
  const m = /^(\d+(?:\.\d+)+)\b/.exec(title.trim());
  if (!m || !m[1]) return null;
  const parts = m[1].split(".");
  if (parts.length >= 4) return parts.slice(0, 3).join(".");
  if (parts.length === 3) return parts.slice(0, 3).join(".");
  return parts.slice(0, 2).join(".");
}

function cleanTitle(title: string): string {
  return title.replace(/^\d+(?:\.\d+)*\s+/, "").trim() || title.trim();
}

function chunkList<T>(items: T[], maxSize: number): T[][] {
  if (items.length <= maxSize) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += maxSize) {
    chunks.push(items.slice(i, i + maxSize));
  }
  return chunks;
}

function isCapstoneTitle(title: string): boolean {
  return /\b(capstone|phase\s+\d+\s+(review|boss|synthesis|capstone))\b/i.test(title);
}

/**
 * Ensures every multi-topic phase ends with a Phase Capstone node that combines all topics in that phase.
 * If the phase already ends with a generated Capstone atom, marks it as `isCapstone: true` without duplicating.
 */
function appendPhaseCapstone(
  phase: Omit<AtomicPhaseGroup, "generatedCount" | "masteredCount" | "totalCount" | "progressPct" | "gate" | "errors" | "corrections">,
  subplanId: string,
  byTitle: ReadonlyMap<string, AtomicUnit>,
): Omit<AtomicPhaseGroup, "generatedCount" | "masteredCount" | "totalCount" | "progressPct" | "gate" | "errors" | "corrections"> {
  if (phase.topics.length < 2) return phase;
  const marked = phase.topics.map((t) => (isCapstoneTitle(t.title) ? { ...t, isCapstone: true } : t));
  if (marked.some((t) => t.isCapstone)) {
    return { ...phase, topics: marked };
  }
  const regularTitles = marked.map((t) => cleanTitle(t.title));
  const capstoneTitle = `Phase ${String(phase.order).padStart(2, "0")} Capstone`;
  const matched = byTitle.get(norm(capstoneTitle));
  const lang = marked[0]?.language || "python";
  const preview = regularTitles.slice(0, 4).join(", ") + (regularTitles.length > 4 ? ` +${regularTitles.length - 4} more` : "");
  const capstoneNode: PhaseTopicItem = {
    key: matched ? matched.folder : `${phase.key}::capstone`,
    area: phase.area,
    subplanId,
    phaseOrder: phase.order,
    phaseTitle: phase.title,
    atomOrder: marked.length + 1,
    sequenceNumber: 0,
    title: matched?.title || capstoneTitle,
    description:
      matched?.concept ||
      `Integrative Phase Capstone combining all ${marked.length} topics (${preview}). Master at 100/100 to complete this phase.`,
    prerequisites: marked.map((t) => t.title),
    language: lang,
    isCapstone: true,
    ...(matched ? { generatedAtom: matched } : {}),
  };
  return { ...phase, topics: [...marked, capstoneNode] };
}

function attachPhaseTelemetry(
  phase: Omit<AtomicPhaseGroup, "generatedCount" | "masteredCount" | "totalCount" | "progressPct" | "gate" | "errors" | "corrections">,
  allErrors: readonly AtomicErrorSummary[],
): AtomicPhaseGroup {
  const noteIds = new Set<string>();
  const corrections: PhaseCorrectionEntry[] = [];
  let generatedCount = 0;
  let masteredCount = 0;

  for (const t of phase.topics) {
    const atom = t.generatedAtom;
    if (!atom) continue;
    generatedCount += 1;
    if (atom.gate === "mastered") masteredCount += 1;
    for (const ex of atom.exercises) {
      noteIds.add(ex.noteId);
      if (ex.attempts > 0 && ex.bestScore !== null) {
        corrections.push({
          exerciseTitle: ex.title,
          noteId: ex.noteId,
          bestScore: ex.bestScore,
          attempts: ex.attempts,
          mastered: ex.mastered,
        });
      }
    }
  }

  const errors: PhaseErrorEntry[] = allErrors
    .filter((e) => e.exerciseNoteId && noteIds.has(e.exerciseNoteId))
    .map((e) => ({
      id: e.id,
      category: e.category,
      description: e.description,
      repeatCount: e.repeatCount,
      exerciseNoteId: e.exerciseNoteId,
    }));

  const totalCount = phase.topics.length;
  const progressPct = totalCount > 0 ? Math.round((masteredCount / totalCount) * 100) : 0;
  const allAtomsLocked =
    generatedCount > 0 &&
    generatedCount === totalCount &&
    phase.topics.every((t) => t.generatedAtom?.gate === "locked");

  const gate: AtomicPhaseGroup["gate"] =
    generatedCount === 0
      ? "ungenerated"
      : masteredCount === totalCount && totalCount > 0
        ? "mastered"
        : allAtomsLocked
          ? "locked"
          : "unlocked";

  return {
    ...phase,
    generatedCount,
    masteredCount,
    totalCount,
    progressPct,
    gate,
    errors,
    corrections,
  };
}

export function buildPhasedAtomicAreas(
  plan: MentorPlan | null | undefined,
  scan: AtomicScanResult | null,
  navSelection: string,
): AtomicAreaSection[] {
  const allErrors = scan?.unresolvedErrors ?? [];
  const allGeneratedAtoms = (scan?.areas ?? []).flatMap((a) => a.phases.flatMap((p) => p.atoms));
  const byTitle = new Map<string, AtomicUnit>();
  for (const atom of allGeneratedAtoms) {
    byTitle.set(norm(atom.title), atom);
  }

  // Standalone fallback (no Mentor plan loaded)
  if (!plan) {
    return (scan?.areas ?? []).map((a) => {
      const phases = a.phases.map((p) =>
        attachPhaseTelemetry(
          {
            key: p.folder,
            order: p.order,
            title: p.title,
            area: a.area,
            trackId: norm(a.area) || "general",
            trackTitle: a.area,
            topics: p.atoms.map((atom) => ({
              key: atom.folder,
              area: a.area,
              subplanId: a.area,
              phaseOrder: p.order,
              phaseTitle: p.title,
              atomOrder: atom.order,
              sequenceNumber: 0,
              title: atom.title,
              description: atom.concept || `Focused atomic unit on ${atom.title}.`,
              prerequisites: atom.prerequisites,
              language: atom.language,
              generatedAtom: atom,
            })),
          },
          allErrors,
        ),
      );
      let seq = 0;
      const numberedPhases = phases.map((p) => ({
        ...p,
        topics: p.topics.map((t) => ({ ...t, sequenceNumber: ++seq })),
      }));
      return {
        id: a.area,
        area: a.area,
        tracks: [{ id: norm(a.area) || "general", title: a.area, masteredCount: a.masteredAtoms, totalCount: a.totalAtoms }],
        phases: numberedPhases,
        generatedCount: a.totalAtoms,
        masteredCount: a.masteredAtoms,
        totalCount: a.totalAtoms,
      };
    });
  }

  let selectedSubplanId: string | null = null;
  let selectedTrackId: string | null = null;
  if (navSelection.startsWith("atomic:track:")) {
    const rest = navSelection.slice("atomic:track:".length);
    const sep = rest.indexOf(":");
    if (sep > 0) {
      selectedSubplanId = rest.slice(0, sep);
      selectedTrackId = rest.slice(sep + 1);
    }
  } else if (navSelection.startsWith("atomic:area:")) {
    selectedSubplanId = navSelection.slice("atomic:area:".length);
  }

  const basesGroupIdsOf = (sp: MentorPlan["subplans"][number]): Set<string> => {
    const ids = new Set<string>(["bases"]);
    for (const g of sp.groups ?? []) {
      if (g.kind === "bases") ids.add(g.id);
    }
    return ids;
  };

  const subplans: MentorPlan["subplans"] =
    navSelection === "atomic:bases"
      ? plan.subplans.filter((sp) => {
          const bIds = basesGroupIdsOf(sp);
          return sp.topics.some((t) => Boolean(t.group && bIds.has(t.group)));
        })
      : selectedSubplanId
        ? plan.subplans.filter((sp) => sp.id === selectedSubplanId)
        : plan.subplans;

  const sections: AtomicAreaSection[] = [];

  for (const sp of subplans) {
    const bIds = basesGroupIdsOf(sp);
    const relevantTopics =
      navSelection === "atomic:bases"
        ? sp.topics.filter((t) => Boolean(t.group && bIds.has(t.group)))
        : sp.topics.filter((t) => !t.group || !bIds.has(t.group));

    const orderedGroups = [...(sp.groups ?? [])]
      .filter((g) => (navSelection === "atomic:bases" ? g.kind === "bases" : g.kind !== "bases"))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const groupTitles = new Map<string, string>();
    for (const g of orderedGroups) groupTitles.set(g.id, g.title);

    const allPhases: AtomicPhaseGroup[] = [];
    const placedAtomFolders = new Set<string>();
    let phaseOrder = 0;

    // Group plan topics in the exact order defined by sp.groups (matching Canvas mode's groupTabsOf)
    const byGroupOrder: string[] = [];
    const byGroup = new Map<string, typeof relevantTopics>();
    for (const g of orderedGroups) {
      byGroupOrder.push(g.id);
      byGroup.set(g.id, []);
    }
    for (const t of relevantTopics) {
      const gid = t.group && byGroup.has(t.group) ? t.group : (t.group || "general");
      if (!byGroup.has(gid)) {
        byGroupOrder.push(gid);
        byGroup.set(gid, []);
      }
      byGroup.get(gid)!.push(t);
    }
    // Keep only groups that actually have topics
    const activeGroupOrder = byGroupOrder.filter((gid) => (byGroup.get(gid)?.length ?? 0) > 0);

    // 1. Existing generated _atomic/ phases belonging to this area, matched to their exact track/group
    const matchingAtomicAreas = (scan?.areas ?? []).filter((a) => {
      const aNorm = norm(a.area);
      const spNorm = norm(sp.area);
      if (aNorm === spNorm || aNorm.includes(spNorm) || spNorm.includes(aNorm)) return true;
      return relevantTopics.some((t) => norm(t.folder).includes(aNorm));
    });

    const resolveTrackForAtomicArea = (atomicAreaName: string): { id: string; title: string } => {
      const aNorm = norm(atomicAreaName);
      for (const gid of activeGroupOrder) {
        const gTitle = groupTitles.get(gid) || (gid === "bases" ? "Bases" : sp.area);
        const gNorm = norm(gTitle);
        if (aNorm.includes(gNorm) || gNorm.includes(aNorm)) {
          return { id: gid, title: gTitle };
        }
        const gTopics = byGroup.get(gid) ?? [];
        if (gTopics.some((t) => norm(t.folder).includes(aNorm))) {
          return { id: gid, title: gTitle };
        }
      }
      const firstGid = activeGroupOrder[0] || "general";
      return { id: firstGid, title: groupTitles.get(firstGid) || atomicAreaName };
    };

    for (const atomicArea of matchingAtomicAreas) {
      const track = resolveTrackForAtomicArea(atomicArea.area);
      for (const p of atomicArea.phases) {
        phaseOrder += 1;
        const topics: PhaseTopicItem[] = p.atoms.map((atom) => {
          placedAtomFolders.add(atom.folder);
          return {
            key: atom.folder,
            area: atomicArea.area,
            subplanId: sp.id,
            phaseOrder,
            phaseTitle: p.title,
            atomOrder: atom.order,
            sequenceNumber: 0,
            title: atom.title,
            description: atom.concept || `Focused atomic unit on ${atom.title}.`,
            prerequisites: atom.prerequisites,
            language: atom.language,
            generatedAtom: atom,
          };
        });
        allPhases.push(
          attachPhaseTelemetry(
            appendPhaseCapstone(
              {
                key: `gen:${p.folder}`,
                order: phaseOrder,
                title: `${atomicArea.area} — ${p.title}`,
                area: atomicArea.area,
                trackId: track.id,
                trackTitle: track.title,
                topics,
              },
              sp.id,
              byTitle,
            ),
            allErrors,
          ),
        );
      }
    }

    // 2. Partition plan topics cleanly into bounded Phases (grouped by subject + parent unit, max 8 per Phase)
    for (const gid of activeGroupOrder) {
      const gTopics = byGroup.get(gid)!;
      const gTitle = groupTitles.get(gid) || (gid === "bases" ? "Bases" : sp.area);
      const lang = inferLanguage(sp.area, gTitle);

      // Sub-group by parent unit number (e.g. 2.1.2, 2.1.3) while preserving original route order
      const buckets: Array<{ label: string; items: typeof relevantTopics }> = [];
      for (const t of gTopics) {
        const matched = byTitle.get(norm(t.title));
        if (matched && placedAtomFolders.has(matched.folder)) continue;

        const uKey = parentUnitKey(t.title);
        const last = buckets[buckets.length - 1];
        if (uKey && last && last.label === uKey && last.items.length < MAX_TOPICS_PER_PHASE) {
          last.items.push(t);
        } else if (!uKey && last && last.label === gid && last.items.length < MAX_TOPICS_PER_PHASE) {
          last.items.push(t);
        } else {
          buckets.push({ label: uKey || gid, items: [t] });
        }
      }

      // Merge tiny 1-2 item consecutive buckets into clean phases up to MAX_TOPICS_PER_PHASE
      // Pass 1: chunk oversized buckets and merge tiny buckets backward into the previous phase
      const merged: Array<{ title: string; items: typeof relevantTopics }> = [];
      for (const b of buckets) {
        for (const chunk of chunkList(b.items, MAX_TOPICS_PER_PHASE)) {
          const prev = merged[merged.length - 1];
          if (prev && prev.items.length + chunk.length <= MAX_TOPICS_PER_PHASE && chunk.length <= 2) {
            prev.items.push(...chunk);
          } else {
            const firstTitle = cleanTitle(chunk[0]?.title || gTitle);
            const phaseLabel =
              buckets.length <= 1
                ? gTitle
                : `${gTitle} · ${firstTitle}`;
            merged.push({ title: phaseLabel, items: [...chunk] });
          }
        }
      }

      // Pass 2: forward-merge any leading/stray 1-2 item phase into the next phase in the same track
      // so no phase is stranded with just 1 topic when neighboring topics exist
      const balanced: Array<{ title: string; items: typeof relevantTopics }> = [];
      for (let i = 0; i < merged.length; i++) {
        const cur = merged[i]!;
        const next = merged[i + 1];
        if (cur.items.length <= 2 && next && cur.items.length + next.items.length <= MAX_TOPICS_PER_PHASE) {
          next.items = [...cur.items, ...next.items];
          next.title = cur.title;
          continue;
        }
        const prev = balanced[balanced.length - 1];
        if (cur.items.length <= 2 && prev && prev.items.length + cur.items.length <= MAX_TOPICS_PER_PHASE) {
          prev.items.push(...cur.items);
          continue;
        }
        balanced.push(cur);
      }

      for (const m of balanced) {
        phaseOrder += 1;
        const pOrder = phaseOrder;
        const topics: PhaseTopicItem[] = m.items.map((t, idx) => {
          const matched = byTitle.get(norm(t.title));
          const prevTitles = m.items.slice(Math.max(0, idx - 2), idx).map((x) => x.title);
          return {
            key: `${sp.id}::${t.folder}`,
            area: sp.area,
            subplanId: sp.id,
            phaseOrder: pOrder,
            phaseTitle: m.title,
            atomOrder: idx + 1,
            sequenceNumber: 0,
            title: t.title,
            description: matched?.concept || `Atomic concept, worked example, and 100/100 practice for ${cleanTitle(t.title)}.`,
            prerequisites: prevTitles,
            language: lang,
            ...(matched ? { generatedAtom: matched } : {}),
          };
        });
        allPhases.push(
          attachPhaseTelemetry(
            appendPhaseCapstone(
              {
                key: `plan:${sp.id}:${gid}:${pOrder}`,
                order: pOrder,
                title: m.title,
                area: sp.area,
                trackId: gid,
                trackTitle: gTitle,
                topics,
              },
              sp.id,
              byTitle,
            ),
            allErrors,
          ),
        );
      }
    }

    // Build track summaries across all phases of this area (for Main Path + Single Path switcher)
    const trackMap = new Map<string, AtomicTrackSummary>();
    for (const p of allPhases) {
      const existing = trackMap.get(p.trackId);
      if (existing) {
        existing.masteredCount += p.masteredCount;
        existing.totalCount += p.totalCount;
      } else {
        trackMap.set(p.trackId, {
          id: p.trackId,
          title: p.trackTitle,
          masteredCount: p.masteredCount,
          totalCount: p.totalCount,
        });
      }
    }
    const tracks = [...trackMap.values()];

    // Filter to the selected Single Path if `atomic:track:<spId>:<trackId>` is active,
    // renumbering phases 1..N and assigning continuous 1..M sequence numbers across all phases
    let seq = 0;
    const visiblePhases = (selectedTrackId
      ? allPhases
          .filter((p) => p.trackId === selectedTrackId)
          .map((p, idx) => ({ ...p, order: idx + 1 }))
      : allPhases
    ).map((p) => ({
      ...p,
      topics: p.topics.map((t) => ({ ...t, sequenceNumber: ++seq })),
    }));

    const totalCount = visiblePhases.reduce((acc, p) => acc + p.totalCount, 0);
    const generatedCount = visiblePhases.reduce((acc, p) => acc + p.generatedCount, 0);
    const masteredCount = visiblePhases.reduce((acc, p) => acc + p.masteredCount, 0);
    const activeTrack = selectedTrackId ? tracks.find((tr) => tr.id === selectedTrackId) : undefined;

    sections.push({
      id: sp.id,
      area: navSelection === "atomic:bases" ? `${sp.area} · Bases` : sp.area,
      objective: sp.objective,
      ...(activeTrack ? { activeTrackId: activeTrack.id, activeTrackTitle: activeTrack.title } : {}),
      tracks,
      phases: visiblePhases,
      generatedCount,
      masteredCount,
      totalCount,
    });
  }

  return sections;
}
