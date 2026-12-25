import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  aiStore: {} as Record<string, unknown>,
  convDir: "",
}));

vi.mock("../appConfig.js", () => ({
  AppConfig: {
    get_chat_access: () => ({}),
    get_ai_config: () => ({ ...hoisted.aiStore }),
    set_ai_config: (d: Record<string, unknown>) => Object.assign(hoisted.aiStore, d),
    get_exercise_coach_conversations_dir: () => hoisted.convDir,
  },
}));

import { AppState } from "../appState.js";
import { exerciseCoachApi, recentTraining } from "./exerciseCoach.js";

let dir: string;
let convDir: string;
let api: ReturnType<typeof exerciseCoachApi>;

beforeEach(() => {
  for (const k of Object.keys(hoisted.aiStore)) delete hoisted.aiStore[k];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_coach_vault_"));
  convDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_coach_convs_"));
  hoisted.convDir = convDir;

  const appState = new AppState(dir);
  api = exerciseCoachApi(appState);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(convDir, { recursive: true, force: true });
});

describe("exerciseCoachApi", () => {
  it("obtiene el contexto del coach con perfil por defecto", () => {
    const ctx = api.ex_coach_context();
    expect(ctx.profile.goal).toBe("salud");
    expect(ctx.exercisesCount).toBe(0);
    expect(ctx.currentWeight).toBeNull();
  });

  it("gestiona el ciclo de vida de conversaciones del coach de forma aislada", () => {
    // Inicialmente vacío
    expect(api.ex_coach_conversations()).toEqual([]);

    // Guardar una conversación
    const saved = api.ex_coach_conversation_save(null, [
      { role: "user", content: "¿Cómo aumento masa muscular en piernas?" },
      { role: "assistant", content: "Prioriza sentadillas y sobrecarga progresiva." },
    ], "deepseek-flash", "Rutina de piernas");

    expect(saved.id).toBeDefined();
    expect(saved.title).toBe("Rutina de piernas");
    expect(saved.messages.length).toBe(2);

    // Listar conversaciones
    const list = api.ex_coach_conversations();
    expect(list.length).toBe(1);
    expect(list[0]?.id).toBe(saved.id);

    // Leer conversación
    const loaded = api.ex_coach_conversation_get(saved.id);
    expect(loaded?.title).toBe("Rutina de piernas");

    // Renombrar conversación
    const renamed = api.ex_coach_conversation_rename(saved.id, "Hipertrofia de piernas");
    expect(renamed.title).toBe("Hipertrofia de piernas");

    // Eliminar conversación
    const del = api.ex_coach_conversation_delete(saved.id);
    expect(del.ok).toBe(true);
    expect(api.ex_coach_conversations().length).toBe(0);
  });

  it("el contexto trae todas las series del último registro y su volumen real", () => {
    const appState = new AppState(dir);
    const m = appState.mgrs().exercise;
    const ex = m.add_exercise("Press banca", "lunes", "", "3x8-12", "", "");
    const y = new Date();
    y.setDate(y.getDate() - 1);
    m.markDone(y, ex.id, true, 0, 0, "", [{ weight: 40, reps: 10, kind: "warmup" }, { weight: 60, reps: 10 }, { weight: 62.5, reps: 8 }]);
    const { recentPerformances } = recentTraining(m, new Date());
    const p = recentPerformances.find((x) => x.name === "Press banca")!;
    // 60×10 (1RM ≈ 80) beats 62.5×8 (≈ 79.2); the warm-up stays out of the volume.
    expect(p).toMatchObject({ weight: 60, reps: 10, volume: 600 + 500 });
    expect(p.sets).toBe("C 40×10, 60×10, 62.5×8");
  });

  it("recibe las alergias que guarda Alimentación, y sin ese módulo sabe que no las conoce", async () => {
    hoisted.aiStore.provider = "bridge_claude";
    const app = new AppState(dir);
    const prompt = async () => String((await exerciseCoachApi(app).ex_coach_chat_stream("a1", [], "¿qué como?")).prompt);
    expect(await prompt()).toContain("no tiene alergias ni restricciones alimentarias registradas");
    app.mgrs().nutrition.saveProfile({ dietary_restrictions: "Maní", allergies: ["Mariscos", "maní"] });
    const known = await prompt();
    expect(known).toContain('"Maní, Mariscos"');
    expect(known).toMatch(/NUNCA recomiendes/);
    app.setNutritionProvider(null);
    const unknown = await prompt();
    expect(unknown).toContain("No conoces sus alergias");
    expect(unknown).not.toContain("Maní");
  });
});
