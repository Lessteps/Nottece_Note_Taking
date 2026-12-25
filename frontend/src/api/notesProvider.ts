import type { AppState } from "./appState.js";
import { notesSectionApi } from "./modules/notesSection.js";
import type { Registry } from "./registry.js";
import { notesSkill } from "./skills/notes.js";

export interface NotesProvider {
  methods(app: AppState): Registry;
}

export const notesProvider: NotesProvider = {
  methods: (app) => ({ ...notesSectionApi(app), _assistant_skill_notas: () => notesSkill(app) }),
};
