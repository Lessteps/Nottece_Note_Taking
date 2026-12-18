import { describe, expect, it } from "vitest";
import {
  buildPerPhaseGoals,
  buildRepresentativePlanGoal,
  extractMentorPlanStructure,
} from "./mentorGoalSync";
import type { MentorPlan } from "./types";

const MOCK_PLAN: MentorPlan = {
  id: "plan_fs_1",
  name: "Ruta Full-Stack",
  start: "2026-01-01",
  end: "2026-06-30",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  subplans: [
    {
      id: "sub_fe",
      area: "Frontend",
      objective: "Dominar HTML, CSS, UX/UI y React",
      weeks: [],
      requiredGoals: [],
      topics: [
        { folder: "Programacion/Frontend/HTML", title: "HTML Semántico", targetWeek: 1, estMinutes: 60, group: "Fase 1 · Fundamentos" },
        { folder: "Programacion/Frontend/CSS", title: "CSS Grid & Flex", targetWeek: 1, estMinutes: 60, group: "Fase 1 · Fundamentos" },
        { folder: "Programacion/Frontend/React", title: "React Hooks", targetWeek: 2, estMinutes: 90, group: "Fase 2 · Frameworks" },
        { folder: "Programacion/Frontend/Old", title: "jQuery", targetWeek: 3, estMinutes: 30, group: "Fase 2 · Frameworks", route: "skipped" },
      ],
    },
    {
      id: "sub_db",
      area: "Databases",
      objective: "SQL y modelado relacional",
      weeks: [],
      requiredGoals: [],
      topics: [
        { folder: "Programacion/DB/SQL", title: "SELECT y JOIN", targetWeek: 1, estMinutes: 60, group: "Fase 1 · SQL" },
      ],
    },
  ],
};

describe("mentorGoalSync", () => {
  it("extracts areas and phases while excluding skipped topics", () => {
    const areas = extractMentorPlanStructure(MOCK_PLAN);
    expect(areas).toHaveLength(2);
    expect(areas[0]!.areaName).toBe("Frontend");
    expect(areas[0]!.phases).toHaveLength(2);
    expect(areas[0]!.phases[0]!.topicFolders).toEqual([
      "Programacion/Frontend/HTML",
      "Programacion/Frontend/CSS",
    ]);
    expect(areas[0]!.phases[1]!.topicFolders).toEqual(["Programacion/Frontend/React"]);
  });

  it("builds a representative plan goal with areas as parent submetas, phases as child submetas, and daily execution goals", () => {
    const draft = buildRepresentativePlanGoal(MOCK_PLAN);
    expect(draft.name).toBe("Ruta Full-Stack");
    expect(draft.items).toHaveLength(3);
    expect(draft.items[0]!.name).toBe("Frontend");
    expect(draft.items[0]!.children).toHaveLength(2);
    expect(draft.items[0]!.children![0]!.topic_links).toHaveLength(2);
    // Single-phase area links directly on the area submeta
    expect(draft.items[1]!.name).toBe("Databases");
    expect(draft.items[1]!.topic_links).toEqual(["Programacion/DB/SQL"]);
    // Daily execution group includes 1 daily goal per area (2) + Practice daily + Skill Gym = 4
    expect(draft.items[2]!.children).toHaveLength(4);
    expect(draft.items[2]!.children![0]!.name).toBe("Frontend · Estudio diario");
    expect(draft.items[2]!.children![1]!.name).toBe("Databases · Estudio diario");
    expect(draft.items[2]!.children!.every((c) => c.repeat === "daily")).toBe(true);
  });

  it("builds independent goals per phase in per_phase mode", () => {
    const goals = buildPerPhaseGoals(MOCK_PLAN, "sub_fe");
    expect(goals).toHaveLength(2);
    expect(goals[0]!.name).toBe("Frontend · Fase 1 · Fundamentos");
    expect(goals[0]!.items.map((i) => i.name)).toEqual(["HTML Semántico", "CSS Grid & Flex"]);
    expect(goals[1]!.name).toBe("Frontend · Fase 2 · Frameworks");
    expect(goals[1]!.items.map((i) => i.topic_links)).toEqual([["Programacion/Frontend/React"]]);
  });
});
