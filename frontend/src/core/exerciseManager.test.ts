import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExerciseManager } from "./exerciseManager";

describe("ExerciseManager", () => {
  let tempDir: string;
  let em: ExerciseManager;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-exercise-test-"));
    em = new ExerciseManager(tempDir);
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("starts with an empty program and organizes by day", () => {
    // Antes venían 50 ejercicios por defecto en el código. El programa lo
    // monta quien lo usa, a partir de la Biblioteca.
    expect(em.exercises().length).toBe(0);
    expect(em.exercises_for_day("lunes")).toEqual([]);
    expect(em.exercises_for_day("domingo")).toEqual([]);

    // Y al añadir uno, ya solo él.
    const ex = em.add_exercise("Press banca", "lunes", "", "4x5", "", "");
    expect(em.exercises_for_day("lunes").map((e) => e.name)).toEqual(["Press banca"]);
    expect(em.exercises_for_day("martes")).toEqual([]);
    expect(ex.id).toBeTruthy();
  });

  it("logs workouts and computes day completion percentage", () => {
    const d = new Date(2026, 8, 14); // lunes
    // El programa arranca vacío, así que el día se monta en el test.
    const a = em.add_exercise("Press banca", "lunes", "", "", "", "");
    const b = em.add_exercise("Pull-ups", "lunes", "", "", "", "");
    em.add_exercise("Trote", "martes", "", "", "", "");
    expect(em.day_pct(d)).toBe(0.0);

    em.set_entry(d, a.id, { done: true, reps: 10, weight: 80 });
    const log = em.day(d);
    expect(log[a.id]?.done).toBe(true);
    expect(log[a.id]?.weight).toBe(80);
    expect(em.day_pct(d)).toBeCloseTo(0.5, 5);

    em.set_entry(d, b.id, { done: true, reps: 5, weight: 0 });
    expect(em.day_pct(d)).toBeCloseTo(1.0, 5);
  });

  it("adds, updates and removes exercises", () => {
    const ex = em.add_exercise("Nuevo ejercicio", "lunes", "", "4 series x 12", "", "Usar mancuernas");
    expect(em.get_exercise(ex.id)?.name).toBe("Nuevo ejercicio");

    em.update_exercise(ex.id, { how_to: "Nueva instrucción" });
    expect(em.get_exercise(ex.id)?.how_to).toBe("Nueva instrucción");

    expect(em.delete_exercise(ex.id)).toBe(true);
    expect(em.get_exercise(ex.id)).toBeNull();
  });

  describe("series por ejercicio", () => {
    const d = "2026-09-14";

    it("guarda cada serie y deja en weight/reps la mejor, para los lectores antiguos", () => {
      em.markDone(d, "lunes_1", true, 0, 0, "", [
        { weight: 20, reps: 10, kind: "warmup" },
        { weight: 60, reps: 10 },
        { weight: 70, reps: 5 },
      ]);
      const raw = JSON.parse(fs.readFileSync(em.day_path(d), "utf-8"));
      expect(raw.lunes_1.sets).toEqual([{ weight: 20, reps: 10, kind: "warmup" }, { weight: 60, reps: 10 }, { weight: 70, reps: 5 }]);
      expect(raw.lunes_1).toMatchObject({ done: true, weight: 70, reps: 5 });
    });

    it("guarda el RPE y las series de cardio con tiempo y distancia", () => {
      em.markDone(d, "lunes_2", true, 0, 0, "", [{ weight: 100, reps: 5, rpe: 8.5 }]);
      em.markDone(d, "lunes_3", true, 0, 0, "", [{ weight: 0, reps: 0, duration_sec: 1560, distance_km: 5 }]);
      const raw = JSON.parse(fs.readFileSync(em.day_path(d), "utf-8"));
      expect(raw.lunes_2.sets).toEqual([{ weight: 100, reps: 5, rpe: 8.5 }]);
      expect(raw.lunes_3.sets).toEqual([{ weight: 0, reps: 0, duration_sec: 1560, distance_km: 5 }]);
      expect(new ExerciseManager(tempDir).getLog(d).entries.lunes_3!.sets).toEqual(raw.lunes_3.sets);
    });

    it("marcar o desmarcar sin pasar series conserva las que había", () => {
      em.markDone(d, "lunes_1", true, 0, 0, "bien", [{ weight: 60, reps: 10 }, { weight: 60, reps: 9 }]);
      // Lo que hacen la rejilla, el mapa muscular y el widget del Home: solo cambiar `done`.
      em.markDone(d, "lunes_1", false, 60, 10, "bien");
      const fresh = new ExerciseManager(tempDir);
      expect(fresh.getLog(d).entries.lunes_1).toMatchObject({
        done: false,
        notes: "bien",
        sets: [{ weight: 60, reps: 10 }, { weight: 60, reps: 9 }],
      });
    });

    it("una lista de series vacía las borra a propósito", () => {
      em.markDone(d, "lunes_1", true, 0, 0, "", [{ weight: 60, reps: 10 }]);
      em.markDone(d, "lunes_1", true, 0, 0, "", []);
      const raw = JSON.parse(fs.readFileSync(em.day_path(d), "utf-8"));
      expect(raw.lunes_1.sets).toBeUndefined();
      expect(raw.lunes_1).toMatchObject({ weight: 0, reps: 0 });
    });

    it("lee un día guardado con el formato anterior sin perder nada", () => {
      const p = em.day_path(d);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, JSON.stringify({ lunes_1: { done: true, weight: 60.0, reps: 5, notes: "fácil" } }));
      const entry = new ExerciseManager(tempDir).getLog(d).entries.lunes_1;
      expect(entry).toEqual({ done: true, weight: 60, reps: 5, notes: "fácil" });
    });
  });

  describe("sesiones de entrenamiento", () => {
    it("empieza, termina y guarda la sesión en un fichero por año, aparte del registro del día", () => {
      const s = em.startSession("2026-09-14", "2026-09-14T18:00:00.000Z");
      expect(s).toEqual({ start: "2026-09-14T18:00:00.000Z", end: null });
      // Starting again while open keeps the original start.
      expect(em.startSession("2026-09-14", "2026-09-14T18:30:00.000Z").start).toBe("2026-09-14T18:00:00.000Z");
      expect(em.finishSession("2026-09-14", "2026-09-14T19:05:00.000Z")).toEqual({
        start: "2026-09-14T18:00:00.000Z",
        end: "2026-09-14T19:05:00.000Z",
      });
      const file = path.join(tempDir, ".notevault", "ejercicio", "sesiones", "2026.json");
      expect(JSON.parse(fs.readFileSync(file, "utf-8"))).toEqual({
        sessions: { "2026-09-14": { start: "2026-09-14T18:00:00.000Z", end: "2026-09-14T19:05:00.000Z" } },
      });
      expect(fs.existsSync(em.day_path("2026-09-14"))).toBe(false);
      expect(new ExerciseManager(tempDir).getSession("2026-09-14")?.end).toBe("2026-09-14T19:05:00.000Z");
    });

    it("terminar sin sesión abierta falla, y descartar la borra", () => {
      expect(() => em.finishSession("2026-09-15", "2026-09-15T10:00:00.000Z")).toThrow();
      em.startSession("2026-09-15", "2026-09-15T10:00:00.000Z");
      em.discardSession("2026-09-15");
      expect(em.getSession("2026-09-15")).toBeNull();
    });

    it("un fichero de sesiones roto o con entradas inválidas no rompe nada", () => {
      const file = path.join(tempDir, ".notevault", "ejercicio", "sesiones", "2026.json");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ sessions: { "2026-09-16": { start: 5 }, "nope": { start: "x" }, "2026-09-17": { start: "2026-09-17T08:00:00.000Z", end: null } } }));
      expect(em.sessionsOfYear(2026)).toEqual({ "2026-09-17": { start: "2026-09-17T08:00:00.000Z", end: null } });
      fs.writeFileSync(file, "{roto");
      expect(new ExerciseManager(tempDir).sessionsOfYear(2026)).toEqual({});
    });
  });

  describe("Golden byte conformance", () => {
    it("matches golden exercise day JSON byte-for-byte", () => {
      const goldenPath = path.resolve(
        __dirname,
        "__golden__/.notevault/ejercicio/2026/09/2026-09-12.json",
      );
      if (!fs.existsSync(goldenPath)) return;

      const goldenBuf = fs.readFileSync(goldenPath);
      const d = new Date(2026, 8, 12);

      em.set_entry(d, "lunes_0", {
        done: true,
        weight: 60.0,
        reps: 5,
        notes: "fácil",
      });

      const generatedBuf = fs.readFileSync(em.day_path(d));
      expect(generatedBuf.equals(goldenBuf)).toBe(true);
    });
  });

  describe("perfil y registro de pesos", () => {
    it("devuelve valores por defecto cuando no existe perfil", () => {
      const profile = em.getProfile();
      expect(profile).toEqual({
        goal: "salud",
        goal_note: "",
        weight_history: [],
        measurements: [],
        photos: [],
        reminders: true,
        health_limitations: "",
        gender: "",
        age: null,
      });
    });

    it("guarda medidas por día, solo las válidas, y reemplaza un día ya medido", () => {
      em.addMeasurement({ date: "2026-05-10", waist: "82,5", arm: 36, chest: "", body_fat: -3 });
      em.addMeasurement({ date: "2026-05-01", waist: 84 });
      em.addMeasurement({ date: "2026-05-10", waist: 82, hips: 98 });
      expect(new ExerciseManager(tempDir).getProfile().measurements).toEqual([
        { date: "2026-05-01", waist: 84 },
        { date: "2026-05-10", waist: 82, hips: 98 },
      ]);
      expect(() => em.addMeasurement({ date: "2026-05-11", waist: "" })).toThrow("al menos una medida");
      expect(em.removeMeasurement("2026-05-01").measurements).toEqual([{ date: "2026-05-10", waist: 82, hips: 98 }]);
    });

    it("copia las fotos de progreso a la vault con nombre por fecha y las borra al quitarlas", () => {
      const src = path.join(tempDir, "selfie.JPG");
      fs.writeFileSync(src, "jpeg-bytes");
      em.addPhoto("2026-05-10", src);
      const profile = em.addPhoto("2026-05-10", src);
      expect(profile.photos).toEqual([
        { date: "2026-05-10", file: "2026-05-10-2.jpg" },
        { date: "2026-05-10", file: "2026-05-10.jpg" },
      ]);
      const abs = em.photoPath("2026-05-10.jpg")!;
      expect(fs.readFileSync(abs, "utf-8")).toBe("jpeg-bytes");
      expect(em.photoPath("../exercises.json")).toBeNull();
      expect(() => em.addPhoto("2026-05-10", path.join(tempDir, "notes.txt"))).toThrow("imagen");
      em.removePhoto("2026-05-10.jpg");
      expect(fs.existsSync(abs)).toBe(false);
      expect(em.getProfile().photos).toEqual([{ date: "2026-05-10", file: "2026-05-10-2.jpg" }]);
    });

    it("guarda y actualiza el objetivo del perfil y limitaciones de salud", () => {
      const updated = em.saveProfile({
        goal: "hipertrofia",
        goal_note: "Enfocado en masa muscular y tren superior",
        health_limitations: "Molestia en manguito rotador derecho, evitar trasnuca",
      });
      expect(updated.goal).toBe("hipertrofia");
      expect(updated.goal_note).toBe("Enfocado en masa muscular y tren superior");
      expect(updated.health_limitations).toBe("Molestia en manguito rotador derecho, evitar trasnuca");

      // Verificamos persistencia
      const loaded = em.getProfile();
      expect(loaded.goal).toBe("hipertrofia");
      expect(loaded.goal_note).toBe("Enfocado en masa muscular y tren superior");
      expect(loaded.health_limitations).toBe("Molestia en manguito rotador derecho, evitar trasnuca");
    });

    it("registra pesajes, actualiza fecha existente y ordena cronológicamente", () => {
      em.addWeightEntry("2026-05-10", 75.2);
      em.addWeightEntry("2026-05-01", 76.0);
      em.addWeightEntry("2026-05-15", 74.8);

      let profile = em.getProfile();
      expect(profile.weight_history).toEqual([
        { date: "2026-05-01", weight: 76.0 },
        { date: "2026-05-10", weight: 75.2 },
        { date: "2026-05-15", weight: 74.8 },
      ]);

      // Sobreescribir pesaje del mismo día
      em.addWeightEntry("2026-05-10", 75.0);
      profile = em.getProfile();
      expect(profile.weight_history.find((w) => w.date === "2026-05-10")?.weight).toBe(75.0);

      // Eliminar un pesaje
      em.removeWeightEntry("2026-05-01");
      profile = em.getProfile();
      expect(profile.weight_history.length).toBe(2);
      expect(profile.weight_history[0]?.date).toBe("2026-05-10");
    });
  });
});

