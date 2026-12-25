// @vitest-environment jsdom
// The interface without the Notes module: its section leaves, and a note another module opens is still shown.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const calls: string[] = [];
const NOTE = { path: "A/Ideas.md", title: "Ideas", kind: "note", raw: "# Ideas\n\nTexto [[Nada]]\n", html: "", frontmatter: {}, modified: 1, bookmarked: false };
const ANSWERS: Record<string, unknown> = {
  note_settings: { daily_folder: "Diario", templates_folder: "Plantillas", daily_template: "", templates: [] },
  read_note: NOTE, note_index: [{ path: NOTE.path, title: NOTE.title }], resolve_link: { path: null }, list_dir: [], bookmarks: [],
  mentions: { linked: [], unlinked: [] }, stats: { notes: 1 },
};
(window as unknown as { nv: unknown }).nv = { invoke: async (method: string) => { calls.push(method); return ANSWERS[method] ?? {}; } };

import { afterEach, beforeEach, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useApp } from "../store/app";
import { useSettingsDialog } from "../store/panelToggles";
import { FolderOpenMenu } from "./mentor/FolderOpenMenu";
import { CommandPalette } from "./notes/CommandPalette";
import { NotesModule } from "./notes/NotesModule";
import { QuickSwitcher } from "./notes/QuickSwitcher";
import { followWikilink } from "./notes/ReadView";
import { SettingsDialog } from "./settings/SettingsDialog";
import { IconRail, TopBar } from "./Shell";

let root: Root;
const withNotes = (notes_available: boolean) => act(async () => { useApp.setState({ info: { vault_name: "v", notes_available } as never }); });
const settle = () => act(async () => { await new Promise((ok) => setTimeout(ok, 30)); });
const mount = async (view: React.ReactNode) => { await act(async () => { root.render(view); }); await settle(); };
const text = () => document.body.textContent ?? "";

beforeEach(async () => {
  Element.prototype.scrollIntoView ??= () => undefined;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  useApp.setState({ openTabs: [], activeTabId: null, notes: {}, module: "home", side: null, inkDraft: null, toasts: [], switcherOpen: false, paletteOpen: false });
  await withNotes(true);
  calls.length = 0;
});
afterEach(async () => {
  await act(async () => { useSettingsDialog.getState().set(false); root.unmount(); });
  document.body.innerHTML = "";
});

it.each([
  ["its button in the left bar", <IconRail />, 'button[aria-label="Notas"]'],
  ["creating a note from the tabs", <TopBar />, 'button[aria-label="Nueva nota"]'],
  ["the explorer", <NotesModule />, 'button[aria-label="Grafo"]'],
  ["its settings", <SettingsDialog />, 'input[aria-label="Carpeta de las notas diarias"]'],
])("hides %s, and shows it again", async (_what, view, selector) => {
  await act(async () => { useSettingsDialog.getState().show("general"); });
  await mount(view);
  await expect.poll(() => document.querySelector(selector)).not.toBeNull();
  await withNotes(false);
  await settle();
  expect(document.querySelector(selector)).toBeNull();
  await withNotes(true);
  await expect.poll(() => document.querySelector(selector)).not.toBeNull();
});

it("shows the note another module opens, without its section around", async () => {
  await withNotes(false);
  await mount(<NotesModule />);
  await act(async () => { await useApp.getState().openNote(NOTE.path); });
  await settle();
  expect(useApp.getState()).toMatchObject({ module: "notas", active: NOTE.path });
  await expect.poll(text).toContain("Ideas");
  expect(document.querySelector('[aria-label="Explorador colapsado"]')).toBeNull();
  expect(document.querySelector('button[title="Añadir marcador"]')).toBeNull();
  // Closing the last file leaves the person somewhere.
  await act(async () => { await useApp.getState().closeTab(`note:${NOTE.path}`); });
  expect(useApp.getState().module).toBe("home");
});

it("uninstalling it keeps the open notes and closes only its section", async () => {
  await act(async () => { useApp.getState().setModule("notas"); await useApp.getState().openNote(NOTE.path); });
  await act(async () => { useApp.getState().setOptionalModuleAvailable("notas", false); });
  expect(useApp.getState().openTabs.map((t) => t.tabId)).toEqual([`note:${NOTE.path}`]);
  expect(useApp.getState().active).toBe(NOTE.path);
  useApp.getState().setModule("notas");
  expect(useApp.getState().openTabs).toHaveLength(1);
});

it("a session saved with its tab opens without it", async () => {
  const { init, setModule } = useApp.getState();
  ANSWERS.app_info = { vault_name: "v", vault_path: "/v", theme: "dark", rendering: {}, notes_available: true };
  await act(init);
  act(() => { setModule("calendario"); setModule("notas"); });
  const reopen = async () => {
    act(() => { useApp.setState({ openTabs: [], activeTabId: null }); });
    await act(init);
    return useApp.getState().openTabs.map((t) => t.tabId);
  };
  expect(await reopen()).toContain("module:notas");
  (ANSWERS.app_info as { notes_available: boolean }).notes_available = false;
  expect(await reopen()).toEqual(["module:home", "module:calendario"]);
  expect(useApp.getState().module).toBe("calendario");
});

it("a folder opens in the explorer of the system", async () => {
  await withNotes(false);
  await act(async () => { useApp.getState().showFolder("A"); });
  expect(calls).toContain("reveal_path");
  expect(useApp.getState().module).toBe("home");
  await mount(<FolderOpenMenu dir="A" />);
  await act(async () => { document.querySelector<HTMLElement>('[data-testid="folder-open-toggle"]')!.click(); });
  expect(document.querySelector('[data-testid="folder-open-vault"]')).toBeNull();
  expect(document.querySelector('[data-testid="folder-open-windows"]')).not.toBeNull();
});

it("finds notes without offering to create them", async () => {
  await withNotes(false);
  await act(async () => { useApp.getState().setSwitcher(true); });
  await mount(<QuickSwitcher />);
  expect(text()).toContain("Ideas");
  expect(document.querySelector("input")!.placeholder).toBe("Busca una nota por nombre…");
  await act(async () => { await followWikilink("Nada"); });
  expect(useApp.getState().toasts.at(-1)?.text).toBe("No hay ninguna nota llamada «Nada».");
  expect(calls).not.toContain("create_note");
});

it("the palette keeps the commands of an open note", async () => {
  await act(async () => { await useApp.getState().openNote(NOTE.path); useApp.getState().setPalette(true); });
  await mount(<CommandPalette />);
  expect(text()).toContain("Nota diaria de hoy");
  await act(async () => { root.render(null); });
  await withNotes(false);
  await mount(<CommandPalette />);
  for (const gone of ["Nueva nota", "Nota diaria", "Ver etiquetas", "grafo", "explorador de notas", "marcador"]) expect(text()).not.toContain(gone);
  for (const kept of ["Abrir nota rápida", "Guardar", "Modo edición"]) expect(text()).toContain(kept);
});
