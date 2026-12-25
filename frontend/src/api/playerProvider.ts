import type { AppState } from "./appState.js";
import { englishPlayerApi } from "./modules/englishPlayer.js";
import type { Registry } from "./registry.js";
import { playerSkill } from "./skills/player.js";

export interface PlayerProvider {
  methods(app: AppState): Registry;
}

export const playerProvider: PlayerProvider = { methods: (app) => ({ ...englishPlayerApi(app), _assistant_skill_player: () => playerSkill(app) }) };
