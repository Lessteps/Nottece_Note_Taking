// Asignar una fila del Mentor al Pomodoro con el reloj parado deja el bloque con su tipo de trabajo y su área; con un bloque en marcha no los cambia.

import { beforeEach, describe, expect, it } from "vitest";
import { idlePomodoro, mentorAssignment } from "../lib/pomodoro";
import { usePomodoro } from "./pomodoro";

beforeEach(() => usePomodoro.setState({ p: idlePomodoro() }));

describe("usePomodoro.assignTopic desde el Mentor", () => {
  it("con el reloj parado rellena el tipo y el área del bloque", () => {
    usePomodoro.getState().assignTopic(mentorAssignment("practice", { folder: "t1", title: "T1", areaKey: "backend" }));
    expect(usePomodoro.getState().p).toMatchObject({ work: "practice", areaKey: "backend" });
    usePomodoro.getState().assignTopic(mentorAssignment("review", { folder: "t2", title: "T2", areaKey: "frontend" }));
    expect(usePomodoro.getState().p).toMatchObject({ work: "review", areaKey: "frontend" });
    expect(usePomodoro.getState().p.assignedTopics.map((t) => t.folder)).toEqual(["t1", "t2"]);
  });

  it("una asignación sin tipo ni área (la de siempre) no toca el bloque", () => {
    usePomodoro.getState().assignTopic({ folder: "t1", title: "T1" });
    expect(usePomodoro.getState().p).toMatchObject({ work: null, areaKey: "" });
  });

  it("con un bloque en marcha asigna el tema pero no cambia su tipo ni su área", () => {
    usePomodoro.getState().start("p", "backend", "theory");
    usePomodoro.getState().assignTopic(mentorAssignment("project", { folder: "project:daily:x", title: "P", areaKey: "frontend" }));
    expect(usePomodoro.getState().p).toMatchObject({ work: "theory", areaKey: "backend" });
    expect(usePomodoro.getState().p.assignedTopics).toHaveLength(1);
  });

  it("reasignar el mismo tema desde otro punto actualiza su tipo", () => {
    usePomodoro.getState().assignTopic(mentorAssignment("theory", { folder: "t1", title: "T1", areaKey: "backend" }));
    usePomodoro.getState().assignTopic(mentorAssignment("practice", { folder: "t1", title: "T1", areaKey: "backend" }));
    expect(usePomodoro.getState().p.assignedTopics).toHaveLength(1);
    expect(usePomodoro.getState().p).toMatchObject({ work: "practice" });
  });
});

describe("usePomodoro.assignTopics batching", () => {
  it("assigns multiple topics in a single store update and deduplicates", () => {
    let notifications = 0;
    const unsub = usePomodoro.subscribe(() => { notifications += 1; });
    try {
      usePomodoro.getState().assignTopics([
        { folder: "P/A/1", title: "1", areaKey: "backend", work: "theory" },
        { folder: "P/A/2", title: "2", areaKey: "backend", work: "theory" },
        { folder: "P/A/1", title: "1", areaKey: "backend", work: "theory" },
      ]);
      expect(notifications).toBe(1);
      expect(usePomodoro.getState().p.assignedTopics.map((t) => t.folder)).toEqual(["P/A/1", "P/A/2"]);
      expect(usePomodoro.getState().p.areaKey).toBe("backend");
      expect(usePomodoro.getState().p.work).toBe("theory");
    } finally {
      unsub();
    }
  });
});
