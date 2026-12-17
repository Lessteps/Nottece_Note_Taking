/**
 * Skill Gym API endpoints (`skill_gym_generate`, `skill_gym_grade`).
 * Powers Channel 3 (Direct API Key) for the Adaptive Skill Gym using Nottece's configured AI provider.
 */

import { AIConfig, sendChat } from "../../core/aiClient.js";
import { ApiError } from "../../core/errors.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";

async function runAiPrompt(_app: AppState, system: string, prompt: string): Promise<{ raw: string }> {
  const cfg = AIConfig.fromDict(AppConfig.get_ai_config());
  if (cfg.is_bridge || (cfg.info.needs_key && !cfg.api_key.trim())) {
    throw new ApiError("Configura tu API Key en Ajustes de IA o usa los canales Prompt Agente / Chat Web.");
  }
  const raw = await sendChat(cfg, [
    { role: "system", content: system },
    { role: "user", content: prompt },
  ]);
  return { raw };
}

export function skillGymApi(app: AppState) {
  return {
    async skill_gym_generate(prompt: string): Promise<{ raw: string }> {
      return await runAiPrompt(
        app,
        "You are NoteVault's Adaptive Skill Gym author. Return ONLY one valid JSON object matching the requested schema.",
        String(prompt || ""),
      );
    },

    async skill_gym_grade(prompt: string): Promise<{ raw: string }> {
      return await runAiPrompt(
        app,
        "You are NoteVault's strict 100/100 Skill Gym grader. Return ONLY one valid JSON object with score, verdict, rubric, errors, feedback, and optional weakPattern.",
        String(prompt || ""),
      );
    },
  };
}
