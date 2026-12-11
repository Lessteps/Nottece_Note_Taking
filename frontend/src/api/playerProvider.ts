import type { AppState } from "./appState.js";
import { englishPlayerApi } from "./modules/englishPlayer.js";
import type { Registry } from "./registry.js";

export interface PlayerProvider {
  methods(app: AppState): Registry;
}

export const playerProvider: PlayerProvider = { methods: englishPlayerApi };
