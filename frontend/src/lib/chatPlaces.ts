// What the interface does for the chat's cards: taking the person to a place, and showing a setting that changed.

import { applyRenderingSettings, isModuleAvailable, useApp, type ModuleId } from "../store/app";
import { useSettingsDialog, type SettingsSection } from "../store/panelToggles";
import { useWebPages } from "../store/webPages";
import { SCREENS, SETTINGS_SECTIONS } from "./appPlaces";
import { api } from "./bridge";
import type { ChatPlace } from "./chatActions";

export async function openPlace(place: ChatPlace): Promise<void> {
  const app = useApp.getState();
  if ("url" in place) {
    if (!/^https?:\/\//i.test(place.url)) throw new Error("Solo se abren páginas http o https.");
    useWebPages.getState().add(place.url);
  } else if ("note" in place) {
    await app.openNote(place.note);
  } else if ("settings" in place) {
    if (Object.hasOwn(SETTINGS_SECTIONS, place.settings)) useSettingsDialog.getState().show(place.settings as SettingsSection);
  } else if (Object.hasOwn(SCREENS, place.screen)) {
    const id = place.screen as ModuleId;
    if (!isModuleAvailable(id, app.info)) throw new Error("Ese módulo no está instalado.");
    app.openTab({ kind: "module", id });
  }
}

/** The settings the window keeps in its own hands: they were saved from outside. */
export async function showSavedSettings(): Promise<void> {
  const info = await api.appInfo();
  useApp.getState().setTheme(info.theme === "light" ? "light" : "dark");
  applyRenderingSettings(await api.getRendering());
}
