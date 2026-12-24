// What every conversation is told about the app: the installed modules the person lets the chat see.

import { skillsPrompt } from "../core/assistantSkill.js";
import { ApiError } from "../core/errors.js";
import { PERMISSIONS_PLACE } from "../lib/chatActions.js";
import { AppConfig } from "./appConfig.js";
import type { AppState } from "./appState.js";

/** Refuses what the person does not let the chat change. What a module's own assistant does with it needs no permission. */
export function mustMayPropose({ id, name }: { id: string; name: string }, own?: string): void {
  if (id !== own && AppConfig.get_chat_access()[id] !== true) throw new ApiError(`El chat no tiene permiso para proponer cambios en ${name}. Puedes dárselo en ${PERMISSIONS_PLACE}.`);
}

/** `own` is the module of the assistant that asks: it always knows its own. */
export function chatSkillsPrompt(app: AppState, own?: string): string {
  const access = AppConfig.get_chat_access();
  const skills = app.skills();
  const seen = skills.filter((s) => s.id === own || access[s.id]);
  seen.sort((a, b) => Number(b.id === own) - Number(a.id === own));
  return skillsPrompt(seen, { ...(own ? { own } : {}), hidden: skills.filter((s) => !seen.includes(s)).map((s) => s.name), onlySeen: seen.filter((s) => s.id !== own && access[s.id] !== true) });
}
