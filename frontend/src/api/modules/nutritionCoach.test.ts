import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  convDir: "",
  access: {} as Record<string, boolean | "see">,
  aiCfg: {} as Record<string, unknown>,
}));

vi.mock("../appConfig.js", () => ({
  AppConfig: {
    get_chat_access: () => hoisted.access,
    get_ai_config: () => hoisted.aiCfg,
    get_nutrition_coach_conversations_dir: () => hoisted.convDir,
  },
}));

import { AppState } from "../appState.js";
import { nutritionCoachApi } from "./nutritionCoach.js";

describe("nutritionCoachApi", () => {
  let tmpDir: string;
  let convDir: string;
  let app: AppState;
  let api: ReturnType<typeof nutritionCoachApi>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-nutri-coach-test-"));
    convDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-nutri-convs-test-"));
    hoisted.convDir = convDir;
    hoisted.aiCfg = {};
    app = new AppState(tmpDir);
    api = nutritionCoachApi(app);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(convDir, { recursive: true, force: true });
  });

  it("nutri_coach_context retorna el contexto diario y perfil de entrenamiento", () => {
    const ctx = api.nutri_coach_context();
    expect(ctx.date).toBeTruthy();
    expect(ctx.targetCalories).toBeGreaterThan(1500);
    expect(ctx.consumedCalories).toBe(0);
    expect(ctx.goal).toBeDefined();
  });

  it("only takes the profile of Ejercicio when the person lets the chat see it", async () => {
    hoisted.aiCfg = { provider: "bridge_claude" };
    vi.spyOn(app.mgrs().exerciseIntegration!, "getProfile").mockReturnValue({ goal: "fuerza", goal_note: "Competir", weight_history: [{ date: "2026-12-01", weight: 81 }], gender: "hombre", age: 33 } as never);
    const asked = async () => ((await api.nutri_coach_chat_stream("s", [], "¿Qué ceno?")) as { prompt: string }).prompt;
    for (const [level, sent] of [[undefined, false], [false, false], ["see", true], [true, true]] as const) {
      hoisted.access = level === undefined ? {} : { ejercicio: level };
      expect((await asked()).includes("33 años"), String(level)).toBe(sent);
    }
    hoisted.access = {};
  });

  it("un proveedor sin clave también pone el título", async () => {
    hoisted.aiCfg = { provider: "ollama", base_url: "http://localhost:11434/v1", model: "m", api_key: "" };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "Proteína diaria" } }] })));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const conv = api.nutri_coach_conversation_save(null, [{ id: "m1", role: "user", content: "¿Proteína?" }], "m", "");
      expect(await api.nutri_coach_ai_title(conv.id, "¿Proteína?", "160 g")).toMatchObject({ title: "Proteína diaria" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      hoisted.aiCfg = { provider: "deepseek", base_url: "https://api.deepseek.com/v1", model: "m", api_key: "" };
      await api.nutri_coach_ai_title(conv.id, "¿Proteína?", "160 g");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("gestiona el ciclo de vida de conversaciones aisladas del coach nutricional", () => {
    expect(api.nutri_coach_conversations()).toEqual([]);

    // Crear conversación
    const conv = api.nutri_coach_conversation_save(null, [
      { id: "m1", role: "user", content: "¿Cómo llego a 160g de proteína?" },
      { id: "m2", role: "assistant", content: "Podés incorporar pechuga y yogur griego." },
    ], "gemini", "Proteínas del día");

    expect(conv.id).toBeTruthy();
    expect(conv.title).toBe("Proteínas del día");
    expect(api.nutri_coach_conversations()).toHaveLength(1);

    // Obtener
    const retrieved = api.nutri_coach_conversation_get(conv.id);
    expect(retrieved?.id).toBe(conv.id);
    expect(retrieved?.messages).toHaveLength(2);

    // Renombrar
    const renamed = api.nutri_coach_conversation_rename(conv.id, "Plan de proteínas");
    expect(renamed.title).toBe("Plan de proteínas");

    // Eliminar
    const del = api.nutri_coach_conversation_delete(conv.id);
    expect(del.ok).toBe(true);
    expect(api.nutri_coach_conversations()).toEqual([]);
  });

  it("valida entradas en nutri_coach_chat_stream", async () => {
    await expect(api.nutri_coach_chat_stream("", [], "hola")).rejects.toThrow();
    await expect(api.nutri_coach_chat_stream("id1", [], "")).rejects.toThrow();
  });

  it("valida entradas en nutri_estimate_dish", async () => {
    await expect(api.nutri_estimate_dish("")).rejects.toThrow(/obligatoria/);
  });

  it("valida entradas en nutri_scan_label", async () => {
    await expect(api.nutri_scan_label("")).rejects.toThrow(/obligatoria/);
  });

  it.each(["claude_code", "anthropic", "bridge_claude"])(
    "nutri_scan_label con %s no envía nada ni lee el perfil",
    async (provider) => {
      hoisted.aiCfg = { provider, base_url: "https://example.invalid/v1", api_key: "k", model: "m" };
      const fetchSpy = vi.fn();
      const original = globalThis.fetch;
      globalThis.fetch = fetchSpy as unknown as typeof fetch;
      const profileSpy = vi.spyOn(app.mgrs().nutrition, "getProfile");
      try {
        await expect(api.nutri_scan_label("data:image/png;base64,AAAA")).rejects.toThrow(/visión/);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(profileSpy).not.toHaveBeenCalled();
      } finally {
        globalThis.fetch = original;
      }
    },
  );
});
