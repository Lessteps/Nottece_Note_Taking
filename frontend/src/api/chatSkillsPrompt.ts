// What every conversation is told about the app: the installed modules the person lets the chat see.

import { skillsPrompt } from "../core/assistantSkill.js";
import { AppConfig } from "./appConfig.js";
import type { AppState } from "./appState.js";

/** `own` is the module of the assistant that asks: it always knows its own. */
export function chatSkillsPrompt(app: AppState, own?: string): string {
  const access = AppConfig.get_chat_access();
  const skills = app.skills();
  const seen = skills.filter((s) => s.id === own || access[s.id] === true);
  seen.sort((a, b) => Number(b.id === own) - Number(a.id === own));
  return skillsPrompt(seen, { ...(own ? { own } : {}), hidden: skills.filter((s) => !seen.includes(s)).map((s) => s.name) });
}
