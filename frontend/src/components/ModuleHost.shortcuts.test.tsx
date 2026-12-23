// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockSetView = vi.fn();
const mockSetDay = vi.fn();
const mockStep = vi.fn();
const mockLoad = vi.fn().mockResolvedValue(undefined);
const STABLE_CAL_STATE = {
  view: "semana" as const,
  day: "2026-12-17",
  setView: mockSetView,
  setDay: mockSetDay,
  step: mockStep,
  load: mockLoad,
  filters: { event: true, task: true, habit: true, review: true, routine: true },
  setFilter: vi.fn(),
  openCreate: vi.fn(),
  setRoutinesOpen: vi.fn(),
  editor: null,
  zoom: "1h",
  setZoom: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
};

vi.mock("../store/calendar", () => ({
  useCalendar: (sel: (s: typeof STABLE_CAL_STATE) => unknown) => sel(STABLE_CAL_STATE),
}));

const STABLE_PLAYER_STATE = {
  media: null,
  setMedia: vi.fn(),
  addSnippet: vi.fn(),
};
vi.mock("../store/player", () => ({
  usePlayer: (sel: (s: typeof STABLE_PLAYER_STATE) => unknown) => sel(STABLE_PLAYER_STATE),
}));

const STABLE_APP_STATE = {
  toast: vi.fn(),
  setModule: vi.fn(),
  openNote: vi.fn(),
  vault: "C:/v",
};
vi.mock("../store/app", () => ({
  useApp: Object.assign((sel: (s: typeof STABLE_APP_STATE) => unknown) => sel(STABLE_APP_STATE), { subscribe: () => () => undefined }),
}));

vi.mock("../store/navState", () => ({
  usePersistedNav: (_k: string, initial: string) => [initial, vi.fn()] as const,
}));

vi.mock("../lib/bridge", () => ({
  api: {
    homeOverview: vi.fn().mockResolvedValue({ today: "2026-12-17" }),
    habitsStats: vi.fn().mockResolvedValue(null),
    habitsRange: vi.fn().mockResolvedValue([]),
    calRange: vi.fn().mockResolvedValue({}),
    exerciseOverview: vi.fn().mockResolvedValue(null),
    nutritionSummary: vi.fn().mockResolvedValue(null),
    financeSummary: vi.fn().mockResolvedValue(null),
    goalsList: vi.fn().mockResolvedValue([]),
    projectsList: vi.fn().mockResolvedValue([]),
    tasksList: vi.fn().mockResolvedValue([]),
    notesSearch: vi.fn().mockResolvedValue([]),
    englishSources: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("./calendar/AgendaView", () => ({ AgendaView: () => null }));
vi.mock("./calendar/EventEditor", () => ({ EventEditor: () => null }));
vi.mock("./calendar/IntegratedBlockModal", () => ({ IntegratedBlockModal: () => null }));
vi.mock("./calendar/MiniMonth", () => ({ MiniMonth: () => null }));
vi.mock("./calendar/MonthView", () => ({ MonthView: () => null }));
vi.mock("./calendar/RoutinesDialog", () => ({ RoutinesDialog: () => null }));
vi.mock("./calendar/TimeGrid", () => ({
  TimeGrid: () => null,
  weekDays: () => ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"],
  ZOOM_CONFIG: { "1h": { label: "1h" } },
}));
vi.mock("./ModuleSidebar", () => ({ ModuleSidebar: () => null }));

import { ModuleVisible } from "./ModuleHost";
import { CalendarModule } from "./calendar/CalendarModule";
import { EnglishPlayer } from "./english/EnglishPlayer";
import { HomeModule } from "./home/HomeModule";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  mockSetView.mockClear();
  mockSetDay.mockClear();
  mockStep.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("ModuleHost hidden module shortcut isolation", () => {
  it("CalendarModule does not handle global shortcuts while hidden", () => {
    act(() => {
      root.render(
        <ModuleVisible.Provider value={false}>
          <CalendarModule />
        </ModuleVisible.Provider>,
      );
    });

    const ev = new KeyboardEvent("keydown", { key: "d", bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(mockSetView).not.toHaveBeenCalled();
  });

  it("HomeModule does not hijack Ctrl+K while hidden", () => {
    act(() => {
      root.render(
        <ModuleVisible.Provider value={false}>
          <HomeModule />
        </ModuleVisible.Provider>,
      );
    });

    const ev = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });

  it("EnglishPlayer does not hijack keys while hidden, nor inside .cm-editor or [contenteditable=true]", () => {
    act(() => {
      root.render(
        <ModuleVisible.Provider value={false}>
          <EnglishPlayer />
        </ModuleVisible.Provider>,
      );
    });

    const hiddenEv = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    window.dispatchEvent(hiddenEv);
    expect(hiddenEv.defaultPrevented).toBe(false);

    // When visible, typing inside CodeMirror (.cm-editor) or contenteditable must NOT be hijacked
    const cm = document.createElement("div");
    cm.className = "cm-editor";
    const cmInner = document.createElement("div");
    cm.appendChild(cmInner);
    document.body.appendChild(cm);

    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.appendChild(editable);

    try {
      act(() => {
        root.render(
          <ModuleVisible.Provider value={true}>
            <EnglishPlayer />
          </ModuleVisible.Provider>,
        );
      });

      const cmEv = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
      cmInner.dispatchEvent(cmEv);
      expect(cmEv.defaultPrevented).toBe(false);

      const edEv = new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true });
      editable.dispatchEvent(edEv);
      expect(edEv.defaultPrevented).toBe(false);
    } finally {
      cm.remove();
      editable.remove();
    }
  });
});
