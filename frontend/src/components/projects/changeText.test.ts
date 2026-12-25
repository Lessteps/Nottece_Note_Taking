import { describe, expect, it } from "vitest";
import { changeText } from "./changeText";

const said = (field: string, from = "", to = "", auto = false): string => changeText({ at: "", by: "", name: "", field, from, to, auto });

describe("the history of a task in words", () => {
  it("tells what was put, changed and taken away", () => {
    expect(said("created")).toBe("creó la tarea");
    expect(said("status", "Por hacer", "En curso")).toBe("cambió el estado: Por hacer → En curso");
    expect(said("priority", "2", "4")).toBe("cambió la prioridad: Media → Urgente");
    expect(said("assignee", "", "Ana")).toBe("puso el responsable: Ana");
    expect(said("assignee", "Ana")).toBe("quitó el responsable (Ana)");
    expect(said("repeated", "", "2026-12-24")).toMatch(/^la terminó \(era para el 24 dic/);
    expect(said("points", "", "5")).toBe("puso los puntos: 5 puntos");
    expect(said("severity", "Alta", "Crítica")).toBe("cambió la gravedad: Alta → Crítica");
    expect(said("criteria", "1/3", "2/3")).toBe("cambió los criterios: 1/3 → 2/3");
    expect([said("criteria", "", "0/2"), said("criteria", "1/2", "1/2"), said("criteria", "1/2", "")]).toEqual(["cambió los criterios", "cambió los criterios", "quitó los criterios"]);
    expect(said("colour", "#111111", "#222222")).toBe("cambió el color");
    expect(changeText({ field: "type", from: "Submeta", to: "Historia" } as never, "software")).toBe("cambió el tipo: Épica → Historia");
    expect(said("type", "Submeta", "Tarea")).toBe("cambió el tipo: Submeta → Tarea");
    expect(said("description")).toBe("cambió la descripción");
    expect(said("cycle", "Ciclo 1", "Ciclo 2", true)).toBe("pasó sin terminar al Ciclo 2");
    expect(said("cycle", "", "Ciclo 1", true)).toBe("quedó en el Ciclo 1");
    expect(said("cycle", "Ciclo 1")).toBe("la devolvió al backlog");
    expect(said("status", "En curso", "Hecho", true)).toBe("cambió el estado: En curso → Hecho (por una regla)");
    // A person or a task that is gone has no name.
    expect(said("assignee")).toBe("cambió el responsable");
  });
});
