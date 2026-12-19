/**
 * Zero-persistence sandbox guard for Mentor Testing Mode.
 * When `AppConfig.get_mentor_testing_mode()` is enabled:
 * - Read-only Mentor / Practice / Atomic / Project inspection calls work normally.
 * - `mentor_area_practice` marks `foundation.ready = true` so the Daily Practice gate is bypassed.
 * - Draft auto-saves (`practice_save_draft`, `ladder_save_draft`) succeed as silent no-ops.
 * - Every mutating Mentor / Practice / Atomic / Project-folder / Curriculum write is blocked
 *   before touching the vault or disk.
 */

import { ApiError } from "../core/errors.js";
import { AppConfig } from "./appConfig.js";
import type { Method, Registry } from "./registry.js";

export const MENTOR_TESTING_BLOCK_MESSAGE =
  "Modo testing del Mentor activo: no se guardan archivos, prácticas ni cambios en el plan. Desactívalo en Configuración para guardar.";

const GUARDED_PREFIXES = [
  "mentor_",
  "pp_",
  "practice_",
  "atomic_",
  "ladder_",
  "projects_file_",
  "projects_folder_",
  "projects_notes_",
  "study_topic_regenerate",
  "study_curriculum_",
];

const READ_ONLY_METHODS = new Set([
  // Mentor reads
  "mentor_brief",
  "mentor_candidates",
  "mentor_session_load",
  "mentor_session_recent",
  "mentor_adherence",
  "mentor_overview",
  "mentor_chat_load",
  "mentor_chats_list",
  "mentor_panels",
  "mentor_plan_list",
  "mentor_plan_options",
  "mentor_plan_get",
  "mentor_plan_topic_candidates",
  "mentor_plan_exercise_candidates",
  "mentor_route",
  "mentor_plan_health",
  "mentor_topic_resolve",
  "mentor_plan_vault_check",
  "mentor_plan_coverage",
  "mentor_plan_topic_catalog",
  "mentor_plan_coverage_review",
  "mentor_plan_build_get",
  "mentor_plan_build_list",
  "mentor_ai_status",
  "mentor_plan_changes",
  "mentor_plan_ai_inspect",
  "mentor_repository_consult",
  "mentor_area_practice",
  "mentor_area_practice_on",
  "mentor_areas_overview",
  // Programming practice reads
  "pp_status",
  "pp_defend_estimate",
  // Practice / Ladder reads
  "practice_pick_code_file",
  "practice_load",
  "practice_solution",
  "practice_history",
  "ladder_load",
  "ladder_level",
  // Skill Gym read-only helpers
  "skill_gym_pglite_assets",
  "skill_gym_logic_run",
  // Atomic reads
  "atomic_scan",
  "atomic_auto_engine",
  "atomic_auto_status",
  // Project folder reads
  "projects_pick_folder",
  "projects_folders",
  "projects_folder_target",
  "projects_folder_tree",
  "projects_file_read",
  "projects_file_open",
  "projects_file_data",
  "projects_notes_legacy",
  // Study regeneration / curriculum reads
  "study_topic_regenerate_status",
  "study_regen_engines",
  "study_topic_regenerate_handoff_status",
  "study_topic_regenerate_handoff_list",
  "study_topic_regenerate_validate",
  "study_curriculum_auto_engine",
  "study_curriculum_auto_status",
  "study_curriculum_handoff_batches",
  "study_curriculum_handoff_status",
  "study_curriculum_handoff_list",
  "study_curriculum_handoff_validate",
  "study_curriculum_handoff_validate_all",
]);

const SILENT_NOOP_METHODS = new Set([
  "practice_save_draft",
  "ladder_save_draft",
]);

export function isGuardedMentorWrite(methodName: string): boolean {
  if (READ_ONLY_METHODS.has(methodName)) return false;
  return GUARDED_PREFIXES.some((prefix) => methodName.startsWith(prefix));
}

export function wrapRegistryForMentorTesting(registry: Registry): Registry {
  const wrapped: Registry = {};
  for (const [name, fn] of Object.entries(registry)) {
    if (name === "mentor_area_practice") {
      wrapped[name] = ((...args: unknown[]) => {
        const res = fn(...args);
        if (!AppConfig.get_mentor_testing_mode()) return res;
        if (res && typeof res === "object" && "foundation" in (res as Record<string, unknown>)) {
          const obj = res as Record<string, unknown>;
          const f = obj.foundation as Record<string, unknown> | undefined;
          if (f && typeof f === "object") {
            return { ...obj, foundation: { ...f, ready: true } };
          }
        }
        return res;
      }) as Method;
      continue;
    }

    if (SILENT_NOOP_METHODS.has(name)) {
      wrapped[name] = ((...args: unknown[]) => {
        if (AppConfig.get_mentor_testing_mode()) {
          return { ok: true, testingMode: true, saved: false };
        }
        return fn(...args);
      }) as Method;
      continue;
    }

    if (isGuardedMentorWrite(name)) {
      wrapped[name] = ((...args: unknown[]) => {
        if (AppConfig.get_mentor_testing_mode()) {
          throw new ApiError(MENTOR_TESTING_BLOCK_MESSAGE);
        }
        return fn(...args);
      }) as Method;
      continue;
    }

    wrapped[name] = fn;
  }
  return wrapped;
}
