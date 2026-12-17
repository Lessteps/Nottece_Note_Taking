// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

type ListenerCallback = (_ctx: unknown, md: string) => void;
let capturedMarkdownUpdated: ListenerCallback | null = null;
let editorBuildCount = 0;

vi.mock("@milkdown/react", async () => {
  const React = await import("react");
  return {
    MilkdownProvider: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
    Milkdown: () => React.createElement("div", { "data-testid": "milkdown-surface" }),
    useEditor: (factory: (root: HTMLElement) => unknown, deps: unknown[] = []) => {
      const ref = React.useRef({ deps: null as unknown[] | null, inst: null as unknown });
      const changed =
        !ref.current.deps ||
        deps.length !== ref.current.deps.length ||
        deps.some((d, i) => !Object.is(d, ref.current.deps![i]));
      if (changed) {
        ref.current.deps = deps;
        ref.current.inst = factory(document.createElement("div"));
        editorBuildCount += 1;
      }
      return { get: () => ref.current.inst };
    },
  };
});

vi.mock("@milkdown/kit/core", () => {
  const makeSlice = () => ({});
  const listenerApi = {
    mounted: () => listenerApi,
    destroy: () => listenerApi,
    markdownUpdated: (cb: ListenerCallback) => {
      capturedMarkdownUpdated = cb;
      return listenerApi;
    },
  };
  const ctx = {
    set: () => {},
    update: () => {},
    get: () => listenerApi,
  };
  const chain = {
    config: (fn: (c: typeof ctx) => void) => {
      fn(ctx);
      return chain;
    },
    use: () => chain,
    action: (fn: (c: typeof ctx) => void) => fn(ctx),
  };
  return {
    defaultValueCtx: makeSlice(),
    editorViewOptionsCtx: makeSlice(),
    editorViewCtx: makeSlice(),
    rootCtx: makeSlice(),
    Editor: { make: () => chain },
  };
});

vi.mock("@milkdown/kit/preset/commonmark", () => ({
  commonmark: {},
  createCodeBlockCommand: { key: "code" },
  insertHrCommand: { key: "hr" },
  insertImageCommand: { key: "img" },
  toggleEmphasisCommand: { key: "em" },
  toggleInlineCodeCommand: { key: "inlineCode" },
  toggleLinkCommand: { key: "link" },
  toggleStrongCommand: { key: "strong" },
  turnIntoTextCommand: { key: "text" },
  wrapInBlockquoteCommand: { key: "quote" },
  wrapInBulletListCommand: { key: "ul" },
  wrapInHeadingCommand: { key: "heading" },
  wrapInOrderedListCommand: { key: "ol" },
}));
vi.mock("@milkdown/kit/preset/gfm", () => ({
  gfm: {},
  insertTableCommand: { key: "table" },
  toggleStrikethroughCommand: { key: "strike" },
}));
vi.mock("@milkdown/kit/plugin/history", () => ({
  history: {},
  redoCommand: { key: "redo" },
  undoCommand: { key: "undo" },
}));
vi.mock("@milkdown/kit/plugin/listener", () => ({
  listener: {},
  listenerCtx: {},
}));
vi.mock("@milkdown/kit/utils", () => ({
  callCommand: () => () => {},
}));

const mockFileRead = vi.fn();
const mockFileWrite = vi.fn();

vi.mock("../../lib/bridge", () => ({
  api: {
    projectFileRead: (...args: unknown[]) => mockFileRead(...args),
    projectFileWrite: (...args: unknown[]) => mockFileWrite(...args),
    projectFileData: vi.fn(),
    projectFileCreate: vi.fn(),
    projectFolders: vi.fn().mockResolvedValue([]),
    pickFolder: vi.fn(),
    projectFolderLink: vi.fn(),
    projectFileOpen: vi.fn(),
  },
}));

vi.mock("./NotesTree", async () => {
  const React = await import("react");
  return {
    NotesTree: ({ onOpen }: { onOpen: (t: { folderId: string; rel: string }) => void }) =>
      React.createElement(
        "div",
        null,
        React.createElement("button", { type: "button", onClick: () => onOpen({ folderId: "f1", rel: "a.md" }) }, "Open A"),
        React.createElement("button", { type: "button", onClick: () => onOpen({ folderId: "f1", rel: "b.md" }) }, "Open B"),
      ),
  };
});

const STABLE_PROJECT_STATE = {
  detail: {
    project: {
      id: "p1",
      folders: [{ id: "f1", name: "Docs", path: "/tmp/docs", target: true }],
    },
  },
  reload: vi.fn(),
};
const STABLE_APP_STATE = { toast: vi.fn() };

vi.mock("../../store/projects", () => ({
  useProjects: (sel: (s: typeof STABLE_PROJECT_STATE) => unknown) => sel(STABLE_PROJECT_STATE),
}));

vi.mock("../../store/app", () => ({
  useApp: (sel: (s: typeof STABLE_APP_STATE) => unknown) => sel(STABLE_APP_STATE),
}));

import { NoteEditor } from "./NoteEditor";
import { ProjectNotes } from "./ProjectNotes";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  capturedMarkdownUpdated = null;
  editorBuildCount = 0;
  mockFileRead.mockReset();
  mockFileWrite.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("NoteEditor & ProjectNotes isolation", () => {
  it("calls latest onMarkdown via ref and resets touched on revision rebuild", () => {
    const firstCb = vi.fn();
    const secondCb = vi.fn();

    act(() => {
      root.render(<NoteEditor initial="" revision={0} onMarkdown={firstCb} onSave={vi.fn()} />);
    });

    // Simulate user keydown to mark touched = true, then prop update of onMarkdown
    const surface = host.querySelector("[data-testid='milkdown-surface']")!.parentElement!;
    act(() => {
      surface.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
    });
    act(() => {
      root.render(<NoteEditor initial="" revision={0} onMarkdown={secondCb} onSave={vi.fn()} />);
    });
    act(() => {
      capturedMarkdownUpdated?.({}, "hello");
    });

    expect(firstCb).not.toHaveBeenCalled();
    expect(secondCb).toHaveBeenCalledWith("hello");

    // Bumping revision rebuilds the editor and resets touched = false
    secondCb.mockClear();
    act(() => {
      root.render(<NoteEditor initial="disk" revision={1} onMarkdown={secondCb} onSave={vi.fn()} />);
    });
    act(() => {
      capturedMarkdownUpdated?.({}, "disk");
    });
    expect(secondCb).not.toHaveBeenCalled();
  });

  it("rebuilds NoteEditor when switching between two empty markdown files so B never overwrites A", async () => {
    mockFileRead.mockImplementation((_pid: string, _fid: string, rel: string) =>
      Promise.resolve({ raw: "", kind: "markdown", modified: 1, readonly: false, rel }),
    );
    mockFileWrite.mockResolvedValue({ conflict: false, modified: 2 });

    act(() => {
      root.render(<ProjectNotes />);
    });

    const btnA = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Open A")!;
    const btnB = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Open B")!;

    await act(async () => {
      btnA.click();
    });
    const buildsAfterA = editorBuildCount;

    await act(async () => {
      btnB.click();
    });
    expect(editorBuildCount).toBeGreaterThan(buildsAfterA);

    const surface = host.querySelector("[data-testid='milkdown-surface']")!.parentElement!;
    act(() => {
      surface.dispatchEvent(new KeyboardEvent("keydown", { key: "b", bubbles: true }));
      capturedMarkdownUpdated?.({}, "content for B");
    });

    await act(async () => {
      surface.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true }));
    });

    expect(mockFileWrite).toHaveBeenCalledWith("p1", "f1", "b.md", "content for B", 1);
    expect(mockFileWrite).not.toHaveBeenCalledWith("p1", "f1", "a.md", expect.anything(), expect.anything());
  });
});
