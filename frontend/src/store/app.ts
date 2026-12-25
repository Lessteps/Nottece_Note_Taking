// App state. One store, plain actions; components read slices of it.

import { create } from "zustand";
import { confirmAction } from "../components/ui";
import { api } from "../lib/bridge";
import { officialPlace, type OfficialModuleId } from "../lib/moduleCatalog";
import type { AppInfo, Frontmatter, NoteData, RenderingSettings } from "../lib/types";

export type ModuleId =
  | "home" | "calendario" | "habits" | "ejercicio" | "alimentacion" | "proyectos"
  | "metas" | "finanzas" | "notas" | "tareas" | "web" | "player" | "mentor" | "tienda";

export function isModuleAvailable(id: ModuleId | OfficialModuleId, info: AppInfo | null): boolean {
  if (id === "ejercicio") return info?.exercise_available !== false;
  if (id === "finanzas") return info?.finance_available !== false;
  if (id === "alimentacion") return info?.nutrition_available !== false;
  if (id === "proyectos") return info?.projects_available !== false;
  if (id === "metas") return info?.goals_available !== false;
  if (id === "habits") return info?.habits_available !== false;
  if (id === "tareas") return info?.tasks_available !== false;
  if (id === "notas") return info?.notes_available !== false;
  if (id === "mentor") return info?.mentor_available !== false;
  if (id === "player") return info?.player_available !== false;
  if (id === "web") return info?.web_available !== false;
  // The only one that is off until the app says it is there: a button that cannot work must not show up.
  if (id === "dictado") return info?.dictation_available === true;
  return true;
}

export type ViewMode = "read" | "edit" | "split";
export type ExplorerTab = "files" | "search" | "bookmarks" | "tags" | "graph";

// ── Unified tab model ───────────────────────────────────────────────────────

export type AppTab =
  | { kind: "module"; id: ModuleId; tabId: string }
  | { kind: "note"; path: string; tabId: string }
  | { kind: "canvas"; path: string; tabId: string }
  | { kind: "web"; tabId: string };

/** A tab as callers open it: `openTab` derives the id from the target. */
export type TabSpec =
  | { kind: "module"; id: ModuleId }
  | { kind: "note"; path: string }
  | { kind: "canvas"; path: string }
  | { kind: "web" };


/** Stable id for a module tab (one per module). */
function moduleTabId(id: ModuleId): string { return `module:${id}`; }

const PINNED_KEY = "nv.pinnedTabs";

/** Pinned tabs are remembered **per vault**: the same tab id (`note:1.1 …`)
 *  points at a different file in another vault, so a single global list would
 *  pin unrelated tabs when the vault changes. */
export function pinnedStorageKey(vault: string | null | undefined): string {
  return vault ? `${PINNED_KEY}:${vault}` : PINNED_KEY;
}

/** Pinned tab ids remembered for `vault` (empty set when nothing was pinned). */
export function loadPinnedIds(vault: string | null | undefined): Set<string> {
  try {
    const raw = localStorage.getItem(pinnedStorageKey(vault));
    return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
  } catch { return new Set(); }
}

const SESSION_TABS_KEY = "nv.sessionTabs";

interface PersistedSessionTabs {
  openTabs: AppTab[];
  activeTabId: string | null;
}

function sessionTabsKey(vault: string | null | undefined): string {
  return `${SESSION_TABS_KEY}:${vault || "default"}`;
}

function loadSessionTabs(vault: string | null | undefined): PersistedSessionTabs | null {
  try {
    const raw = localStorage.getItem(sessionTabsKey(vault));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedSessionTabs;
    if (!Array.isArray(parsed?.openTabs) || parsed.openTabs.length === 0) return null;
    const valid = parsed.openTabs.filter(
      (t) =>
        t &&
        typeof t === "object" &&
        typeof t.tabId === "string" &&
        (t.kind === "module" || t.kind === "note" || t.kind === "canvas"),
    );
    if (valid.length === 0) return null;
    const activeTabId =
      parsed.activeTabId && valid.some((t) => t.tabId === parsed.activeTabId)
        ? parsed.activeTabId
        : valid[valid.length - 1]!.tabId;
    return { openTabs: valid, activeTabId };
  } catch {
    return null;
  }
}

function saveSessionTabs(vault: string | null | undefined, openTabs: AppTab[], activeTabId: string | null): void {
  if (!vault || openTabs.length === 0) return;
  try {
    localStorage.setItem(sessionTabsKey(vault), JSON.stringify({ openTabs, activeTabId }));
  } catch {
    // ignore storage quota errors
  }
}

function savePinned(vault: string | null | undefined, ids: Set<string>) {
  try { localStorage.setItem(pinnedStorageKey(vault), JSON.stringify([...ids])); } catch {}
}

// ── Note / open‑note model ──────────────────────────────────────────────────

export interface OpenNote {
  path: string;
  title: string;
  kind: "note" | "code";
  raw: string;
  frontmatter: Frontmatter;
  /** The YAML text `frontmatter` was parsed from. */
  fmText: string;
  modified: number;
  bookmarked: boolean;
  dirty: boolean;
  saving: boolean;
  conflict: boolean;
  /** "\r\n" or "\n": the editor writes back the file's own line endings. */
  eol: "\r\n" | "\n";
  /** Line to reveal once the note is shown (search hits, backlinks). */
  revealLine?: number;
}

export interface Toast {
  id: number;
  kind: "error" | "info";
  text: string;
}

// An empty block (`---` straight followed by `---`) has no newline between the two fences, so it is
// its own first alternative; otherwise the content runs to the first `---` line.
const FRONTMATTER = /^---\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))/;

/** The markdown after the YAML block (same split as the Python side). */
export function bodyOf(raw: string): string {
  const m = FRONTMATTER.exec(raw);
  return m ? raw.slice(m[0].length) : raw;
}

function frontmatterText(raw: string): string {
  return FRONTMATTER.exec(raw)?.[1] ?? "";
}

/** Note data from the bridge → the shape the views render. */
export function toOpenNote(d: NoteData, revealLine?: number): OpenNote {
  return fromData(d, revealLine);
}

function fromData(d: NoteData, revealLine?: number): OpenNote {
  return {
    path: d.path,
    title: d.title,
    kind: d.kind,
    raw: d.raw,
    frontmatter: d.frontmatter,
    fmText: frontmatterText(d.raw),
    modified: d.modified,
    bookmarked: d.bookmarked,
    dirty: false,
    saving: false,
    conflict: false,
    eol: d.raw.includes("\r\n") ? "\r\n" : "\n",
    revealLine,
  };
}

interface State {
  info: AppInfo | null;
  theme: "dark" | "light";
  /** Identity of the open vault (`vault_path`): pinned tabs are stored per vault. */
  vault: string;
  /** Legacy: the module currently shown — kept for backward compat but driven by active tab. */
  module: ModuleId;
  mode: ViewMode;
  explorerTab: ExplorerTab;
  explorerOpen: boolean;
  /** Panel izquierdo de funcionalidades (el rail de módulos). Independiente del explorador de notas (`explorerOpen`). */
  railOpen: boolean;
  rightPanelOpen: boolean;
  inspectorOpen: boolean;
  /** El esquema muscular ocupando el panel derecho. Solo tiene sentido en Ejercicio. */
  muscleOpen: boolean;

  // ── Unified tab strip ──────────────────────────────────────────────
  openTabs: AppTab[];
  activeTabId: string | null;
  pinnedTabIds: Set<string>;
  /**
   * The one reusable "preview" tab (italic title): what explorer clicks, links and
   * Mentor actions open. The next navigation replaces it; editing it, double-clicking
   * it or opening it explicitly in a new tab makes it permanent. Not persisted.
   */
  previewTabId: string | null;

  // ── Note state (notes open in note/canvas tabs) ────────────────────
  /** Note data keyed by vault-relative path. */
  notes: Record<string, OpenNote>;
  /** Bumped whenever the file tree must be re-read. */
  treeVersion: number;
  /** Bumped when bookmarks change. */
  bookmarkVersion: number;
  switcherOpen: boolean;
  paletteOpen: boolean;
  /** A second note shown to the right of the active one (split view). */
  side: string | null;
  /** The drawing pad while it has no file yet (folder = where the file will go once created). */
  inkDraft: { folder: string } | null;
  setInkDraft: (draft: { folder: string } | null) => void;
  /**
   * El modulo que ocupa el panel derecho. Las notas y los canvas usan `side`
   * (su panel ya sabe pintarlos); el resto de funcionalidades viven aqui.
   */
  sideModule: ModuleId | null;
  cursor: { line: number; col: number } | null;
  toasts: Toast[];

  init: () => Promise<void>;
  setOptionalModuleAvailable: (id: OfficialModuleId, available: boolean) => void;
  // Module-level launcher: focuses or creates a module tab.
  setModule: (m: ModuleId) => void;
  setMode: (m: ViewMode) => void;
  setExplorerTab: (t: ExplorerTab) => void;
  toggleExplorer: () => void;
  toggleRail: () => void;
  toggleRightPanel: () => void;
  toggleInspector: () => void;
  setMuscleOpen: (open: boolean) => void;
  toggleTheme: () => void;
  setTheme: (theme: "dark" | "light") => void;
  setSwitcher: (open: boolean) => void;
  setPalette: (open: boolean) => void;
  openSide: (path: string | null) => Promise<void>;
  setSideModule: (module: ModuleId | null) => void;
  /**
   * Soltar una pestaña sobre otra: la de `draggedId` pasa al panel dividido.
   * A la derecha el destino se queda como nota principal; a la izquierda se
   * intercambian, que es lo que espera quien arrastra hacia ese lado.
   */
  splitTab: (draggedId: string, targetId: string | null, side: "left" | "right") => void;
  setCursor: (c: { line: number; col: number } | null) => void;

  // ── Tab actions ────────────────────────────────────────────────────
  /** Opens a tab (or focuses it if already open) without closing already-open tabs. */
  openTab: (tab: TabSpec, opts?: { preview?: boolean; focusIfTabId?: string | null }) => void;
  closeTab: (tabId: string) => Promise<void>;
  setActiveTab: (tabId: string) => void;
  /** Makes a tab permanent (kept for back-compat; all opened tabs stay open). */
  keepTab: (tabId: string) => void;
  pinTab: (tabId: string) => void;
  unpinTab: (tabId: string) => void;

  // ── Note actions ───────────────────────────────────────────────────
  /** Opens a note in its own tab (or focuses it if already open) without closing other tabs. */
  openNote: (path: string, opts?: { line?: number; pin?: boolean; focusIfTabId?: string | null }) => Promise<void>;
  /** Close a note tab by note path (legacy alias used by EditorArea). */
  closeNoteTab: (path: string) => Promise<void>;
  setActive: (path: string) => void;
  editRaw: (path: string, raw: string) => void;
  save: (path: string, opts?: { force?: boolean }) => Promise<void>;
  reload: (path: string) => Promise<void>;
  toggleBookmark: (path: string) => Promise<void>;
  pathRenamed: (from: string, to: string) => void;
  pathDeleted: (path: string) => void;
  refreshTree: () => void;
  clearReveal: (path: string) => void;
  /** Carpeta que el explorador de notas debe abrir y resaltar (la pone «Ver en NoteVault»; el árbol la consume). */
  revealFolder: { path: string; n: number } | null;
  showFolder: (path: string) => void;

  toast: (kind: Toast["kind"], text: string) => void;
  dismiss: (id: number) => void;

  // ── Derived from the tab list (refreshed on every update) ──────────
  /** Active note path (from the active note/canvas tab). */
  active: string | null;
  /** Back-compat: note path → tab list. */
  tabs: string[];
}

/** Views that show files outside the note tabs (the canvas) follow these. */
export const pathEvents = {
  opened: new Set<(path: string) => void>(),
  renamed: new Set<(from: string, to: string) => void>(),
  deleted: new Set<(path: string) => void>(),
};

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

// Notes this app just wrote. The file watcher reports our own saves too, and
// reloading them re-reads the file and rebuilds the editor for nothing.
const recentWrites = new Map<string, number>();
const WRITE_ECHO_MS = 2500;

/** True when the change the watcher is reporting is probably our own save. */
export function wasJustWritten(path: string): boolean {
  const at = recentWrites.get(path);
  return at !== undefined && Date.now() - at < WRITE_ECHO_MS;
}
const AUTOSAVE_MS = 1200;
let toastSeq = 0;

function applyTheme(theme: "dark" | "light") {
  document.documentElement.dataset.theme = theme;
}

export function applyRenderingSettings(r: Partial<RenderingSettings>) {
  if (typeof document === "undefined") return;
  if (r.liteEffects) {
    document.documentElement.dataset.perf = "lite";
  } else {
    delete document.documentElement.dataset.perf;
  }
  if (r.reduceMotion) {
    document.documentElement.dataset.motion = "reduced";
  } else {
    delete document.documentElement.dataset.motion;
  }
}

export const applyRendering = applyRenderingSettings;

// ── Helpers ─────────────────────────────────────────────────────────────────


/** Returns the module id that drives the active view for a given tab. */
function tabModuleId(tab: AppTab): ModuleId {
  if (tab.kind === "module") return tab.id;
  if (tab.kind === "note" || tab.kind === "canvas") return "notas";
  return "web";
}

/** Pick the tab to activate after closing `closedId`. */
function pickNext(tabs: AppTab[], closedId: string, currentId: string | null): string | null {
  if (currentId !== closedId) return currentId;
  const idx = tabs.findIndex((t) => t.tabId === closedId);
  const remaining = tabs.filter((t) => t.tabId !== closedId);
  if (!remaining.length) return null;
  return remaining[Math.min(idx, remaining.length - 1)]!.tabId;
}

/**
 * Pick the tab to activate when `closedId` is gone for good (file deleted).
 *
 * Never the first tab of the strip: the neighbour you were looking at wins —
 * same functionality first, then any note or canvas, then anything left. Deleting
 * a note that had a map open next to it keeps you on the map instead of throwing
 * you back to Vista General.
 */
function pickSurvivor(before: AppTab[], remaining: AppTab[], closedId: string): string | null {
  if (!remaining.length) return null;
  const idx = before.findIndex((t) => t.tabId === closedId);
  const closed = idx >= 0 ? before[idx]! : null;
  const closedModule = closed ? tabModuleId(closed) : null;
  const rank = (tab: AppTab, at: number) => {
    const sameModule = closedModule !== null && tabModuleId(tab) === closedModule ? 0 : 1;
    const isFile = tab.kind === "note" || tab.kind === "canvas" ? 0 : 1;
    return sameModule * 10 + isFile * 5 + (at === -1 ? 0 : 0);
  };
  const positions = remaining.map((tab) => ({ tab, at: before.findIndex((t) => t.tabId === tab.tabId) }));
  const distance = (at: number) => (idx < 0 ? at : Math.abs(at - idx));
  positions.sort((a, b) => {
    const ra = rank(a.tab, a.at);
    const rb = rank(b.tab, b.at);
    if (ra !== rb) return ra - rb;
    const da = distance(a.at);
    const db = distance(b.at);
    if (da !== db) return da - db;
    return a.at - b.at;
  });
  return positions[0]!.tab.tabId;
}

/**
 * Places `tab` in the strip without closing or replacing already-open tabs.
 * If `tab` is already open, it stays in place and is simply focused by the caller.
 */
function placeTab(
  st: Pick<State, "openTabs" | "previewTabId" | "pinnedTabIds" | "notes" | "side">,
  tab: AppTab,
): Pick<State, "openTabs" | "previewTabId" | "notes" | "side"> {
  const { openTabs, previewTabId } = st;
  if (openTabs.some((t) => t.tabId === tab.tabId)) {
    return {
      openTabs,
      previewTabId: previewTabId === tab.tabId ? null : previewTabId,
      notes: st.notes,
      side: st.side,
    };
  }
  return { openTabs: [...openTabs, tab], previewTabId, notes: st.notes, side: st.side };
}

/** A state update: a partial state, or a function of the current state. */
type Patch = Partial<State> | ((state: State) => State | Partial<State>);

/** The note/canvas shown by the active tab (null for module/web tabs). */
function activePathOf(s: Pick<State, "openTabs" | "activeTabId">): string | null {
  if (!s.activeTabId) return null;
  const t = s.openTabs.find((x) => x.tabId === s.activeTabId);
  if (!t || (t.kind !== "note" && t.kind !== "canvas")) return null;
  return t.path;
}

/** Back-compat: every open note/canvas path, in tab order. */
function noteTabPaths(s: Pick<State, "openTabs">): string[] {
  return s.openTabs
    .filter((t) => t.kind === "note" || t.kind === "canvas")
    .map((t) => (t as { path: string }).path);
}

export const useApp = create<State>((setState, get) => {
  // `active`, `tabs` and `module` are derived from the tab list. They are real
  // fields and not getters because zustand copies the state on every update
  // (Object.assign), which turns an accessor into a frozen value — a getter would
  // keep reporting whatever it returned during the first update. So every update
  // re-derives them here, which also keeps `module` (the view App renders) from
  // ever disagreeing with the active tab: a note/canvas tab always shows Notes.
  const set = (patch: Patch): void => {
    setState((prev) => {
      const partial = typeof patch === "function" ? patch(prev) : patch;
      const next = { ...prev, ...partial };
      const tab = next.openTabs.find((t) => t.tabId === next.activeTabId);
      const nextActive = activePathOf(next);
      const nextTabs = noteTabPaths(next);
      const sameTabs =
        nextTabs.length === prev.tabs.length &&
        nextTabs.every((p, i) => p === prev.tabs[i]);
      if (
        next.vault &&
        next.openTabs.length > 0 &&
        (next.openTabs !== prev.openTabs || next.activeTabId !== prev.activeTabId)
      ) {
        saveSessionTabs(next.vault, next.openTabs, next.activeTabId);
      }
      return {
        ...partial,
        active: nextActive,
        tabs: sameTabs ? prev.tabs : nextTabs,
        // Without the Notes module its screen only shows files: with none open there is nothing in it.
        module: tab ? tabModuleId(tab) : next.module === "notas" && !isModuleAvailable("notas", next.info) ? "home" : next.module,
      };
    });
  };

  return {
  info: null,
  theme: "dark",
  vault: "",
  module: "home",
  mode: "read",
  explorerTab: "files",
  explorerOpen: true,
  railOpen: true,
  rightPanelOpen: true,
  revealFolder: null,
  inspectorOpen: true,
  muscleOpen: false,
  openTabs: [],
  activeTabId: null,
  pinnedTabIds: new Set<string>(),
  previewTabId: null,
  notes: {},
  treeVersion: 0,
  bookmarkVersion: 0,
  switcherOpen: false,
  paletteOpen: false,
  side: null,
  inkDraft: null,
  sideModule: null,
  cursor: null,
  toasts: [],

  // Derived from openTabs / activeTabId by `set` above.
  active: null,
  tabs: [],

  init: async () => {
    try {
      const info = await api.appInfo();
      applyTheme(info.theme);
      if (info.rendering) {
        applyRenderingSettings(info.rendering);
      } else {
        const r = await api.getRendering().catch(() => null);
        if (r) applyRenderingSettings(r);
      }
      const vaultKey = info.vault_path || info.vault_name;
      const pinned = loadPinnedIds(vaultKey);
      set({ info, theme: info.theme, vault: vaultKey, pinnedTabIds: pinned });
      // Restore the user's previous tabs & active position (e.g. after Ctrl+R reload),
      // falling back to the "home" module tab when no saved session exists.
      if (get().openTabs.length === 0) {
        const saved = loadSessionTabs(vaultKey);
        if (saved && saved.openTabs.length > 0) {
          const moduleTabs = saved.openTabs.filter((t) => t.kind === "module" && (t.id !== "notas" || isModuleAvailable("notas", info)));
          const fileTabs = saved.openTabs.filter((t): t is Extract<AppTab, { path: string }> => t.kind === "note" || t.kind === "canvas");
          if (moduleTabs.length > 0) {
            const activeModuleTab = moduleTabs.find((t) => t.tabId === saved.activeTabId);
            set({
              openTabs: moduleTabs,
              activeTabId: activeModuleTab ? activeModuleTab.tabId : moduleTabs[moduleTabs.length - 1]!.tabId,
            });
          }
          for (const ft of fileTabs) {
            if (ft.kind === "canvas") {
              get().openTab({ kind: "canvas", path: ft.path });
              get().keepTab(`canvas:${ft.path}`);
            } else {
              await get().openNote(ft.path, { pin: true }).catch(() => {});
            }
          }
          if (saved.activeTabId && get().openTabs.some((t) => t.tabId === saved.activeTabId)) {
            set({ activeTabId: saved.activeTabId });
          }
        }
        if (get().openTabs.length === 0) {
          get().setModule("home");
        }
      }
    } catch (e) {
      get().toast("error", (e as Error).message);
    }
  },

  // ── Module launcher: focuses or creates a module tab ────────────────
  setOptionalModuleAvailable: (id, available) => {
    const { info, openTabs, activeTabId, sideModule } = get();
    if (!info) return;
    const place = officialPlace(id);
    const tabId = place && moduleTabId(place);
    const flag = {
      ejercicio: "exercise_available", finanzas: "finance_available",
      alimentacion: "nutrition_available", proyectos: "projects_available",
      metas: "goals_available", habits: "habits_available", tareas: "tasks_available", notas: "notes_available", mentor: "mentor_available", player: "player_available",
      web: "web_available", dictado: "dictation_available",
    }[id];
    if (available) {
      set({ info: { ...info, [flag]: true } });
      return;
    }
    set({
      info: { ...info, [flag]: false },
      openTabs: openTabs.filter((tab) => tab.tabId !== tabId),
      sideModule: sideModule === id ? null : sideModule,
    });
    if (tabId && activeTabId === tabId) get().setModule("home");
  },

  setModule: (m) => {
    if (!isModuleAvailable(m, get().info)) return;
    const id = moduleTabId(m);
    const { openTabs } = get();
    const existing = openTabs.find((t) => t.tabId === id);
    if (existing) {
      set({ activeTabId: id, module: m });
      return;
    }
    const tab: AppTab = { kind: "module", id: m, tabId: id };
    set({ openTabs: [...openTabs, tab], activeTabId: id, module: m });
  },

  setMode: (mode) => set({ mode }),
  setExplorerTab: (explorerTab) => set({ explorerTab, explorerOpen: true }),
  showFolder: (path) => {
    if (!isModuleAvailable("notas", get().info)) {
      // The explorer of the app comes with Notes.
      api.revealPath(path).catch((e: Error) => get().toast("error", e.message));
      return;
    }
    get().setModule("notas");
    set((st) => ({ explorerTab: "files", explorerOpen: true, revealFolder: { path, n: (st.revealFolder?.n ?? 0) + 1 } }));
  },
  toggleExplorer: () => set((s) => ({ explorerOpen: !s.explorerOpen })),
  toggleRail: () => set((s) => ({ railOpen: !s.railOpen })),
  toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
  toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
  setMuscleOpen: (muscleOpen) => set({ muscleOpen }),
  toggleTheme: () => {
    const theme = get().theme === "dark" ? "light" : "dark";
    applyTheme(theme);
    set({ theme });
    api.setTheme(theme).catch(() => undefined);
  },
  setTheme: (theme) => {
    if (get().theme === theme) return;
    applyTheme(theme);
    set({ theme });
    api.setTheme(theme).catch(() => undefined);
  },
  setSwitcher: (switcherOpen) => set({ switcherOpen, paletteOpen: false }),
  setPalette: (paletteOpen) => set({ paletteOpen, switcherOpen: false }),

  setSideModule: (module) => {
    set({ sideModule: module });
  },

  splitTab: (draggedId, targetId, side) => {
    const st = get();
    const dragged = st.openTabs.find((t) => t.tabId === draggedId);
    const found = targetId ? st.openTabs.find((t) => t.tabId === targetId) : undefined;
    if (!dragged || (found && dragged.tabId === found.tabId)) return;
    const isFile = (t: AppTab | undefined): t is Extract<AppTab, { path: string }> =>
      Boolean(t) && (t!.kind === "note" || t!.kind === "canvas");
    const keepTargetAsMain = side === "left" && isFile(found);
    const targetFile = isFile(found) ? found : null;

    if (isFile(dragged)) {
      // The notes module paints its right pane from `side`.
      set({ sideModule: null });
      if (keepTargetAsMain && targetFile) {
        set({ activeTabId: dragged.tabId, module: tabModuleId(dragged) });
        void get().openSide(targetFile.path);
      } else {
        void get().openSide(dragged.path);
      }
      return;
    }
    if (dragged.kind === "module" && dragged.id !== "notas") {
      // Anything that is not a note needs its own pane: the right column shows
      // the module itself, with the tab as its only header.
      set({ sideModule: dragged.id, side: null });
      return;
    }
    // A web page lives in its own rail; there is nothing to split.
  },

  setInkDraft: (inkDraft) => set(inkDraft ? { inkDraft, side: null, module: "notas" } : { inkDraft }),

  openSide: async (path) => {
    if (!path) {
      set({ side: null, inkDraft: null });
      return;
    }
    const st = get();
    if (!st.notes[path]) {
      try {
        const data = await api.readNote(path);
        const newTab: AppTab = { kind: "note", path, tabId: `note:${path}` };
        set((s2) => ({
          notes: { ...s2.notes, [path]: fromData(data) },
          openTabs: s2.openTabs.some((t) => t.tabId === newTab.tabId)
            ? s2.openTabs
            : [...s2.openTabs, newTab],
        }));
      } catch (e) {
        get().toast("error", (e as Error).message);
        return;
      }
    }
    const active = get().active;
    // A note shown in the split pane is one you are working with: keep its tab.
    set((st) => ({
      side: path, inkDraft: null, module: "notas",
      previewTabId: st.previewTabId === `note:${path}` ? null : st.previewTabId,
    }));
    if (!active || active === path) {
      // Activate a different note tab if possible
      const other = get().openTabs.find((t) => (t.kind === "note" || t.kind === "canvas") && t.tabId !== `note:${path}`);
      if (other) set({ activeTabId: other.tabId });
    }
  },

  setCursor: (cursor) => set({ cursor }),

  // ── Generic tab ops ──────────────────────────────────────────────────
  openTab: (tabSpec, opts) => {
    let newTab: AppTab;
    let id: string;
    const kind = tabSpec.kind;
    if (kind === "module") {
      const spec = tabSpec as { kind: "module"; id: ModuleId };
      if (!isModuleAvailable(spec.id, get().info)) return;
      id = moduleTabId(spec.id);
      newTab = { kind: "module", id: spec.id, tabId: id };
    } else if (kind === "note") {
      const spec = tabSpec as { kind: "note"; path: string };
      id = `note:${spec.path}`;
      newTab = { kind: "note", path: spec.path, tabId: id };
    } else if (kind === "canvas") {
      const spec = tabSpec as { kind: "canvas"; path: string };
      id = `canvas:${spec.path}`;
      newTab = { kind: "canvas", path: spec.path, tabId: id };
    } else {
      id = "web";
      newTab = { kind: "web", tabId: id };
    }
    const { openTabs } = get();
    const exists = openTabs.find((t) => t.tabId === id);
    const file = newTab.kind === "note" || newTab.kind === "canvas";
    const placed = placeTab(get(), newTab);
    const focus = opts?.focusIfTabId === undefined || get().activeTabId === opts.focusIfTabId;
    set({
      ...placed,
      ...(focus ? { activeTabId: id, module: tabModuleId(exists ?? newTab), ...(file ? { explorerOpen: true, explorerTab: "files" as const } : {}) } : {}),
    });
  },

  keepTab: (id) => {
    if (get().previewTabId === id) set({ previewTabId: null });
  },

  closeTab: async (tabIdToClose) => {
    const s = get();
    if (s.pinnedTabIds.has(tabIdToClose)) return; // pinned → cannot close
    const tab = s.openTabs.find((t) => t.tabId === tabIdToClose);
    if (!tab) return;
    // Save dirty note before closing
    if (tab.kind === "note" && !(await saveSettled(tab.path))) {
      const discard = await confirmAction(
        "Cambios sin guardar",
        `«${s.notes[tab.path]?.title ?? tab.path}» tiene cambios que no se pudieron guardar. Si cierras la pestaña, se pierden.`,
        "Cerrar sin guardar",
        true,
      );
      if (!discard) return;
    }
    const isWeb = tab.kind === "web" || (tab.kind === "module" && tab.id === "web");
    if (isWeb) {
      const remainingWeb = s.openTabs.some(
        (t) => t.tabId !== tabIdToClose && (t.kind === "web" || (t.kind === "module" && t.id === "web")),
      );
      if (!remainingWeb) {
        void api.browserDestroy().catch(() => undefined);
      }
    }
    // Saving may take time: respect the tab the user selected while it ran.
    const latest = get();
    if (!latest.openTabs.some((t) => t.tabId === tabIdToClose)) return;
    const nextId = pickNext(latest.openTabs, tabIdToClose, latest.activeTabId);
    const nextTab = nextId ? latest.openTabs.find((t) => t.tabId === nextId) : null;
    set((st) => {
      const newTabs = st.openTabs.filter((t) => t.tabId !== tabIdToClose);
      const newNotes = { ...st.notes };
      if (tab.kind === "note") delete newNotes[tab.path];
      return {
        openTabs: newTabs,
        notes: newNotes,
        activeTabId: nextId,
        previewTabId: st.previewTabId === tabIdToClose ? null : st.previewTabId,
        module: nextTab ? tabModuleId(nextTab) : st.module,
        side: tab.kind === "note" && st.side === tab.path ? null : st.side,
      };
    });
  },

  setActiveTab: (id) => {
    const tab = get().openTabs.find((t) => t.tabId === id);
    if (!tab) return;
    const file = tab.kind === "note" || tab.kind === "canvas";
    set({
      activeTabId: id,
      module: tabModuleId(tab),
      ...(file ? { explorerOpen: true, explorerTab: "files" } : {}),
    });
  },

  pinTab: (id) => {
    const pinned = new Set(get().pinnedTabIds);
    pinned.add(id);
    savePinned(get().vault, pinned);
    set({ pinnedTabIds: pinned, previewTabId: get().previewTabId === id ? null : get().previewTabId });
  },

  unpinTab: (id) => {
    const pinned = new Set(get().pinnedTabIds);
    pinned.delete(id);
    savePinned(get().vault, pinned);
    set({ pinnedTabIds: pinned });
  },

  // ── Note actions ─────────────────────────────────────────────────────
  openNote: async (path, opts) => {
    const s = get();
    // A late file read must not take focus away from a tab the user selected meanwhile.
    const origin = opts?.focusIfTabId === undefined ? s.activeTabId : opts.focusIfTabId;
    const noteTabId = `note:${path}`;
    const newTab: AppTab = { kind: "note", path, tabId: noteTabId };
    if (s.notes[path]) {
      set((st) => {
        const placed = placeTab(st, newTab);
        const notes = placed.notes[path] ? placed.notes : st.notes;
        const focus = st.activeTabId === origin;
        return {
          ...placed,
          ...(focus ? { activeTabId: noteTabId, module: "notas" as const, explorerOpen: true, explorerTab: "files" as const } : {}),
          side: focus && placed.side === path ? st.active : placed.side,
          notes: opts?.line !== undefined
            ? { ...notes, [path]: { ...notes[path]!, revealLine: opts.line } }
            : notes,
        };
      });
      return;
    }
    try {
      const data = await api.readNote(path);
      set((st) => {
        // The note may have been opened while the file was being read.
        const placed = placeTab(st, newTab);
        const focus = st.activeTabId === origin;
        return {
          ...placed,
          ...(focus ? { module: "notas" as const, explorerOpen: true, explorerTab: "files" as const, activeTabId: noteTabId } : {}),
          notes: { ...placed.notes, [path]: st.notes[path] ?? fromData(data, opts?.line) },
        };
      });
    } catch (e) {
      get().toast("error", (e as Error).message);
    }
  },

  /** Close note tab by path (legacy api used by Ctrl-W and old references). */
  closeNoteTab: async (path) => {
    return get().closeTab(`note:${path}`);
  },

  /** Legacy `setActive`: activates a note by path. */
  setActive: (path) => {
    const noteTabId = `note:${path}`;
    const st = get();
    const tab = st.openTabs.find((t) => t.tabId === noteTabId);
    if (tab) {
      set({ activeTabId: noteTabId, module: "notas", side: st.side === path ? st.active : st.side });
    }
  },

  editRaw: (path, raw) => {
    set((st) => {
      const n = st.notes[path];
      if (!n || n.raw === raw) return st;
      // Editing a note makes its preview tab permanent.
      return {
        notes: { ...st.notes, [path]: { ...n, raw, dirty: true } },
        previewTabId: st.previewTabId === `note:${path}` ? null : st.previewTabId,
      };
    });
    const prev = saveTimers.get(path);
    if (prev) clearTimeout(prev);
    saveTimers.set(path, setTimeout(() => void get().save(path), AUTOSAVE_MS));
  },

  save: async (path, opts) => {
    const t = saveTimers.get(path);
    if (t) {
      clearTimeout(t);
      saveTimers.delete(path);
    }
    const n = get().notes[path];
    if (!n || (!n.dirty && !opts?.force) || n.saving) return;
    const raw = n.raw;
    set((st) => ({ notes: { ...st.notes, [path]: { ...st.notes[path]!, saving: true } } }));
    try {
      const res = await api.writeNote(path, raw, opts?.force ? null : n.modified);
      set((st) => {
        const cur = st.notes[path];
        if (!cur) return st;
        if (res.conflict) {
          return { notes: { ...st.notes, [path]: { ...cur, saving: false, conflict: true } } };
        }
        recentWrites.set(path, Date.now());
        return {
          notes: {
            ...st.notes,
            [path]: {
              ...cur,
              saving: false,
              conflict: false,
              modified: res.modified,
              // Still dirty if the user kept typing while we were saving.
              dirty: cur.raw !== raw,
            },
          },
        };
      });
      // An autosave timer can expire while the previous write is still in flight.
      // If newer edits remain and no timer is active, schedule their own save.
      const latest = get().notes[path];
      if (!res.conflict && latest?.dirty && !saveTimers.has(path)) {
        saveTimers.set(path, setTimeout(() => void get().save(path), AUTOSAVE_MS));
      }
      // The YAML block changed: re-read it (Python parses it) so the
      // metadata card shows what was just saved.
      const savedFm = frontmatterText(raw);
      if (!res.conflict && savedFm !== n.fmText) {
        const fresh = await api.readNote(path).catch(() => null);
        if (fresh) {
          set((st) => {
            const cur = st.notes[path];
            return cur
              ? { notes: { ...st.notes, [path]: { ...cur, frontmatter: fresh.frontmatter, fmText: savedFm } } }
              : st;
          });
        }
      }
    } catch (e) {
      set((st) => {
        const cur = st.notes[path];
        return cur ? { notes: { ...st.notes, [path]: { ...cur, saving: false } } } : st;
      });
      get().toast("error", `No se pudo guardar: ${(e as Error).message}`);
    }
  },

  reload: async (path) => {
    try {
      const data = await api.readNote(path);
      const cur = get().notes[path];
      if (cur?.dirty) {
        set((st) => {
          if (!st.notes[path]) return st;
          return { notes: { ...st.notes, [path]: { ...st.notes[path]!, conflict: true } } };
        });
        return;
      }
      set((st) => {
        if (!st.notes[path]) return st;
        return { notes: { ...st.notes, [path]: fromData(data) } };
      });
    } catch (e) {
      get().toast("error", (e as Error).message);
    }
  },

  toggleBookmark: async (path) => {
    try {
      const { bookmarked } = await api.toggleBookmark(path);
      set((st) => {
        const n = st.notes[path];
        return {
          bookmarkVersion: st.bookmarkVersion + 1,
          notes: n ? { ...st.notes, [path]: { ...n, bookmarked } } : st.notes,
        };
      });
    } catch (e) {
      get().toast("error", (e as Error).message);
    }
  },

  /** A file or folder moved: re-key any open tab under it. */
  pathRenamed: (from, to) => {
    pathEvents.renamed.forEach((f) => f(from, to));
    const remap = (p: string) =>
      p === from ? to : p.startsWith(from + "/") ? to + p.slice(from.length) : p;
    const remappedWrites: Array<[string, number]> = [];
    for (const [p, ts] of recentWrites) {
      const np = remap(p);
      if (np !== p) {
        recentWrites.delete(p);
        remappedWrites.push([np, ts]);
      }
    }
    for (const [np, ts] of remappedWrites) recentWrites.set(np, ts);

    const pendingSaves: string[] = [];
    for (const [p, timer] of saveTimers) {
      const np = remap(p);
      if (np !== p) {
        clearTimeout(timer);
        saveTimers.delete(p);
        pendingSaves.push(np);
      }
    }

    set((st) => {
      const remapTabId = (tabId: string) => {
        if (tabId.startsWith("note:")) {
          const p = tabId.slice("note:".length);
          const np = remap(p);
          return np === p ? tabId : `note:${np}`;
        }
        if (tabId.startsWith("canvas:")) {
          const p = tabId.slice("canvas:".length);
          const np = remap(p);
          return np === p ? tabId : `canvas:${np}`;
        }
        return tabId;
      };
      const notes: Record<string, OpenNote> = {};
      for (const [p, n] of Object.entries(st.notes)) {
        const np = remap(p);
        notes[np] = np === p ? n : { ...n, path: np, title: np.split("/").pop()!.replace(/\.md$/, "") };
      }
      const openTabs = st.openTabs.map((t) => {
        if (t.kind === "note") {
          const np = remap(t.path);
          return np === t.path ? t : { ...t, path: np, tabId: `note:${np}` };
        }
        if (t.kind === "canvas") {
          const np = remap(t.path);
          return np === t.path ? t : { ...t, path: np, tabId: `canvas:${np}` };
        }
        return t;
      });
      // Remap the activeTabId: the renamed note keeps being the active one, and
      // renaming anything else leaves the active tab exactly where it was.
      // (Matching "any tab of the same kind" moved the user to the first note
      // of the strip whenever a different file was renamed.)
      const oldActive = st.openTabs.find((t) => t.tabId === st.activeTabId);
      const remappedActive =
        oldActive && (oldActive.kind === "note" || oldActive.kind === "canvas")
          ? remap(oldActive.path)
          : null;
      const activeTabId = remappedActive
        ? (openTabs.find(
            (t) =>
              (t.kind === "note" || t.kind === "canvas") &&
              (t as { path: string }).path === remappedActive,
          )?.tabId ?? st.activeTabId)
        : st.activeTabId;
      const pinnedTabIds = new Set([...st.pinnedTabIds].map(remapTabId));
      return {
        notes,
        openTabs,
        activeTabId,
        pinnedTabIds,
        previewTabId: st.previewTabId ? remapTabId(st.previewTabId) : null,
        side: st.side ? remap(st.side) : null,
        treeVersion: st.treeVersion + 1,
      };
    });
    for (const np of pendingSaves) {
      if (get().notes[np]?.dirty && !saveTimers.has(np)) {
        saveTimers.set(np, setTimeout(() => void get().save(np), AUTOSAVE_MS));
      }
    }
    savePinned(get().vault, get().pinnedTabIds);
  },

  pathDeleted: (path) => {
    pathEvents.deleted.forEach((f) => f(path));
    const gone = (p: string) => p === path || p.startsWith(path + "/");
    for (const [p, timer] of saveTimers) {
      if (gone(p)) {
        clearTimeout(timer);
        saveTimers.delete(p);
      }
    }
    for (const p of recentWrites.keys()) {
      if (gone(p)) recentWrites.delete(p);
    }
    set((st) => {
      const pinnedGone = (tabId: string) => {
        if (tabId.startsWith("note:")) return gone(tabId.slice("note:".length));
        if (tabId.startsWith("canvas:")) return gone(tabId.slice("canvas:".length));
        return false;
      };
      const openTabs = st.openTabs.filter((t) => {
        if (t.kind === "note" || t.kind === "canvas") return !gone(t.path);
        return true;
      });
      const notes = Object.fromEntries(Object.entries(st.notes).filter(([p]) => !gone(p)));
      const activeTabId = st.activeTabId
        ? openTabs.find((t) => t.tabId === st.activeTabId)
          ? st.activeTabId
          : pickSurvivor(st.openTabs, openTabs, st.activeTabId)
        : null;
      const activeTab = activeTabId ? openTabs.find((t) => t.tabId === activeTabId) : null;
      const pinnedTabIds = new Set([...st.pinnedTabIds].filter((id) => !pinnedGone(id)));
      return {
        openTabs,
        notes,
        activeTabId,
        pinnedTabIds,
        previewTabId: st.previewTabId && openTabs.some((t) => t.tabId === st.previewTabId) ? st.previewTabId : null,
        module: activeTab ? tabModuleId(activeTab) : st.module,
        side: st.side && gone(st.side) ? null : st.side,
        treeVersion: st.treeVersion + 1,
      };
    });
    savePinned(get().vault, get().pinnedTabIds);
  },

  refreshTree: () => set((st) => ({ treeVersion: st.treeVersion + 1 })),

  clearReveal: (path) =>
    set((st) => {
      const n = st.notes[path];
      return n && n.revealLine !== undefined
        ? { notes: { ...st.notes, [path]: { ...n, revealLine: undefined } } }
        : st;
    }),

  toast: (kind, text) => {
    const id = ++toastSeq;
    set((st) => ({ toasts: [...st.toasts, { id, kind, text }] }));
    setTimeout(() => get().dismiss(id), kind === "error" ? 7000 : 3500);
  },
  dismiss: (id) => set((st) => ({ toasts: st.toasts.filter((t) => t.id !== id) })),
  };
});

// Tell Python how many notes (and other pending edits) are unsaved, so
// closing the window can wait for them (run_web.py). Only sent when the
// number changes.
let reportedUnsaved = 0;
const pendingEdits = new Map<string, () => Promise<void>>();

function unsavedCount(): number {
  return Object.values(useApp.getState().notes).filter((x) => x.dirty || x.saving).length + pendingEdits.size;
}

function reportUnsaved() {
  const n = unsavedCount();
  if (n !== reportedUnsaved) {
    reportedUnsaved = n;
    api.setUnsaved(n).catch(() => undefined);
  }
}
useApp.subscribe(reportUnsaved);

/** A module with a debounced write registers it here until it is flushed. */
export function markPending(key: string, flush: () => Promise<void>) {
  pendingEdits.set(key, flush);
  reportUnsaved();
}

export function clearPending(key: string) {
  if (pendingEdits.delete(key)) reportUnsaved();
}

/** Resolves when no write of this note is in flight. */
function writeFinished(path: string): Promise<void> {
  return new Promise((resolve) => {
    const off = useApp.subscribe((st) => {
      if (st.notes[path]?.saving) return;
      off();
      resolve();
    });
  });
}

/** Saves a note, including what is typed during the write. False when it stays unsaved (conflict or failed write). */
async function saveSettled(path: string): Promise<boolean> {
  for (;;) {
    if (useApp.getState().notes[path]?.saving) await writeFinished(path);
    const before = useApp.getState().notes[path];
    if (!before?.dirty) return true;
    await useApp.getState().save(path);
    const after = useApp.getState().notes[path];
    if (after?.dirty && !after.saving && (after.conflict || after.raw === before.raw)) return false;
  }
}

/** Forgets every unsaved edit, so a reload into another vault does not write them there. */
export function discardUnsaved(): void {
  for (const timer of saveTimers.values()) clearTimeout(timer);
  saveTimers.clear();
  pendingEdits.clear();
  useApp.setState({ notes: {} });
}

/** Save everything before the window closes. Returns how many edits are still unsaved. */
export async function flushAll(): Promise<number> {
  const { notes } = useApp.getState();
  const others = [...pendingEdits.values()];
  await Promise.all([
    ...Object.values(notes).filter((n) => n.dirty || n.saving).map((n) => saveSettled(n.path)),
    ...others.map((f) => f().catch(() => undefined)),
  ]);
  return unsavedCount();
}
