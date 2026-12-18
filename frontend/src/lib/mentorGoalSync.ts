/**
 * Mentor Plan <-> Goals Synchronization Helpers.
 * - Extracts Areas and Phases from a `MentorPlan` (subplans + groups/topics).
 * - Links every phase submeta via `topic_links` (vault topic folders), which `GoalManager`
 *   evaluates live against Mentor mastery (100% atoms mastered + required exam passed)
 *   to compute real `%` progress and auto-complete the submeta automatically.
 */

import type { MentorPlan, MentorPlannedTopic, MentorSubplan } from "./types";

export interface ExtractedMentorPhase {
  key: string;
  planId: string;
  subplanId: string;
  areaName: string;
  phaseName: string;
  topicFolders: string[];
  topics: Array<{ folder: string; title: string }>;
}

export interface ExtractedMentorArea {
  planId: string;
  subplanId: string;
  areaName: string;
  objective: string;
  phases: ExtractedMentorPhase[];
  allTopicFolders: string[];
}

export function extractMentorPlanStructure(plan: MentorPlan): ExtractedMentorArea[] {
  const areas: ExtractedMentorArea[] = [];

  for (const sub of plan.subplans ?? []) {
    const activeTopics = (sub.topics ?? []).filter((t) => t.route !== "skipped" && Boolean(t.folder));
    const phases = groupSubplanTopicsIntoPhases(plan.id, sub, activeTopics);
    const allTopicFolders = [...new Set(activeTopics.map((t) => t.folder))];
    areas.push({
      planId: plan.id,
      subplanId: sub.id,
      areaName: sub.area || "Área sin nombre",
      objective: sub.objective || "",
      phases,
      allTopicFolders,
    });
  }

  return areas;
}

function groupSubplanTopicsIntoPhases(
  planId: string,
  sub: MentorSubplan,
  activeTopics: MentorPlannedTopic[],
): ExtractedMentorPhase[] {
  const byGroup = new Map<string, MentorPlannedTopic[]>();

  // Preserve declared group order if sub.groups exists
  if (Array.isArray(sub.groups) && sub.groups.length > 0) {
    for (const g of sub.groups) {
      const gRec = g as unknown as { title?: string; name?: string; id?: string };
      const label = (gRec.title || gRec.name || gRec.id || "").trim();
      if (label && !byGroup.has(label)) byGroup.set(label, []);
    }
  }

  for (const t of activeTopics) {
    const label = (t.group || "Fase 1 · Fundamentos").trim();
    const list = byGroup.get(label) ?? [];
    list.push(t);
    byGroup.set(label, list);
  }

  const phases: ExtractedMentorPhase[] = [];
  let idx = 0;
  for (const [phaseName, topics] of byGroup.entries()) {
    if (topics.length === 0) continue;
    idx += 1;
    phases.push({
      key: `${sub.id}::${phaseName}`,
      planId,
      subplanId: sub.id,
      areaName: sub.area || "Área",
      phaseName,
      topicFolders: [...new Set(topics.map((t) => t.folder))],
      topics: topics.map((t) => ({ folder: t.folder, title: t.title || t.folder })),
    });
  }

  if (phases.length === 0) {
    phases.push({
      key: `${sub.id}::default`,
      planId,
      subplanId: sub.id,
      areaName: sub.area || "Área",
      phaseName: "Fase 1 · Ruta principal",
      topicFolders: [],
      topics: [],
    });
  }

  return phases;
}

export interface MentorLinkDraftGoal {
  name: string;
  description: string;
  start: string | null;
  end: string | null;
  icon: string;
  colour: string;
  /** Top-level submetas (areas in representative mode, or topics in per_phase mode) */
  items: Array<{
    name: string;
    category: string;
    topic_links: string[];
    notes: string;
    repeat?: string;
    due_time?: string;
    duration_min?: number;
    children?: Array<{
      name: string;
      category: string;
      topic_links: string[];
      notes: string;
      repeat?: string;
      due_time?: string;
      duration_min?: number;
    }>;
  }>;
}

/**
 * Mode 1: Creates 1 Representative Goal for the Mentor Plan.
 * - Each selected Area becomes a parent submeta.
 * - Each Phase inside the Area becomes a child submeta linked via `topic_links`
 *   so it auto-completes when 100% of Mentor requirements for that phase are met.
 * - Also adds a "Metas diarias de ejecución" group (Mentor temas diarios, Práctica diaria,
 *   and Skill Gym) with daily recurrence and default Library time blocks so they sync
 *   directly into the Calendar.
 */
export function buildRepresentativePlanGoal(
  plan: MentorPlan,
  selectedSubplanIds?: string[],
): MentorLinkDraftGoal {
  const allAreas = extractMentorPlanStructure(plan);
  const areas =
    selectedSubplanIds && selectedSubplanIds.length > 0
      ? allAreas.filter((a) => selectedSubplanIds.includes(a.subplanId))
      : allAreas;

  return {
    name: plan.name?.trim() || "Plan Full-Stack Junior (Mentor)",
    description: `Meta representativa vinculada al plan de Mentor (${plan.id}). Cada área y fase se sincroniza y autocompleta al cumplir el 100% de requisitos en Mentor.`,
    start: plan.start || null,
    end: plan.end || null,
    icon: "🎓",
    colour: "#7c5cff",
    items: [
      ...areas.map((area) => ({
        name: area.areaName,
        category: "Mentor",
        topic_links: area.phases.length <= 1 ? area.allTopicFolders : [],
        notes: area.objective ? `Objetivo del área: ${area.objective}` : `Área vinculada a Mentor (${area.areaName}).`,
        children:
          area.phases.length > 1
            ? area.phases.map((ph) => ({
                name: ph.phaseName,
                category: area.areaName,
                topic_links: ph.topicFolders,
                notes: `Fase sincronizada con Mentor (${ph.topics.length} temas). Se autocompleta al dominar todos los temas y aprobar el examen de fase.`,
              }))
            : undefined,
      })),
      {
        name: "Metas diarias por área (Mentor · Práctica · Gimnasio)",
        category: "Diarias",
        topic_links: [],
        notes: "Submetas recurrentes diarias por cada área del plan, conectadas al Calendario con detección automática.",
        children: [
          ...areas.map((area, idx) => {
            const startMin = 8 * 60 + idx * 65;
            const hh = String(Math.floor(startMin / 60)).padStart(2, "0");
            const mm = String(startMin % 60).padStart(2, "0");
            return {
              name: `${area.areaName} · Estudio diario`,
              category: area.areaName,
              topic_links: [],
              repeat: "daily",
              due_time: startMin < 12 * 60 ? `${hh}:${mm}` : undefined,
              duration_min: 60,
              notes: `[auto:mentor_area:${area.subplanId}] Bloque diario de ${area.areaName} (Mentor).`,
            };
          }),
          {
            name: "Práctica diaria / Mapa de Proyectos (SDD)",
            category: "Práctica",
            topic_links: [],
            repeat: "daily",
            due_time: "13:00",
            duration_min: 90,
            notes: "[auto:practice_daily] Se completa automáticamente al avanzar en el entregable diario del Mapa de Proyectos.",
          },
          {
            name: "Gimnasio de Habilidades (Skill Gym)",
            category: "Skill Gym",
            topic_links: [],
            repeat: "daily",
            due_time: "14:40",
            duration_min: 45,
            notes: "[auto:skill_gym_daily] Se completa automáticamente al aprobar ≥ 1 reto determinista hoy en Skill Gym.",
          },
        ],
      },
    ],
  };
}

/**
 * Mode 2: Converts each Phase of a selected Area into its own independent Goal,
 * with each topic in that phase as a linked submeta.
 */
export function buildPerPhaseGoals(
  plan: MentorPlan,
  subplanId: string,
): MentorLinkDraftGoal[] {
  const area = extractMentorPlanStructure(plan).find((a) => a.subplanId === subplanId);
  if (!area) return [];

  return area.phases.map((ph, idx) => ({
    name: `${area.areaName} · ${ph.phaseName}`,
    description: `Fase ${idx + 1} de ${area.areaName} vinculada al plan de Mentor (${plan.name || plan.id}). Se autocompleta al dominar todos los temas.`,
    start: plan.start || null,
    end: plan.end || null,
    icon: "🎯",
    colour: "#2383e2",
    items: ph.topics.map((t) => ({
      name: t.title,
      category: ph.phaseName,
      topic_links: [t.folder],
      notes: `Tema vinculado a Mentor (${t.folder}). Se autocompleta al alcanzar dominio completo.`,
    })),
  }));
}
