import { describe, expect, it } from "vitest";
import { adaptSession, computeReadiness, type ReadinessInput } from "./readiness";

const base: ReadinessInput = {
  checkin: null,
  nutrition: null,
  calendar: { busy_min: 0, events: [] },
  load: null,
  stalled: [],
  deloadWeek: false,
};

describe("readiness", () => {
  it("little sleep and little protein: only the main sets, and it says why", () => {
    const r = computeReadiness({
      ...base,
      checkin: { sleep_h: 5, energy: 2, soreness: 2 },
      nutrition: { protein: 60, protein_target: 150, calories: 2000, calories_target: 2200 },
    });
    expect(r.level).toBe("baja");
    expect(r.plan).toBe("reduced");
    expect(r.advice).toBe("Dormiste 5 h y ayer comiste 60 g de proteína (tu meta es 150): hoy haz solo las series principales, sin las accesorias.");
  });

  it("an exam on the calendar: a 25-minute circuit, whatever the score", () => {
    const r = computeReadiness({
      ...base,
      checkin: { sleep_h: 8, energy: 4, soreness: 1 },
      calendar: { busy_min: 120, events: [{ title: "Examen de Cálculo", start: "10:00" }] },
    });
    expect(r.plan).toBe("express");
    expect(r.advice).toBe("Tienes «Examen de Cálculo» a las 10:00: te propongo un circuito de 25 minutos con lo principal de hoy, en lugar de la sesión completa.");
    expect(computeReadiness({ ...base, calendar: { busy_min: 9 * 60, events: [] } }).plan).toBe("express");
  });

  it("feeling great and stalled on a lift: a day to add load", () => {
    const r = computeReadiness({ ...base, checkin: { sleep_h: 8, energy: 5, soreness: 1 }, stalled: ["Press banca"] });
    expect(r).toMatchObject({ level: "alta", plan: "push", score: 96 });
    expect(r.advice).toBe("Estás al 96 % y vienes estancado en Press banca: hoy intenta subir la carga.");
  });

  it("a normal day without check-in is the full session", () => {
    expect(computeReadiness({ ...base, checkin: { sleep_h: 6.5, energy: 3, soreness: 1 } }).factors[0]).toEqual({ key: "sleep", text: "dormiste 6,5 h", impact: -5 });
    expect(computeReadiness(base)).toMatchObject({ score: 70, level: "normal", plan: "full", advice: "Haz la sesión completa." });
    expect(computeReadiness({ ...base, deloadWeek: true }).plan).toBe("reduced");
    expect(computeReadiness({ ...base, load: { acute: 20000, chronic: 10000 } }).factors[0]!.impact).toBe(-10);
  });

  it("adapts the session: reduced keeps the first three with a set less, express four at two sets", () => {
    const ex = [5, 4, 3, 3, 3].map((sets, i) => ({ id: `e${i}`, sets }));
    expect(adaptSession("reduced", ex).map((a) => (a.skip ? "-" : a.sets))).toEqual([4, 3, 2, "-", "-"]);
    expect(adaptSession("express", ex).map((a) => (a.skip ? "-" : a.sets))).toEqual([2, 2, 2, 2, "-"]);
    expect(adaptSession("full", ex).map((a) => a.sets)).toEqual([5, 4, 3, 3, 3]);
  });
});
