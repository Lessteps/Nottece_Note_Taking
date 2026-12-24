// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const theme = vi.hoisted(() => ({ now: "light" }));
const ready = vi.hoisted(() => vi.fn(async (_url: string) => ({})));
vi.mock("./bridge", () => ({
  api: { appInfo: async () => ({ theme: theme.now }), getRendering: async () => ({ mode: "auto", angle: "default", liteEffects: true, reduceMotion: true }), setTheme: async () => ({}), setUnsaved: async () => ({}), browserReady: ready },
}));
import { useApp } from "../store/app";
import { useSettingsDialog } from "../store/panelToggles";
import { useWebPages } from "../store/webPages";
import { useAssistantChoice } from "../store/assistantChoice";
import { useNavState } from "../store/navState";
import { keepAssistant, openPlace, saveOpenNotes, showBrowser, showSavedSettings } from "./chatPlaces";

const openNote = vi.fn(async () => undefined);
beforeEach(() => {
  openNote.mockClear();
  useApp.setState({ openTabs: [], activeTabId: null, openNote, info: { finance_available: false } as never });
  useWebPages.setState({ pages: [], activeId: null, open: false });
  useSettingsDialog.setState({ open: false, section: "general" });
});

describe("where a card takes", () => {
  it("each kind of place", async () => {
    await openPlace({ screen: "calendario" });
    expect(useApp.getState().openTabs).toEqual([expect.objectContaining({ kind: "module", id: "calendario" })]);
    await openPlace({ settings: "appearance" });
    expect(useSettingsDialog.getState()).toMatchObject({ open: true, section: "appearance" });
    await openPlace({ note: "A/B.md" });
    expect(openNote).toHaveBeenCalledWith("A/B.md");
    await openPlace({ url: "https://x.com/" });
    expect(useWebPages.getState().pages.map((p) => p.url)).toEqual(["https://x.com/"]);
  });
  it("waits for the page, in front of the person and with the same assistant", async () => {
    useNavState.getState().set("web.tab", "bookmarks");
    ready.mockRejectedValueOnce(new Error("sin red"));
    const going = openPlace({ url: "https://x.com/" });
    keepAssistant("finanzas");
    await going;
    expect(ready).toHaveBeenLastCalledWith("https://x.com/");
    expect(useNavState.getState().values["web.tab"]).toBe("browser");
    expect(useAssistantChoice.getState().picked).toBe("finanzas");
    useNavState.getState().set("web.tab", "history");
    showBrowser();
    expect(useNavState.getState().values["web.tab"]).toBe("browser");
  });
  it("not to what is not there, nor to an address that is not a page", async () => {
    await expect(openPlace({ screen: "finanzas" })).rejects.toThrow(/instalado/);
    await openPlace({ screen: "constructor" });
    await openPlace({ settings: "toString" });
    await expect(openPlace({ url: "javascript:alert(1)" })).rejects.toThrow();
    expect(useApp.getState().openTabs).toEqual([]);
    expect(useSettingsDialog.getState().open).toBe(false);
    expect(useWebPages.getState().pages).toEqual([]);
  });
  it("a page needs the browser", async () => {
    useApp.setState({ info: { web_available: false } as never });
    await expect(openPlace({ url: "https://x.com/" })).rejects.toThrow(/Tienda/);
    expect(useApp.getState().openTabs).toEqual([]);
    expect(useWebPages.getState()).toMatchObject({ pages: [], open: false });
  });
  it("saves what is being written before the chat touches it", async () => {
    const save = vi.fn(async (_path: string) => undefined);
    useApp.setState({ save, notes: { "a.md": { dirty: true }, "b.md": { dirty: false }, "c.md": { dirty: true, conflict: true } } as never });
    await saveOpenNotes();
    expect(save.mock.calls.map(([p]) => p)).toEqual(["a.md"]);
  });
  it("shows the settings that were saved", async () => {
    await showSavedSettings();
    expect(useApp.getState().theme).toBe("light");
    expect(document.documentElement.dataset).toMatchObject({ theme: "light", perf: "lite", motion: "reduced" });
  });
});
