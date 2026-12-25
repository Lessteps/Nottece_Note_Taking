// What the interface does for the chat's cards: taking the person to a place, and showing a setting that changed.

import { applyRenderingSettings, isModuleAvailable, useApp, type ModuleId } from "../store/app";
import { useSettingsDialog, type SettingsSection } from "../store/panelToggles";
import { useAssistantChoice, type AssistantId } from "../store/assistantChoice";
import { useNavState } from "../store/navState";
import { useWebPages } from "../store/webPages";
import { SCREENS, SETTINGS_SECTIONS } from "./appPlaces";
import { api } from "./bridge";
import type { ChatPlace } from "./chatActions";

export async function openPlace(place: ChatPlace): Promise<void> {
  const app = useApp.getState();
  if ("url" in place) {
    if (!/^https?:\/\//i.test(place.url)) throw new Error("Solo se abren páginas http o https.");
    if (!isModuleAvailable("web", app.info)) throw new Error("El Navegador Web no está instalado. Puedes agregarlo desde la Tienda.");
    useNavState.getState().set("web.tab", "browser");
    useWebPages.getState().add(place.url);
    // A page that does not load is still a page to look at.
    await api.browserReady(place.url).catch(() => undefined);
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

/** The browser in front, with the page it already has, so that the person sees what is done in it. */
export function showBrowser(): void {
  useNavState.getState().set("web.tab", "browser");
  useApp.getState().openTab({ kind: "module", id: "web" });
}

/** What is written in an open note and not saved yet, before the chat changes, moves or deletes it. */
export async function saveOpenNotes(): Promise<void> {
  const { notes, save } = useApp.getState();
  await Promise.all(Object.keys(notes).filter((p) => notes[p]!.dirty && !notes[p]!.conflict).map((p) => save(p)));
}

/** Going to another screen changes the assistant in front: the one that was talking stays. */
export function keepAssistant(id: AssistantId): void {
  useAssistantChoice.getState().pick(id);
}

/** The settings the window keeps in its own hands: they were saved from outside. */
export async function showSavedSettings(): Promise<void> {
  const info = await api.appInfo();
  useApp.getState().setTheme(info.theme === "light" ? "light" : "dark");
  applyRenderingSettings(await api.getRendering());
}
