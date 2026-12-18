import { describe, expect, it } from "vitest";
import { autoScheduleDailyGoals } from "./calendarAutoSchedule";
import type { GoalsTodayRow, Occurrence } from "./types";

const DAILY_GOALS: GoalsTodayRow[] = [
  {
    goal: { id: "g1", name: "Full-Stack Junior", icon: "🎓", colour: "#7c5cff", area: "prog" },
    item: {
      id: "i1",
      name: "Temas diarios de Mentor",
      priority: 3,
      due: "2026-12-18",
      due_time: "08:00",
      repeating: true,
      measurable: false,
      target: null,
      unit: "",
      duration_min: 90,
    } as GoalsTodayRow["item"],
    done: false,
    value: null,
    late: false,
    streak: 1,
  },
  {
    goal: { id: "g1", name: "Full-Stack Junior", icon: "🎓", colour: "#7c5cff", area: "prog" },
    item: {
      id: "i2",
      name: "Gimnasio de Habilidades (Skill Gym)",
      priority: 2,
      due: "2026-12-18",
      due_time: "",
      repeating: true,
      measurable: false,
      target: null,
      unit: "",
      duration_min: 45,
    } as GoalsTodayRow["item"],
    done: false,
    value: null,
    late: false,
    streak: 0,
  },
];

describe("calendarAutoSchedule", () => {
  it("schedules pending daily goals inside Library windows without overlapping existing events", () => {
    const existing: Occurrence[] = [
      {
        id: "ev1",
        title: "Reunión rápida",
        kind: "event",
        date: "2026-12-18",
        start: "08:00",
        duration_min: 60,
        colour: "#039be5",
        done: false,
        source: "event",
        editable: true,
        checkable: true,
        links: [],
        reminder_min: null,
      },
    ];

    const blocks = autoScheduleDailyGoals({
      date: "2026-12-18",
      dailyGoals: DAILY_GOALS,
      existingItems: existing,
    });

    expect(blocks).toHaveLength(2);
    expect(blocks[0]!.start).toBe("09:05"); // right after 08:00-09:00 + 5m buffer
    expect(blocks[0]!.duration_min).toBe(90);
    expect(blocks[1]!.start).toBe("10:40"); // right after 09:05-10:35 + 5m buffer
    expect(blocks[1]!.duration_min).toBe(45);
  });
});
