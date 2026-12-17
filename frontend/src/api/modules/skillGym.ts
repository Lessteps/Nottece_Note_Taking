/**
 * Skill Gym API endpoints:
 * - `skill_gym_generate` / `skill_gym_grade`: Channel 3 (Direct API Key) using Nottece's configured AI provider.
 * - `skill_gym_errors`: Reads real unresolved `StudyError` records from `StudyErrorManager` so the Gym
 *   automatically builds isomorphic remediation drills targeting the user's real mistakes.
 * - `skill_gym_record_error` / `skill_gym_resolve_error`: Closed-loop error persistence (strictly disabled in Testing Mode).
 */

import { AIConfig, sendChat } from "../../core/aiClient.js";
import { ApiError } from "../../core/errors.js";
import { StudyErrorManager, type StudyError } from "../../core/studyErrorManager.js";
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

export interface GymErrorPayload {
  id: string;
  category: string;
  topic: string;
  discipline: string;
  skill: string;
  explanation: string;
  fix_en: string;
  repeat_count: number;
  last_seen: string;
}

function toGymError(e: StudyError): GymErrorPayload {
  return {
    id: e.id,
    category: e.category || "logical",
    topic: e.topic || "",
    discipline: e.discipline || e.subject || "",
    skill: e.skill || e.topic || "",
    explanation: e.explanation || e.description_en || "",
    fix_en: e.fix_en || "",
    repeat_count: Math.max(1, Number(e.repeat_count) || 1),
    last_seen: e.last_seen || e.occurred_at || "",
  };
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

    skill_gym_errors(): { errors: GymErrorPayload[] } {
      try {
        if (!app.root) return { errors: [] };
        const mgr = new StudyErrorManager(app.root);
        const list = mgr.errors(null, null, true);
        list.sort((a, b) => (b.repeat_count || 1) - (a.repeat_count || 1));
        return { errors: list.slice(0, 40).map(toGymError) };
      } catch {
        return { errors: [] };
      }
    },

    skill_gym_record_error(payload: {
      category?: string;
      discipline: string;
      skill: string;
      topic: string;
      wrongAnswer: string;
      explanation: string;
      fix?: string;
    }): { ok: boolean; skipped?: boolean; error?: GymErrorPayload } {
      if (AppConfig.get_mentor_testing_mode()) return { ok: true, skipped: true };
      if (!app.root) return { ok: false };
      const mgr = new StudyErrorManager(app.root);
      const saved = mgr.recordError(
        payload.category || "logical",
        "programacion",
        payload.topic || payload.skill,
        String(payload.wrongAnswer || "").slice(0, 600),
        {
          explanation: payload.explanation || "",
          discipline: payload.discipline || "logic",
          skill: payload.skill || "",
          mode: "skill_gym",
          description_en: payload.explanation || "",
          fix_en: payload.fix || "",
        },
      );
      return { ok: true, error: toGymError(saved) };
    },

    skill_gym_resolve_error(errorId: string): { ok: boolean; skipped?: boolean } {
      if (AppConfig.get_mentor_testing_mode()) return { ok: true, skipped: true };
      if (!app.root || !errorId) return { ok: false };
      const mgr = new StudyErrorManager(app.root);
      mgr.markResolved(errorId, true);
      return { ok: true };
    },
  };
}
