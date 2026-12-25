import { describe, expect, it } from "vitest";
import { capacityNotice, cycleBurndown, limitOf, roadMap, spread, velocity, versionNotes, versionProgress } from "./projectMeasure";
import type { Issue, ProjectCycle, ProjectVersion, TaskTime } from "./types";

let n = 0;
const issue = (o: Partial<Issue>) => ({ id: `x${++n}`, key: `W-${n}`, number: n, order: n, type: "Tarea", title: "t", parent: "", version: "", cycle: "", done: false, done_at: null, card: true, points: null, start: null, due: null, children: [], ...o }) as Issue;
const cycle = (o: Partial<ProjectCycle>) => ({ id: "c1", number: 1, goal: "", start: "2026-12-01", end: "2026-12-05", state: "actual", total: 0, finished: 0, points: 0, points_done: 0, estimate_min: 0, days_left: 0, retro: { well: "", wrong: "", change: "" }, ...o }) as ProjectCycle;
const version = (o: Partial<ProjectVersion>) => ({ id: "v1", name: "1.2", date: null, released: null, description: "", ...o }) as ProjectVersion;

describe("versions", () => {
  const list = [
    issue({ title: "Pagar con tarjeta", type: "Historia", version: "v1", done: true, points: 5, key: "W-1" }),
    issue({ title: "Botón muerto", type: "Error", version: "v1", done: true, key: "W-2" }),
    issue({ title: "Más rápido", type: "Mejora", version: "v1", done: true, points: 1, key: "W-3" }),
    issue({ title: "Pasar a Node 24", version: "v1", done: true, key: "W-4" }),
    issue({ title: "Recibos", type: "Historia", version: "v1", points: 2, key: "W-5" }),
    issue({ title: "De otra", version: "v2", done: true, key: "W-6" }),
  ];
  it("tells how much is left", () => {
    expect(versionProgress(list, "v1")).toMatchObject({ total: 5, done: 4, points: 8, pointsDone: 6, progress: 0.8 });
    expect(versionProgress(list, "v1").tasks.map((i) => i.key)).toEqual(["W-5", "W-1", "W-2", "W-3", "W-4"]);
    expect(versionProgress([], "v1")).toMatchObject({ total: 0, progress: 0 });
  });
  it("writes the notes with what is finished, by kind", () => {
    expect(versionNotes(version({ released: "2027-01-15", date: "2027-01-01", description: "Ya se puede pagar." }), list)).toBe(
      "# 1.2\n\n2027-01-15\n\nYa se puede pagar.\n\n## Novedades\n\n- Pagar con tarjeta (W-1)\n\n## Mejoras\n\n- Más rápido (W-3)\n\n## Errores corregidos\n\n- Botón muerto (W-2)\n\n## Otros cambios\n\n- Pasar a Node 24 (W-4)\n");
    expect(versionNotes(version({}), [])).toBe("# 1.2\n");
  });
});

describe("the charts of the cycles", () => {
  it("burns down the points of a cycle, or its tasks when it has none", () => {
    const c = cycle({ total: 3, finished: 2, points: 8, points_done: 5 });
    const tasks = [
      issue({ cycle: "c1", points: 5, done: true, done_at: "2026-12-02" }), issue({ cycle: "c1", points: 3 }),
      issue({ cycle: "c1", done: true, done_at: "2026-11-20" }), issue({ cycle: "c2", points: 13 }),
    ];
    expect(cycleBurndown(c, tasks, "2026-12-03")).toEqual({
      unit: "puntos", days: ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"], left: [8, 3, 3, null, null], ideal: [8, 6, 4, 2, 0],
    });
    const plain = tasks.map((t) => ({ ...t, points: null }));
    expect(cycleBurndown({ ...c, points: 0 }, plain, "2026-12-03")).toMatchObject({ unit: "tareas", left: [2, 1, 1, null, null], ideal: [3, 2.25, 1.5, 0.75, 0] });
    expect(cycleBurndown(c, [], "2026-12-03")).toBeNull();
  });
  it("shows the last closed cycles in one unit", () => {
    const closed = (number: number, o: Partial<ProjectCycle>) => cycle({ id: `c${number}`, number, state: "cerrado", total: 4, ...o });
    const list = [closed(1, { finished: 3 }), closed(2, { finished: 2, points: 9, points_done: 6 }), cycle({ number: 3, points: 5 })];
    expect(velocity(list)).toEqual({ unit: "puntos", rows: [{ number: 2, value: 6 }] });
    expect(velocity([list[0]!, list[2]!])).toEqual({ unit: "tareas", rows: [{ number: 1, value: 3 }] });
    expect(velocity([])).toEqual({ unit: "tareas", rows: [] });
  });
  it("warns when more is planned than what is usually finished", () => {
    expect(capacityNotice(cycle({ total: 4, points: 13 }), 5, 8)).toBe("Sueles terminar 8 puntos por ciclo y aquí hay 13. Deja en el backlog lo que pueda esperar.");
    expect(capacityNotice(cycle({ total: 9, points: 8 }), 5, 8)).toBe("");
    // Without points, or without a pace in them, it is counted in tasks.
    expect(capacityNotice(cycle({ total: 9 }), 5, 8)).toContain("Sueles terminar 5 tareas por ciclo y aquí hay 9.");
    expect(capacityNotice(cycle({ total: 2, points: 50 }), 1, null)).toContain("Sueles terminar 1 tarea por ciclo");
    expect(capacityNotice(cycle({ total: 9 }), null, null)).toBe("");
  });
});

it("spreads the finished tasks by how long they took", () => {
  const time = (days: number) => ({ id: `${days}`, key: "", title: "", done_at: "", days }) as TaskTime;
  expect(spread([0, 1, 2, 5, 40].map(time))).toEqual({ half: 2, rows: [
    { label: "1 día o menos", value: 2 }, { label: "2 a 3 días", value: 1 }, { label: "4 a 7 días", value: 1 }, { label: "1 a 2 semanas", value: 0 }, { label: "Más", value: 1 },
  ] });
  expect(spread([])).toBeNull();
});

it("tells when a column has more than its limit", () => {
  expect(limitOf({ "En curso": 2 }, "En curso", 3)).toEqual({ limit: 2, over: true });
  expect(limitOf({ "En curso": 2 }, "En curso", 2)).toEqual({ limit: 2, over: false });
  expect(limitOf({}, "En curso", 3)).toBeNull();
});

describe("the road map", () => {
  it("places the epics by their dates, or by the ones of their tasks", () => {
    const own = issue({ id: "e1", type: "Submeta", start: "2026-12-10", due: "2027-01-20" });
    const guessed = issue({ id: "e2", type: "Submeta", due: null });
    const none = issue({ id: "e3", type: "Submeta" });
    const tasks = [issue({ parent: "e2", cycle: "c1" }), issue({ parent: "e2", due: "2026-12-20", id: "t2" }), issue({ parent: "t2", start: "2026-11-28", type: "Subtarea" }), issue({ parent: "e3" })];
    const map = roadMap([own, guessed, none, ...tasks], [cycle({})], "2026-12-24")!;
    expect(map.from).toBe("2026-11-01");
    expect(map.to).toBe("2027-02-28");
    expect(map.months.map((m) => m.start)).toEqual(["2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01"]);
    expect(map.rows.map((r) => [r.epic.id, r.start, r.end, r.guessed])).toEqual([["e2", "2026-11-28", "2026-12-20", true], ["e1", "2026-12-10", "2027-01-20", false]]);
    expect(map.undated.map((e) => e.id)).toEqual(["e3"]);
    // 120 days from the 1st of November to the 28th of February.
    expect(map.rows[1]!.left).toBeCloseTo(39 / 120);
    expect(map.rows[1]!.width).toBeCloseTo(42 / 120);
    expect(map.today).toBeCloseTo(53 / 120);
  });
  it("one date is enough, and two turned round are put right", () => {
    const map = roadMap([issue({ type: "Submeta", due: "2026-12-24" }), issue({ type: "Submeta", start: "2026-12-30", due: "2026-12-20" })], [], "2026-12-24")!;
    expect(map.rows.map((r) => [r.start, r.end])).toEqual([["2026-12-20", "2026-12-30"], ["2026-12-24", "2026-12-24"]]);
    expect(roadMap([issue({ type: "Submeta" })], [], "2026-12-24")).toMatchObject({ rows: [], undated: [{}] });
  });
});
