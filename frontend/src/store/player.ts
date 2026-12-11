// The media open in the English player (kept out of the lazy player chunk:
// note links open it from anywhere).

import { create } from "zustand";
import { api } from "../lib/bridge";
import type { PlayerMedia } from "../lib/types";
import { useApp } from "./app";

let generation = 0;
const unavailable = () => useApp.getState().info?.player_available === false;

async function load(fetchMedia: () => Promise<PlayerMedia & { ok: boolean }>, apply: (media: PlayerMedia) => void) {
  if (unavailable()) return;
  const request = ++generation;
  try {
    const media = await fetchMedia();
    if (request === generation && media.ok) apply(media);
  } catch (e) {
    if (request === generation) useApp.getState().toast("error", (e as Error).message);
  }
}

export const usePlayer = create<{
  media: PlayerMedia | null;
  open: (file: string, seconds?: number) => Promise<void>;
  pick: () => Promise<void>;
  /** Opens a library source (its media with ITS transcript) in the player. */
  openSource: (id: string, seconds?: number) => Promise<void>;
  close: () => void;
}>((set) => ({
  media: null,
  open: async (file, seconds = 0) => {
    if (unavailable()) {
      useApp.getState().toast("info", "Instala el Reproductor de inglés desde Gestionar módulos para abrir este enlace.");
      return;
    }
    await load(() => api.enPlayerOpen(file, seconds), (media) => {
      set({ media });
      useApp.getState().setModule("player");
    });
  },
  openSource: (id, seconds = 0) => load(() => api.enSourceOpen(id, seconds), (media) => {
    set({ media });
    useApp.getState().setModule("player");
  }),
  pick: () => load(api.enPlayerPick, (media) => set({ media })),
  close: () => { generation++; set({ media: null }); },
}));
