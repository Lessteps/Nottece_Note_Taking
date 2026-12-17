/**
 * Skill Gym API endpoints (v3.1):
 * - `skill_gym_generate` / `skill_gym_grade`: Optional qualitative AI feedback & template expansion.
 * - `skill_gym_errors`: Returns ONLY unresolved programming errors (excludes math/english/general!).
 * - `skill_gym_record_error` / `skill_gym_resolve_error`: Deterministic error tracking (no-op in Testing Mode).
 * - `skill_gym_events_read` / `skill_gym_event_append`: Append-only JSONL persistence in `.notevault/estudio/skill_gym_events.jsonl` (no-op in Testing Mode).
 */

import { AIConfig, sendChat } from "../../core/aiClient.js";
import { ApiError } from "../../core/errors.js";
import { SkillGymCustomBankStore, SkillGymEventStore, type RawGymEvent } from "../../core/skillGymStore.js";
import { StudyErrorManager, type StudyError } from "../../core/studyErrorManager.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";

const PROGRAMMING_SUBJECTS = new Set(["programacion", "programación", "programming", "code", "databases", "sql", "frontend", "backend"]);
const NON_PROGRAMMING_RE = /^(math|matem|english|ingl|general|physics|history)/i;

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
  blocksPromotion: boolean;
}

function isProgrammingError(e: StudyError): boolean {
  const subj = (e.subject || "").toLowerCase().trim();
  const disc = (e.discipline || "").toLowerCase().trim();
  const topic = (e.topic || "").toLowerCase().trim();
  if (NON_PROGRAMMING_RE.test(subj) || NON_PROGRAMMING_RE.test(disc) || NON_PROGRAMMING_RE.test(topic)) {
    return false;
  }
  return PROGRAMMING_SUBJECTS.has(subj) || e.mode === "skill_gym" || disc.startsWith("db.") || disc === "databases" || disc === "logic" || disc === "frontend" || disc === "backend" || disc === "tooling";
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
    blocksPromotion: e.mode === "skill_gym" || e.mode === "deterministic",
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
        "You are NoteVault's qualitative Skill Gym coach. Provide concise Spanish feedback (your note never overrides deterministic tests).",
        String(prompt || ""),
      );
    },

    skill_gym_errors(): { errors: GymErrorPayload[] } {
      try {
        if (!app.root) return { errors: [] };
        const mgr = new StudyErrorManager(app.root);
        const list = mgr.errors(null, null, true).filter(isProgrammingError);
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
        payload.category || "implementation",
        "programacion",
        payload.topic || payload.skill,
        String(payload.wrongAnswer || "").slice(0, 600),
        {
          explanation: payload.explanation || "",
          discipline: payload.discipline || "databases",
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

    skill_gym_events_read(): { events: RawGymEvent[] } {
      try {
        if (!app.root) return { events: [] };
        const store = new SkillGymEventStore(app.root);
        return { events: store.readAll() };
      } catch {
        return { events: [] };
      }
    },

    skill_gym_event_append(event: RawGymEvent): { ok: boolean; skipped?: boolean; event?: RawGymEvent } {
      if (AppConfig.get_mentor_testing_mode()) return { ok: true, skipped: true, event };
      if (!app.root) return { ok: false };
      const store = new SkillGymEventStore(app.root);
      const saved = store.append(event);
      return { ok: true, event: saved };
    },

    skill_gym_custom_bank_read(): { exercises: Record<string, unknown>[] } {
      try {
        if (!app.root) return { exercises: [] };
        const store = new SkillGymCustomBankStore(app.root);
        return { exercises: store.readAll() };
      } catch {
        return { exercises: [] };
      }
    },

    skill_gym_custom_bank_add(exercise: Record<string, unknown>): { ok: boolean; skipped?: boolean } {
      if (AppConfig.get_mentor_testing_mode()) return { ok: true, skipped: true };
      if (!app.root) return { ok: false };
      const store = new SkillGymCustomBankStore(app.root);
      store.add(exercise);
      return { ok: true };
    },
  };
}
