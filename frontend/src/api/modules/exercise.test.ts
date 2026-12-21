import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { todayIso } from "../../core/dates.js";
import { ApiError } from "../../core/errors.js";
import { ExerciseManager } from "../../core/exerciseManager.js";
import { AppState } from "../appState.js";
import { exerciseApi } from "./exercise.js";

function fetchRange(url: string, rangeHeader: string): Promise<{ status: number; data: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers: { Range: rangeHeader } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      res.on("end", () => {
        resolve({ status: res.statusCode ?? 0, data: Buffer.concat(chunks) });
      });
    });
    req.on("error", reject);
  });
}

function fetchStatus(url: string): Promise<number> {
  return new Promise((resolve) => {
    http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    }).on("error", () => resolve(500));
  });
}

describe("exerciseApi", () => {
  it("favoritos alternan y persisten", () => {
    expect(api.ex_favorites()).toEqual([]);
    expect(api.ex_favorite_toggle("bench-press")).toEqual({ slug: "bench-press", on: true });
    expect(api.ex_favorites()).toEqual(["bench-press"]);
    expect(api.ex_favorite_toggle("bench-press")).toEqual({ slug: "bench-press", on: false });
    expect(api.ex_favorites()).toEqual([]);
  });

  it("gestiona perfil atlético y registro de peso", () => {
    const profile = api.ex_profile();
    expect(profile.goal).toBe("salud");
    expect(profile.weight_history).toEqual([]);

    // Guardar objetivo y limitaciones de salud
    const saved = api.ex_profile_save({
      goal: "hipertrofia",
      goal_note: "Etapa de volumen",
      health_limitations: "Molestia en hombro derecho",
    });
    expect(saved.goal).toBe("hipertrofia");
    expect(saved.goal_note).toBe("Etapa de volumen");
    expect(saved.health_limitations).toBe("Molestia en hombro derecho");

    // Añadir peso
    const withWeight = api.ex_weight_add("2026-05-10", 76.4);
    expect(withWeight.weight_history).toEqual([{ date: "2026-05-10", weight: 76.4 }]);

    // Rechaza peso o fecha inválida
    expect(() => api.ex_weight_add("fecha-mala", 70)).toThrow(ApiError);
    expect(() => api.ex_weight_add("2026-05-10", -5)).toThrow(ApiError);

    // Eliminar peso
    const removed = api.ex_weight_remove("2026-05-10");
    expect(removed.weight_history).toEqual([]);
  });

  let tmpDir: string;
  let app: AppState;
  let api: ReturnType<typeof exerciseApi>;
  let today: string;

  /**
   * El programa nace vacío —antes se sembraban 50 ejercicios por defecto—, así
   * que los tests que necesitan una rutina la montan aquí. Se siembra cada día
   * de la semana porque el logging es por día de la semana, no por fecha.
   */
  function seedWeek(): void {
    for (const day of ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"]) {
      api.ex_save("", { day, name: `Ejercicio de ${day}` });
    }
  }

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_ex_test_"));
    app = new AppState(tmpDir);
    api = exerciseApi(app);
    today = todayIso();
  });

  afterEach(() => {
    api._shutdown_media();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it("mark writes the same log", () => {
    seedWeek();
    const day = api.ex_days(today, today)[0]!;
    const exs = day.exercises as Array<{ id: string }>;
    const ex = exs[0]!;
    api.ex_mark(today, ex.id, true, "42,5", 8, "fácil");

    const mgr = new ExerciseManager(tmpDir);
    const entry = mgr.getLog(today).entries[ex.id]!;
    expect(entry.done).toBe(true);
    expect(entry.weight).toBe(42.5);
    expect(entry.reps).toBe(8);

    expect(api.ex_overview().week).toBeGreaterThan(0);
    expect(() => api.ex_mark(today, ex.id, true, "mucho")).toThrow(ApiError);
  });

  it("ex_history devuelve las sesiones hechas con volumen y 1RM", () => {
    seedWeek();
    const lunes = (api.ex_list() as Array<{ id: string; day: string }>).find((x) => x.day === "lunes")!;
    // Dos lunes pasados: fechas con weekday lunes del año en curso.
    const mondays: string[] = [];
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    while (mondays.length < 2) {
      d.setDate(d.getDate() - 1);
      const js = (d.getDay() + 6) % 7;
      if (js === 0) mondays.push(todayIso(d));
    }
    const [viejo, nuevo] = [mondays[1]!, mondays[0]!];
    api.ex_mark(nuevo, lunes.id, true, 70, 5, "");
    api.ex_mark(viejo, lunes.id, true, 60, 8, "");
    const hist = api.ex_history(lunes.id) as Array<{ date: string; volume: number; e1rm: number | null }>;
    const mine = hist.filter((h) => h.date === viejo || h.date === nuevo);
    expect(mine.map((h) => h.date)).toEqual([viejo, nuevo]);
    expect(mine.find((h) => h.date === viejo)!.volume).toBe(480);
    expect(mine.find((h) => h.date === nuevo)!.e1rm).toBeCloseTo(70 * (1 + 5 / 30), 6);
  });

  it("ex_mark guarda las series y ex_history suma el volumen de todas", () => {
    seedWeek();
    const lunes = (api.ex_list() as Array<{ id: string; day: string }>).find((x) => x.day === "lunes")!;
    const d = new Date();
    do d.setDate(d.getDate() - 1); while ((d.getDay() + 6) % 7 !== 0);
    const day = todayIso(d);
    api.ex_mark(day, lunes.id, true, 0, 0, "", [
      { weight: 20, reps: 10, kind: "warmup" },
      { weight: 60, reps: 10 }, { weight: 60, reps: 10 }, { weight: 60, reps: 10 }, { weight: 60, reps: 10 },
    ]);
    const hist = api.ex_history(lunes.id) as Array<{ date: string; volume: number; e1rm: number | null; sets: unknown[]; weight: number; reps: number }>;
    const row = hist.find((h) => h.date === day)!;
    // 4 × 60 × 10; the warm-up does not count.
    expect(row.volume).toBe(2400);
    expect(row.sets).toHaveLength(5);
    expect(row).toMatchObject({ weight: 60, reps: 10 });
    expect(row.e1rm).toBeCloseTo(80, 6);
    // A toggle from another view (no sets argument) keeps them.
    api.ex_mark(day, lunes.id, false, 60, 10, "");
    api.ex_mark(day, lunes.id, true, 60, 10, "");
    expect((api.ex_history(lunes.id) as Array<{ date: string; sets: unknown[] }>).find((h) => h.date === day)!.sets).toHaveLength(5);
  });

  it("ex_mark rechaza series que no son una lista", () => {
    seedWeek();
    const ex = (api.ex_list() as Array<{ id: string }>)[0]!;
    expect(() => api.ex_mark(todayIso(new Date()), ex.id, true, 0, 0, "", "60x10" as never)).toThrow(ApiError);
  });

  it("ex_history no depende del día de la semana: mover el ejercicio conserva su historial", () => {
    const e = api.ex_save("", { day: "lunes", name: "Sentadilla" }) as { id: string };
    const d = new Date();
    do d.setDate(d.getDate() - 1); while ((d.getDay() + 6) % 7 !== 0);
    if (d.getFullYear() !== new Date().getFullYear()) return; // first days of January: no past Monday this year
    const monday = todayIso(d);
    api.ex_mark(monday, e.id, true, 0, 0, "", [{ weight: 100, reps: 5 }]);
    api.ex_save(e.id, { day: "jueves" });
    const hist = api.ex_history(e.id) as Array<{ date: string; volume: number }>;
    expect(hist.map((h) => h.date)).toContain(monday);
  });

  it("ex_history junta el mismo movimiento de distintos días (mismo origen o mismo nombre)", () => {
    const lun = api.ex_save("", { day: "lunes", name: "Press banca", source: "bench-press" }) as { id: string };
    const jue = api.ex_save("", { day: "jueves", name: "Press de banca pesado", source: "bench-press" }) as { id: string };
    const vie = api.ex_save("", { day: "viernes", name: "press banca" }) as { id: string };
    const other = api.ex_save("", { day: "martes", name: "Remo" }) as { id: string };
    const days: string[] = [];
    const d = new Date();
    while (days.length < 4) {
      d.setDate(d.getDate() - 1);
      days.push(todayIso(d));
    }
    if (days.some((x) => x.slice(0, 4) !== String(new Date().getFullYear()))) return;
    api.ex_mark(days[0]!, lun.id, true, 0, 0, "", [{ weight: 80, reps: 5 }]);
    api.ex_mark(days[1]!, jue.id, true, 0, 0, "", [{ weight: 85, reps: 5 }]);
    api.ex_mark(days[2]!, vie.id, true, 0, 0, "", [{ weight: 70, reps: 10 }]);
    api.ex_mark(days[3]!, other.id, true, 0, 0, "", [{ weight: 50, reps: 10 }]);
    const dates = (id: string) => (api.ex_history(id) as Array<{ date: string }>).map((h) => h.date);
    expect(dates(lun.id)).toEqual([days[2], days[1], days[0]]);
    expect(dates(jue.id)).toEqual(dates(lun.id));
    expect(dates(vie.id)).toEqual(dates(lun.id));
    expect(dates(other.id)).toEqual([days[3]]);
  });

  it("ex_mark avisa de un récord nuevo frente a sesiones anteriores, no en la primera", () => {
    const e = api.ex_save("", { day: "lunes", name: "Peso muerto" }) as { id: string };
    const days: string[] = [];
    const d = new Date();
    while (days.length < 3) {
      d.setDate(d.getDate() - 1);
      days.unshift(todayIso(d));
    }
    const first = api.ex_mark(days[0]!, e.id, true, 0, 0, "", [{ weight: 100, reps: 5 }]) as { record: unknown };
    expect(first.record).toBeNull();
    const same = api.ex_mark(days[1]!, e.id, true, 0, 0, "", [{ weight: 100, reps: 5 }]) as { record: unknown };
    expect(same.record).toBeNull();
    const better = api.ex_mark(days[2]!, e.id, true, 0, 0, "", [{ weight: 50, reps: 10, kind: "warmup" }, { weight: 105, reps: 5 }]) as {
      record: { weight: number; reps: number; e1rm: number; previous: number } | null;
    };
    expect(better.record).toMatchObject({ kind: "e1rm", weight: 105, reps: 5 });
    expect(better.record!.e1rm).toBeCloseTo(105 * (1 + 5 / 30), 6);
    expect(better.record!.previous).toBeCloseTo(100 * (1 + 5 / 30), 6);
  });

  it("ex_mark avisa del récord por repeticiones: más carga para las mismas reps", () => {
    const e = api.ex_save("", { day: "lunes", name: "Remo con barra" }) as { id: string };
    const days: string[] = [];
    const d = new Date();
    while (days.length < 2) {
      d.setDate(d.getDate() - 1);
      days.unshift(todayIso(d));
    }
    // Earlier: a heavy triple (high 1RM) and 80 × 8.
    api.ex_mark(days[0]!, e.id, true, 0, 0, "", [{ weight: 110, reps: 3 }, { weight: 80, reps: 8 }]);
    // Today: 85 × 8 does not beat the 1RM of 110 × 3, but it is the most ever lifted for 8.
    const res = api.ex_mark(days[1]!, e.id, true, 0, 0, "", [{ weight: 85, reps: 8 }]) as {
      record: { kind: string; weight: number; reps: number; previous: number } | null;
    };
    expect(res.record).toMatchObject({ kind: "reps", weight: 85, reps: 8, previous: 80 });
    // A rep count never done before is a baseline, not a record.
    const other = api.ex_mark(days[1]!, e.id, true, 0, 0, "", [{ weight: 70, reps: 12 }]) as { record: unknown };
    expect(other.record).toBeNull();
  });

  it("una sesión se empieza y se termina hoy, y su resumen trae duración, series, volumen y récords", () => {
    const e = api.ex_save("", { day: "lunes", name: "Press" }) as { id: string };
    const y = new Date();
    y.setDate(y.getDate() - 1);
    api.ex_mark(todayIso(y), e.id, true, 0, 0, "", [{ weight: 60, reps: 8 }]);
    expect(api.ex_session(today)).toEqual({ session: null, summary: expect.objectContaining({ sets: 0, volume: 0 }) });
    const started = api.ex_session_start() as { session: { start: string; end: null } };
    expect(started.session.end).toBeNull();
    api.ex_mark(today, e.id, true, 0, 0, "", [
      { weight: 40, reps: 10, kind: "warmup" },
      { weight: 65, reps: 8 },
      { weight: 65, reps: 7 },
    ]);
    const done = api.ex_session_finish() as {
      session: { start: string; end: string };
      summary: { exercises: number; sets: number; volume: number; duration_min: number | null; records: Array<{ id: string; name: string }> };
    };
    expect(done.session.end).not.toBeNull();
    expect(done.summary).toMatchObject({ exercises: 1, sets: 2, volume: 65 * 8 + 65 * 7 });
    expect(done.summary.duration_min).toBe(0);
    expect(done.summary.records).toEqual([expect.objectContaining({ id: e.id, name: "Press", weight: 65, reps: 8 })]);
    const list = api.ex_sessions() as Array<{ date: string; summary: { sets: number } }>;
    expect(list.map((x) => x.date)).toEqual([today]);
    expect(() => api.ex_session_finish()).not.toThrow();
  });

  it("ex_deload_week recomienda descarga tras 6 semanas seguidas fuertes y no antes", () => {
    const e = api.ex_save("", { day: "lunes", name: "Sentadilla" }) as { id: string };
    const now = new Date();
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    const train = (weeksBack: number) => {
      for (const offset of [0, 2, 4]) {
        const d = new Date(monday);
        d.setDate(d.getDate() - 7 * weeksBack + offset);
        api.ex_mark(todayIso(d), e.id, true, 0, 0, "", [{ weight: 100, reps: 5 }, { weight: 100, reps: 5 }]);
      }
    };
    for (let w = 1; w <= 5; w++) train(w);
    expect(api.ex_deload_week()).toEqual({ due: false, streak: 5 });
    train(6);
    expect(api.ex_deload_week()).toEqual({ due: true, streak: 6 });
  });

  it("el resumen del día suma los minutos y km de cardio", () => {
    const run = api.ex_save("", { day: "lunes", name: "Correr", series_reps: "30 min" }) as { id: string };
    api.ex_mark(today, run.id, true, 0, 0, "", [{ weight: 0, reps: 0, duration_sec: 1800, distance_km: 5.2 }]);
    const { summary } = api.ex_session(today) as { summary: { cardio_min: number; cardio_km: number; volume: number } };
    expect(summary).toMatchObject({ cardio_min: 30, cardio_km: 5.2, volume: 0 });
  });

  it("importa un CSV de Strong: empareja por nombre, crea lo que se pide y no pisa días ya anotados", () => {
    const bench = api.ex_save("", { day: "lunes", name: "Bench Press (Barbell)" }) as { id: string };
    const csv = [
      "Date;Workout Name;Duration;Exercise Name;Set Order;Weight;Reps;Distance;Seconds;Notes;Workout Notes;RPE",
      "2024-01-15 08:30:00;Push;1h;Bench Press (Barbell);1;80;8;0;0;;;",
      "2024-01-15 08:30:00;Push;1h;Bench Press (Barbell);2;80;7;0;0;;;",
      "2024-01-15 08:30:00;Push;1h;Cable Fly;1;20;12;0;0;;;",
      "2024-01-15 08:30:00;Push;1h;Plank;1;0;0;0;60;;;",
      "2024-01-17 08:30:00;Push;1h;Bench Press (Barbell);1;82.5;6;0;0;;;",
    ].join("\n");
    const preview = api.ex_import_preview(csv);
    expect(preview).toMatchObject({ source: "strong", workouts: 2, first: "2024-01-15", last: "2024-01-17" });
    expect(preview.names).toEqual([
      { name: "Bench Press (Barbell)", sets: 3, workouts: 2, match: bench.id },
      { name: "Cable Fly", sets: 1, workouts: 1, match: null },
      { name: "Plank", sets: 1, workouts: 1, match: null },
    ]);
    // A day already logged by hand stays as it is.
    api.ex_mark("2024-01-17", bench.id, true, 0, 0, "", [{ weight: 85, reps: 5 }]);

    const r = api.ex_import_apply(csv, "kg", { "Bench Press (Barbell)": bench.id, "Cable Fly": "new:lunes", Plank: "skip" });
    expect(r).toEqual({ imported: 2, kept: 1, days: 1, sessions: 1, created: ["Cable Fly"] });
    const fly = (api.ex_list() as Array<{ id: string; name: string; day: string }>).find((e) => e.name === "Cable Fly")!;
    expect(fly.day).toBe("lunes");
    const m = app.mgrs().exercise!;
    expect(m.getLog("2024-01-15").entries[bench.id]).toMatchObject({ done: true, sets: [{ weight: 80, reps: 8 }, { weight: 80, reps: 7 }] });
    expect(m.getLog("2024-01-17").entries[bench.id]!.sets).toEqual([{ weight: 85, reps: 5 }]);
    expect(m.getSession("2024-01-15")).toEqual({ start: "2024-01-15T08:30:00", end: "2024-01-15T09:30:00" });
    expect(() => api.ex_import_preview("a,b\n1,2")).toThrow("Strong");
  });

  it("guarda la letra de superserie al crear y al editar, y la quita con vacío", () => {
    const e = api.ex_save("", { day: "lunes", name: "Curl", superset: "a" }) as { id: string; superset?: string };
    expect(e.superset).toBe("A");
    expect((api.ex_save(e.id, { superset: "Z" }) as { superset?: string }).superset).toBeUndefined();
    expect((api.ex_save(e.id, { superset: "B" }) as { superset?: string }).superset).toBe("B");
    expect((api.ex_save(e.id, { superset: "" }) as { superset?: string }).superset).toBeUndefined();
  });

  it("una rutina con nombre se empieza cualquier día y sus ejercicios encabezan el día", () => {
    const wd = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"][(new Date().getDay() + 6) % 7]!;
    const other = wd === "lunes" ? "martes" : "lunes";
    const own = api.ex_save("", { day: wd, name: "Del día" }) as { id: string };
    const press = api.ex_save("", { day: other, name: "Press" }) as { id: string };
    const fly = api.ex_save("", { day: other, name: "Aperturas" }) as { id: string };
    expect(() => api.ex_routine_save({ name: "", exercise_ids: [press.id] })).toThrow("nombre");
    expect(() => api.ex_routine_save({ name: "Push", exercise_ids: ["nope"] })).toThrow("al menos un ejercicio");
    const push = api.ex_routine_save({ name: "Push", exercise_ids: [fly.id, press.id, "nope"] });
    expect(push).toEqual({ id: "r_push", name: "Push", exercise_ids: [fly.id, press.id] });
    expect(api.ex_routines()).toEqual([push]);

    const ids = () => (api.ex_days(today, today)[0]!.exercises as Array<{ id: string }>).map((e) => e.id);
    expect(ids()).toEqual([own.id]);
    expect(api.ex_session_start("r_push").session.routine).toBe("r_push");
    expect(api.ex_days(today, today)[0]!.routine).toEqual({ id: "r_push", name: "Push" });
    expect(ids()).toEqual([fly.id, press.id, own.id]);
    // Resuming without a routine keeps it; finishing keeps it too.
    expect(api.ex_session_start().session.routine).toBe("r_push");
    expect(api.ex_session_finish().session.routine).toBe("r_push");
    expect(() => api.ex_session_start("r_gone")).toThrow("ya no existe");
    expect(api.ex_routine_remove("r_push")).toEqual({ ok: true });
    expect(ids()).toEqual([own.id]);
  });

  it("un ejercicio de otro día anotado hoy aparece en la lista de hoy", () => {
    const wd = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"][(new Date().getDay() + 6) % 7]!;
    const other = wd === "lunes" ? "martes" : "lunes";
    const ex = api.ex_save("", { day: other, name: "Remo" }) as { id: string };
    api.ex_mark(today, ex.id, true, 0, 0, "", [{ weight: 50, reps: 10 }]);
    const day = api.ex_days(today, today)[0]!;
    expect((day.exercises as Array<{ id: string }>).map((e) => e.id)).toEqual([ex.id]);
    expect((day.log as Record<string, { done?: boolean }>)[ex.id]!.done).toBe(true);
  });

  it("terminar sin haber empezado avisa con un error claro", () => {
    expect(() => api.ex_session_finish()).toThrow(ApiError);
  });

  it("ex_history de un ejercicio inexistente es vacío", () => {
    expect(api.ex_history("no-existe")).toEqual([]);
  });

  it("mover cambia solo el día y conserva todo lo demás", () => {
    const e = api.ex_save("", {
      day: "lunes", name: "Press", series_reps: "4×8", rest: "90 s",
      source: "bench-press", sourceFp: "abc",
    }) as { id: string };
    api.ex_save(e.id, { day: "martes" });
    const got = api.ex_list().find((x) => x.id === e.id)! as Record<string, unknown>;
    expect(got.day).toBe("martes");
    expect(got.name).toBe("Press");
    expect(got.series_reps).toBe("4×8");
    expect(got.rest).toBe("90 s");
    expect(got.source).toBe("bench-press");
    expect(got.sourceFp).toBe("abc");
  });

  it("duplicar a otro día crea copia con nuevo id y mismo origen", () => {
    const e = api.ex_save("", {
      day: "lunes", name: "Press", series_reps: "4×8",
      source: "bench-press", sourceFp: "abc",
    }) as { id: string };
    const src = api.ex_list().find((x) => x.id === e.id)! as Record<string, unknown>;
    const copy = api.ex_save("", {
      day: "martes", name: src.name, series_reps: src.series_reps,
      source: src.source, sourceFp: src.sourceFp,
    }) as { id: string };
    expect(copy.id).not.toBe(e.id);
    const got = api.ex_list().find((x) => x.id === copy.id)! as Record<string, unknown>;
    expect(got.day).toBe("martes");
    expect(got.source).toBe("bench-press");
    expect(api.ex_list().filter((x) => (x as Record<string, unknown>).name === "Press")).toHaveLength(2);
  });

  it("routine edits", () => {
    const e = api.ex_save("", {
      day: "lunes",
      name: "Dominadas",
      series_reps: "3×8",
    }) as { id: string };

    expect(api.ex_list().some((x) => x.id === e.id)).toBe(true);

    api.ex_save(e.id, { day: "martes", name: "Dominadas lastradas" });
    expect(api.ex_list().find((x) => x.id === e.id)!.day).toBe("martes");

    expect(() => api.ex_save("", { day: "festivo" })).toThrow(ApiError);
    expect(() =>
      api.ex_save("", { day: "lunes", video_path: "C:/secretos.txt" })
    ).toThrow(ApiError);

    api.ex_remove(e.id);
    expect(api.ex_list().some((x) => x.id === e.id)).toBe(false);
  });

  it("video is streamed with ranges", async () => {
    seedWeek();
    const e = api.ex_list()[0] as { id: string; day: string; name: string };
    const mgr = new ExerciseManager(tmpDir);
    const videos = mgr.videosDir;
    fs.mkdirSync(videos, { recursive: true });

    const sampleData = Buffer.alloc(256 * 40);
    for (let i = 0; i < sampleData.length; i++) {
      sampleData[i] = i % 256;
    }
    const videoFile = path.join(videos, "clip.mp4");
    fs.writeFileSync(videoFile, sampleData);

    api.ex_save(e.id, {
      day: e.day,
      name: e.name,
      video_path: videoFile,
    });

    const res = await api.ex_video_url(e.id);
    expect(res.url.startsWith("http://127.0.0.1:")).toBe(true);

    const rangeRes = await fetchRange(res.url, "bytes=10-19");
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.data).toEqual(sampleData.subarray(10, 20));

    const base = res.url.slice(0, res.url.lastIndexOf("/"));
    expect(await fetchStatus(base + "/deadbeef")).toBe(404);
  });

  it("missing video throws ApiError", async () => {
    const e = api.ex_save("", { day: "lunes", name: "Sin video" }) as {
      id: string;
    };
    await expect(api.ex_video_url(e.id)).rejects.toThrow(ApiError);
  });

  it("el video propio se sirve por http", async () => {
    const mgr = new ExerciseManager(tmpDir);
    fs.mkdirSync(mgr.videosDir, { recursive: true });
    const data = Buffer.alloc(256 * 10);
    const file = path.join(mgr.videosDir, "mio.mp4");
    fs.writeFileSync(file, data);
    const r = api.ex_library_save({ name: "Mío", video_path: file });
    const res = await api.ex_library_video_url(r.entry.slug);
    expect(res.url.startsWith("http://127.0.0.1:")).toBe(true);
    expect(res.name).toBe("mio.mp4");
  });

  it("sin video propio no hay url", async () => {
    api.ex_library_save({ name: "Mío" });
    const slug = api.ex_library_list()[0]!.slug;
    await expect(api.ex_library_video_url(slug)).rejects.toThrow(ApiError);
  });

  it("stats report the four periods, with nothing trained on an empty log", () => {
    seedWeek();
    const stats = api.ex_stats();
    expect(stats.today.done).toBe(0);
    expect(stats.today.pct).toBe(0);
    expect(stats.streak).toEqual({ current: 0, best: 0 });
    for (const period of [stats.week, stats.month, stats.anual]) {
      expect(period.done).toBe(0);
      expect(period.pct).toBe(0);
      expect(period.trained).toBe(0);
      // The routine is seeded for every weekday, so the period has days due.
      expect(period.due).toBeGreaterThan(0);
      expect(period.total).toBeGreaterThan(0);
    }
  });

  it("stats follow the ticks: one exercise is enough to train the day", () => {
    seedWeek();
    const day = api.ex_days(today, today)[0]!;
    const exs = day.exercises as Array<{ id: string }>;
    const first = api.ex_stats();
    expect(first.today.total).toBe(exs.length);

    api.ex_mark(today, exs[0]!.id, true, 0, 0, "");

    const stats = api.ex_stats();
    expect(stats.today.done).toBe(1);
    expect(stats.today.pct).toBeCloseTo(1 / exs.length);
    expect(stats.week.trained).toBe(1);
    expect(stats.week.pct).toBeGreaterThan(0);
    expect(stats.month.trained).toBe(1);
    expect(stats.anual.trained).toBe(1);
    expect(stats.streak.current).toBe(1);
    expect(stats.streak.best).toBeGreaterThanOrEqual(stats.streak.current);
  });

  it("stats count the whole routine of the period, not just today", () => {
    seedWeek();
    const day = api.ex_days(today, today)[0]!;
    const exs = day.exercises as Array<{ id: string }>;
    for (const ex of exs) api.ex_mark(today, ex.id, true, 0, 0, "");

    const stats = api.ex_stats();
    expect(stats.today.pct).toBe(1);
    // The yearly total is what every day of the year had due.
    expect(stats.anual.total).toBeGreaterThanOrEqual(stats.today.total);
    expect(stats.anual.pct).toBeGreaterThan(0);
  });

  it("guardar un nombre nuevo crea la entrada", () => {
    const r = api.ex_library_save({
      name: "Press banca",
      how_to: "Baja",
      muscles: { primary: ["pectoral"] },
    });
    expect(r.created).toBe(true);
    expect(r.entry.slug.startsWith("mia-")).toBe(true);
    expect(api.ex_library_list()).toHaveLength(1);
    expect(api.ex_library_list()[0]!.name).toBe("Press banca");
  });

  it("guardar un nombre del catálogo edita, no añade", () => {
    const r = api.ex_library_save({ name: "Bench Press", how_to: "Mío" });
    expect(r.created).toBe(false);
    // El slug es el del catálogo: es la misma entrada, editada.
    expect(r.updatedFrom).toBe("bench-press");
    expect(r.entry.slug).toBe("bench-press");
    expect(api.ex_library_list()).toHaveLength(1);
  });

  it("guardar dos veces el mismo nombre no crea un duplicado", () => {
    api.ex_library_save({ name: "Mi press" });
    api.ex_library_save({ name: "Mi press", how_to: "otro" });
    expect(api.ex_library_list()).toHaveLength(1);
    expect(api.ex_library_list()[0]!.how_to).toBe("otro");
  });

  it("un campo vacío en una edición deja el anterior como estaba", () => {
    // El heart del spec: vacío significa "déjalo", no "bórralo".
    api.ex_library_save({ name: "Mi press", how_to: "el bueno", equipment: "Barra" });
    api.ex_library_save({ name: "Mi press", how_to: "" });
    const e = api.ex_library_list()[0]!;
    expect(e.how_to).toBe("el bueno");
    expect(e.equipment).toBe("Barra");
  });

  it("el video propio se guarda y sobrevive a una edición sin video", () => {
    api.ex_library_save({ name: "Mi press", video_path: "ejercicio/videos/mio.mp4" });
    api.ex_library_save({ name: "Mi press", how_to: "pasos" });
    expect(api.ex_library_list()[0]!.video_path).toBe("ejercicio/videos/mio.mp4");
  });

  it("solo difiere en mayúsculas y espacios: edita, no duplica", () => {
    // Review Focus 3.
    api.ex_library_save({ name: "Mi press" });
    api.ex_library_save({ name: "  MI   PRESS  ", how_to: "x" });
    expect(api.ex_library_list()).toHaveLength(1);
    expect(api.ex_library_list()[0]!.how_to).toBe("x");
  });

  it("un nombre vacío no crea una entrada fantasma", () => {
    // Review Focus 1.
    expect(() => api.ex_library_save({ name: "   " })).toThrow(ApiError);
    expect(api.ex_library_list()).toEqual([]);
  });

  it("borrar solo quita entradas propias", () => {
    const r = api.ex_library_save({ name: "Mío" });
    expect(api.ex_library_remove(r.entry.slug)).toBe(true);
    expect(api.ex_library_list()).toEqual([]);
    // El catálogo no se toca: vaciar tu fichero no puede borrar los 302.
    expect(api.ex_library_remove("bench-press")).toBe(false);
  });

  it("los nombres del catálogo se reconocen sin distinguir mayúsculas", () => {
    expect(api.ex_library_save({ name: "bench press" }).updatedFrom).toBe("bench-press");
    expect(api.ex_library_save({ name: "  BENCH   PRESS  " }).updatedFrom).toBe("bench-press");
  });

  it("lo que se guarda sobrevive a una escritura de la rutina", () => {
    // La biblioteca y el programa son ficheros distintos: uno no pisa al otro.
    api.ex_library_save({ name: "Mío", how_to: "pasos" });
    api.ex_save("", { day: "lunes", name: "Otro", series_reps: "4×8" });
    expect(api.ex_library_list()).toHaveLength(1);
    expect(api.ex_library_list()[0]!.how_to).toBe("pasos");
  });

  it("ex_dict expone el origen de la copia", () => {
    const e = api.ex_save("", {
      day: "lunes",
      name: "Press",
      source: "bench-press",
      sourceFp: "abc",
    }) as { id: string };
    const got = api.ex_list().find((x) => x.id === e.id)! as Record<string, unknown>;
    expect(got.source).toBe("bench-press");
    expect(got.sourceFp).toBe("abc");
  });

  it("un ejercicio escrito a mano no tiene origen", () => {
    const e = api.ex_save("", { day: "lunes", name: "A mano" }) as { id: string };
    const got = api.ex_list().find((x) => x.id === e.id)! as Record<string, unknown>;
    expect(got.source).toBeFalsy();
    expect(got.sourceFp).toBeFalsy();
  });

  it("source y sourceFp sobreviven a una edición posterior", () => {
    const e = api.ex_save("", {
      day: "lunes",
      name: "Press",
      source: "bench-press",
      sourceFp: "abc",
    }) as { id: string };
    api.ex_save(e.id, { series_reps: "4×8" });
    const got = api.ex_list().find((x) => x.id === e.id)! as Record<string, unknown>;
    expect(got.source).toBe("bench-press");
    expect(got.sourceFp).toBe("abc");
    expect(got.series_reps).toBe("4×8");
  });

  it("renombrar una entrada no deja la anterior con lo mismo", () => {
  // Revisión, hallazgo crítico: sin saber qué entrada se está editando,
  // guardar un nombre nuevo creaba una segunda con los mismos pasos.
  api.ex_library_save({ name: "Bench Press", how_to: "mios" });
  const r = api.ex_library_save({ name: "Press banca", how_to: "mios", slug: "bench-press" });
  expect(r.entry.slug).toBe("bench-press");
  expect(api.ex_library_list()).toHaveLength(1);
  expect(api.ex_library_list()[0]!.name).toBe("Press banca");
});

it("renombrar una entrada propia conserva su slug", () => {
  const a = api.ex_library_save({ name: "Mi press" });
  const b = api.ex_library_save({ name: "Press pesado", slug: a.entry.slug });
  expect(b.entry.slug).toBe(a.entry.slug);
  expect(api.ex_library_list()).toHaveLength(1);
});

it("se puede deshacer una edición del catálogo borrando tu entrada", () => {
  // Revisión, hallazgo crítico: una edición del catálogo se guarda con el slug
  // del catálogo, así que un «solo quito mia-» la dejaba pegada para siempre.
  api.ex_library_save({ name: "Bench Press", how_to: "mío" });
  expect(api.ex_library_remove("bench-press")).toBe(true);
  expect(api.ex_library_list()).toEqual([]);
  // Y ahora manda el catálogo otra vez: guardar sin cambiar nada no deja
  // una entrada fantasma espejándolo.
  const r = api.ex_library_save({ name: "Bench Press" });
  expect(r.updatedFrom).toBe("bench-press");
  expect(api.ex_library_list()).toEqual([]);
});

it("borrar un slug que no está en tu fichero no hace nada", () => {
  expect(api.ex_library_remove("bench-press")).toBe(false);
  expect(api.ex_library_remove("mia-nada")).toBe(false);
});

it("actualizar desde la biblioteca no borra tus números", () => {
  // El aviso de copias desfasadas manda SOLO nombre, pasos y músculos. exFields
  // rellena con "" lo que no llega, así que si la edición se apoyara en sus
  // valores se llevaría por delante todo lo demás. Esto seMidió en el e2e: las
  // series desaparecían.
  const e = api.ex_save("", {
    day: "lunes",
    name: "Press banca",
    series_reps: "4×6",
    rest: "90 s",
    source: "mia-1",
    sourceFp: "vieja",
  }) as { id: string };
  api.ex_save(e.id, {
    name: "Press banca",
    how_to: "Pasos nuevos",
    sourceFp: "nueva",
  });
  const got = api.ex_list().find((x) => x.id === e.id)! as Record<string, unknown>;
  expect(got.series_reps).toBe("4×6");
  expect(got.rest).toBe("90 s");
  expect(got.day).toBe("lunes");
  expect(got.name).toBe("Press banca");
  expect(got.how_to).toBe("Pasos nuevos");
  expect(got.sourceFp).toBe("nueva");
  expect(got.source).toBe("mia-1");
});

it("editar sin mandar el nombre no lo borra", () => {
  // Revisión, hallazgo importante: ex_save，默认 «Ejercicio».
  const ex = api.ex_save("", { day: "lunes", name: "Press banca" }) as { id: string };
  api.ex_save(ex.id, { series_reps: "4×8" });
  const got = api.ex_list().find((x) => x.id === ex.id)!;
  expect(got.name).toBe("Press banca");
  expect(got.series_reps).toBe("4×8");
});

it("renombrar una entrada propia al nombre de una del catálogo no duplica", () => {
  // Revisión final, crítico: slugDelCatalogo solo se calculaba cuando no había
  // entrada propia, así que renombrar «Mi press» a «Bench Press» dejaba las dos.
  // El duplicado vive en la biblioteca mezclada, no en la lista del vault.
  const a = api.ex_library_save({ name: "Mi press", how_to: "pasos" });
  api.ex_library_save({ name: "Bench Press", how_to: "pasos", slug: a.entry.slug });
  expect(api.ex_library_list()).toHaveLength(1);
  expect(api.ex_library_list()[0]!.slug).toBe("bench-press");
});

it("ex_library_save dice si de verdad escribió algo", () => {
  // Guardar el nombre de un ejercicio del catálogo sin cambiar ningún campo no
  // escribe nada, y tampoco debe decir que sí.
  const r = api.ex_library_save({ name: "Bench Press" });
  expect(r.wrote).toBe(false);
  expect(api.ex_library_list()).toEqual([]);
  // Con un cambio real, sí escribe.
  expect(api.ex_library_save({ name: "Bench Press", how_to: "mío" }).wrote).toBe(true);
});

it("ex_overview counts the year it was asked for, not always this one", () => {
    seedWeek();
    const year = new Date().getFullYear();
    const past = year - 1;
    // A Monday of the previous year, which the seeded routine covers.
    const monday = `${past}-01-05`;
    const day = api.ex_days(monday, monday)[0]!;
    const exs = day.exercises as Array<{ id: string }>;
    expect(exs.length).toBeGreaterThan(0);
    api.ex_mark(monday, exs[0]!.id, true, 0, 0, "");

    const old = api.ex_overview(past);
    const hits = old.breakdown.flatMap((b) => b.rows).filter((r) => r.done > 0);
    expect(hits.length).toBeGreaterThan(0);
    expect(old.grid[monday]).toBeGreaterThan(0);

    const current = api.ex_overview(year);
    expect(current.breakdown.flatMap((b) => b.rows).every((r) => r.done === 0)).toBe(true);
  });
});
