import type { AppState } from "./appState.js";
import { webApi } from "./modules/web.js";
import type { Registry } from "./registry.js";
import { webSkill } from "./skills/web.js";

/** The browser. What opens and guards the pages is Electron's and stays in the app: see electron/browserManager.ts. */
export interface WebProvider {
  methods(app: AppState): Registry;
}

export const webProvider: WebProvider = { methods: (app) => ({ ...webApi(app), _assistant_skill_web: () => webSkill(app) }) };
