// @vitest-environment jsdom
//
// Area A (Interfaces V3): the unified Obsidian-style tab strip.
// Opening any module / note / canvas / browser target creates a tab, clicking a
// tab activates it, closing (×) removes it, and a pinned tab cannot be closed —
// pins are remembered per vault.

import { beforeEach, describe, expect, it, vi } from "vitest";

// The bridge talks to the core through `window.nv.invoke` in the desktop app;
// a jsdom test plays that role.
function noteData(path: string) {
  return {
    path,
    title: (path.split("/").pop() ?? path).replace(/\.md$/, ""),
    kind: "note" as const,
    raw: `# ${path}\n\ncuerpo\n`,
    frontmatter: {},
    modified: 1,
    bookmarked: false,
  };
}

const invoke = vi.fn(async (method: string, args?: unknown[]): Promise<unknown> => {
  if (method === "read_note") return noteData(String(args?.[0] ?? ""));
  return { ok: true };
});
(window as unknown as { nv: unknown }).nv = { invoke };

import { loadPinnedIds, useApp } from "./app";

const app = () => useApp.getState();

function reset() {
  localStorage.clear();
  invoke.mockClear();
  useApp.setState({
    vault: "C:/vault-a",
    module: "home",
    openTabs: [],
    activeTabId: null,
    active: null,
    tabs: [],
    pinnedTabIds: new Set<string>(),
    previewTabId: null,
    notes: {},
    toasts: [],
  });
}

beforeEach(reset);

// Opening files from Notes or Mentor never closes already-open tabs; reopening focuses the existing tab.
describe("keeping open tabs without replacing them", () => {
  const ids = () => app().openTabs.map((t) => t.tabId);

  it.each(["note", "practice", "canvas"])("keeps the user's selected tab while Mentor resolves %s", async (kind) => {
    let resume!: (value: unknown) => void;
    let started!: () => void;
    let delayedOnce = false;
    const pending = new Promise<unknown>((resolve) => { resume = resolve; });
    const waiting = new Promise<void>((resolve) => { started = resolve; });
    invoke.mockImplementation(async (method: string, args?: unknown[]): Promise<unknown> => {
      const delayed = kind === "canvas" ? "list_dir" : kind === "practice" ? "study_view_ensure" : "read_note";
      if (!delayedOnce && method === delayed && (kind !== "note" || String(args?.[0]).includes("Tema"))) {
        delayedOnce = true;
        started();
        return pending;
      }
      if (method === "read_note") return noteData(String(args?.[0] ?? ""));
      return { ok: true };
    });
    const { openTopic, openTopicCanvas, openTopicNote } = await import("../components/mentor/openTopic");
    app().setModule("mentor");
    const opening = kind === "canvas" ? openTopicCanvas("Tema") : kind === "practice" ? openTopic("Tema") : openTopicNote("Tema");
    await waiting;
    app().setModule("home");
    resume(kind === "canvas"
      ? [{ type: "note", kind: "canvas", name: "Tema.canvas", path: "Tema/Tema.canvas" }]
      : kind === "practice"
        ? { ok: true, kind: "practica", path: "Tema/Tema.practica.md", created: [], tagged: [], errors: [] }
        : noteData("Tema/Tema.md"));
    await opening;
    expect(app().activeTabId).toBe("module:home");
    expect(ids()).toContain("module:mentor");
    expect(ids()).toContain(kind === "canvas" ? "canvas:Tema/Tema.canvas" : kind === "practice" ? "note:Tema/Tema.practica.md" : "note:Tema/Tema.md");
  });

  it("navigating A → B → C keeps all three tabs open", async () => {
    await app().openNote("a.md");
    await app().openNote("b.md");
    await app().openNote("c.md");
    expect(ids()).toEqual(["note:a.md", "note:b.md", "note:c.md"]);
    expect(app().previewTabId).toBeNull();
    expect(app().activeTabId).toBe("note:c.md");
    expect(Object.keys(app().notes)).toEqual(["a.md", "b.md", "c.md"]);
  });

  it("opening an already-open file focuses it without duplicating or closing others", async () => {
    await app().openNote("a.md");
    await app().openNote("b.md");
    await app().openNote("a.md");
    expect(ids()).toEqual(["note:a.md", "note:b.md"]);
    expect(app().activeTabId).toBe("note:a.md");
    expect(app().previewTabId).toBeNull();
  });

  it("opening a canvas after a note keeps both tabs open", async () => {
    await app().openNote("a.md");
    app().openTab({ kind: "canvas", path: "m.canvas" }, { preview: true });
    expect(ids()).toEqual(["note:a.md", "canvas:m.canvas"]);
    expect(app().activeTabId).toBe("canvas:m.canvas");
    await app().closeTab("canvas:m.canvas");
    expect(ids()).toEqual(["note:a.md"]);
    expect(app().activeTabId).toBe("note:a.md");
  });

  it("opening a topic note, its practice, and its canvas from Mentor keeps all tabs open", async () => {
    invoke.mockImplementation(async (method: string, args?: unknown[]): Promise<unknown> => {
      if (method === "read_note") return noteData(String(args?.[0] ?? ""));
      if (method === "study_view_ensure") return { ok: true, kind: "practica", path: `${String(args?.[0] ?? "")}/${String(args?.[0] ?? "")}.practica.md`, created: [], tagged: [], errors: [] };
      if (method === "list_dir") return [{ type: "note", kind: "canvas", name: "Tema.canvas", path: "Tema/Tema.canvas" }];
      return { ok: true };
    });
    const { openTopic, openTopicCanvas, openTopicNote } = await import("../components/mentor/openTopic");
    await app().openNote("a.md");
    await openTopicNote("Tema");
    await openTopic("Tema");
    await openTopicCanvas("Tema");
    expect(ids()).toEqual([
      "note:a.md",
      "note:Tema/Tema.md",
      "note:Tema/Tema.practica.md",
      "canvas:Tema/Tema.canvas",
    ]);
    expect(app().activeTabId).toBe("canvas:Tema/Tema.canvas");

    // Reopening the topic note focuses its existing tab without closing practice or canvas.
    await openTopicNote("Tema");
    expect(ids()).toEqual([
      "note:a.md",
      "note:Tema/Tema.md",
      "note:Tema/Tema.practica.md",
      "canvas:Tema/Tema.canvas",
    ]);
    expect(app().activeTabId).toBe("note:Tema/Tema.md");
  });
});

describe("unified tab strip", () => {
  it("reports the active note on every tab change (it must not freeze)", () => {
    app().openTab({ kind: "note", path: "nota.md" });
    expect(app().active).toBe("nota.md");
    expect(app().tabs).toEqual(["nota.md"]);

    app().openTab({ kind: "canvas", path: "mapa.canvas" });
    expect(app().active).toBe("mapa.canvas");
    expect(app().tabs).toEqual(["nota.md", "mapa.canvas"]);

    // A module tab shows a module, never a note.
    app().setModule("home");
    expect(app().active).toBeNull();
    expect(app().tabs).toEqual(["nota.md", "mapa.canvas"]);
  });
  it("opens a module as a tab and focuses it instead of duplicating it", () => {
    app().setModule("calendario");
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["module:calendario"]);
    expect(app().activeTabId).toBe("module:calendario");
    expect(app().module).toBe("calendario");

    app().setModule("home");
    app().setModule("calendario");
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["module:calendario", "module:home"]);
    expect(app().activeTabId).toBe("module:calendario");
  });

  it("gives notes, canvases and the browser a tab of their own", () => {
    app().openTab({ kind: "note", path: "Matemáticas/1.1/tema.md" });
    app().openTab({ kind: "canvas", path: "Matemáticas/1.1/mapa.canvas" });
    app().openTab({ kind: "note", path: "Matemáticas/1.1/tema.md" }); // already open
    app().openTab({ kind: "web" });

    expect(app().openTabs.map((t) => t.tabId)).toEqual([
      "note:Matemáticas/1.1/tema.md",
      "canvas:Matemáticas/1.1/mapa.canvas",
      "web",
    ]);
    expect(app().activeTabId).toBe("web");
    expect(app().module).toBe("web");

    app().setActiveTab("canvas:Matemáticas/1.1/mapa.canvas");
    expect(app().activeTabId).toBe("canvas:Matemáticas/1.1/mapa.canvas");
    // A canvas is shown by the Notes view (explorer + right bar belong to it).
    expect(app().module).toBe("notas");
    expect(app().active).toBe("Matemáticas/1.1/mapa.canvas");
  });

  it("opens a canvas as a tab of its own inside the Notes view", async () => {
    app().openTab({ kind: "canvas", path: "Matemáticas/1.1 — mapa.canvas" });
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["canvas:Matemáticas/1.1 — mapa.canvas"]);
    expect(app().module).toBe("notas");
    expect(app().active).toBe("Matemáticas/1.1 — mapa.canvas");

    await app().closeTab("canvas:Matemáticas/1.1 — mapa.canvas");
    expect(app().openTabs).toEqual([]);
    expect(app().active).toBeNull();
  });

  it("closing a tab removes it and activates a neighbour", async () => {
    app().openTab({ kind: "note", path: "a.md" });
    app().openTab({ kind: "note", path: "b.md" });
    app().openTab({ kind: "note", path: "c.md" });
    app().setActiveTab("note:b.md");

    await app().closeTab("note:b.md");
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["note:a.md", "note:c.md"]);
    expect(app().activeTabId).toBe("note:c.md");

    await app().closeTab("note:c.md");
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["note:a.md"]);
    expect(app().activeTabId).toBe("note:a.md");

    await app().closeTab("note:a.md");
    expect(app().openTabs).toEqual([]);
    expect(app().activeTabId).toBeNull();
  });

  it("never closes a pinned tab; unpinning restores the ×", async () => {
    app().openTab({ kind: "note", path: "pinned.md" });
    app().openTab({ kind: "note", path: "other.md" });

    app().pinTab("note:pinned.md");
    expect([...app().pinnedTabIds]).toEqual(["note:pinned.md"]);

    await app().closeTab("note:pinned.md");
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["note:pinned.md", "note:other.md"]);

    app().unpinTab("note:pinned.md");
    expect([...app().pinnedTabIds]).toEqual([]);
    await app().closeTab("note:pinned.md");
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["note:other.md"]);
  });

  it("remembers pinned tabs per vault, not globally", async () => {
    app().pinTab("module:home");
    expect(JSON.parse(localStorage.getItem("nv.pinnedTabs:C:/vault-a")!)).toEqual(["module:home"]);
    // Another vault starts with no pins of its own.
    expect([...loadPinnedIds("C:/vault-b")]).toEqual([]);

    invoke.mockResolvedValueOnce({
      api_version: 1, vault_name: "vault-b", vault_path: "C:/vault-b",
      theme: "dark", rendering: { mode: "auto", angle: "default", liteEffects: false, reduceMotion: false },
    });
    await app().init();
    expect(app().vault).toBe("C:/vault-b");
    expect([...app().pinnedTabIds]).toEqual([]);

    invoke.mockResolvedValueOnce({
      api_version: 1, vault_name: "vault-a", vault_path: "C:/vault-a",
      theme: "dark", rendering: { mode: "auto", angle: "default", liteEffects: false, reduceMotion: false },
    });
    await app().init();
    expect(app().vault).toBe("C:/vault-a");
    expect([...app().pinnedTabIds]).toEqual(["module:home"]);
  });

  it("opens a note from the explorer and shows it", async () => {
    await app().openNote("Matemáticas/1.1/nota.md");

    expect(invoke).toHaveBeenCalledWith("read_note", ["Matemáticas/1.1/nota.md"]);
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["note:Matemáticas/1.1/nota.md"]);
    expect(app().activeTabId).toBe("note:Matemáticas/1.1/nota.md");
    expect(app().active).toBe("Matemáticas/1.1/nota.md");
    expect(app().module).toBe("notas");
    expect(app().notes["Matemáticas/1.1/nota.md"]?.title).toBe("nota");
  });

  it("keeps one tab per note and follows the note that is shown", async () => {
    await app().openNote("a.md", { pin: true });
    await app().openNote("b.md", { pin: true });
    await app().openNote("a.md");

    expect(app().openTabs.map((t) => t.tabId)).toEqual(["note:a.md", "note:b.md"]);
    expect(app().active).toBe("a.md");
    expect(app().module).toBe("notas");
    // The note left behind stays loaded, so switching back is instant.
    expect(app().notes["b.md"]).toBeDefined();

    app().setActiveTab("note:b.md");
    expect(app().active).toBe("b.md");
    expect(app().module).toBe("notas");
  });

  it("never lets `module` disagree with the active tab", async () => {
    await app().openNote("a.md");
    expect(app().module).toBe("notas");

    app().setModule("calendario");
    expect(app().module).toBe("calendario");

    app().openTab({ kind: "note", path: "a.md" });
    expect(app().module).toBe("notas");

    app().openTab({ kind: "canvas", path: "mapa.canvas" });
    expect(app().module).toBe("notas");

    app().openTab({ kind: "web" });
    expect(app().module).toBe("web");
  });

  it("keeps the embedded browser alive until its last web tab closes", async () => {
    app().openTab({ kind: "web" });
    app().openTab({ kind: "module", id: "web" });
    app().openTab({ kind: "note", path: "nota.md" });

    await app().closeTab("note:nota.md");
    expect(invoke).not.toHaveBeenCalled();

    // One browser tab left: switching away must not tear the WebContentsView down.
    await app().closeTab("module:web");
    await Promise.resolve();
    expect(invoke).not.toHaveBeenCalled();

    await app().closeTab("web");
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledWith("browser_destroy", []);
  });
});

// Deleting a file must not throw you back to Vista General: the view you were
// looking at (the map open next to the note, the note next to it) survives.
describe("deleting an open file", () => {
  it("keeps the map that was open next to the note", () => {
    app().openTab({ kind: "module", id: "home" });
    app().openTab({ kind: "module", id: "notas" });
    app().openTab({ kind: "canvas", path: "mapa.canvas" });
    app().openTab({ kind: "note", path: "nota.md" });
    expect(app().activeTabId).toBe("note:nota.md");

    app().pathDeleted("nota.md");

    expect(app().activeTabId).toBe("canvas:mapa.canvas");
    expect(app().module).toBe("notas");
  });

  it("falls back to the note next to it, not to the first tab of the strip", () => {
    app().openTab({ kind: "module", id: "home" });
    app().openTab({ kind: "note", path: "a.md" });
    app().openTab({ kind: "note", path: "b.md" });

    app().pathDeleted("b.md");

    expect(app().activeTabId).toBe("note:a.md");
  });

  it("leaves the neighbouring functionality when a folder takes its notes away", () => {
    app().openTab({ kind: "module", id: "home" });
    app().openTab({ kind: "module", id: "ejercicio" });
    app().openTab({ kind: "note", path: "carpeta/nota.md" });
    app().openTab({ kind: "note", path: "otra.md" });

    app().pathDeleted("carpeta");

    expect(app().activeTabId).toBe("note:otra.md");
  });

  it("keeps the current tab when the deleted file was not on screen", () => {
    app().openTab({ kind: "module", id: "home" });
    app().openTab({ kind: "canvas", path: "mapa.canvas" });

    app().pathDeleted("otra.md");

    expect(app().activeTabId).toBe("canvas:mapa.canvas");
    expect(app().module).toBe("notas");
  });
});

// Arrastrar una pestaña sobre otra (o fuera de la barra) activa el modo dividido.
describe("modo dividido arrastrando pestañas", () => {
  /** openSide reads the note before showing it: let that promise land. */
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("manda la pestaña arrastrada al panel derecho", async () => {
    app().openTab({ kind: "note", path: "principal.md" });
    app().openTab({ kind: "note", path: "otra.md" });

    app().splitTab("note:otra.md", "note:principal.md", "right");
    await flush();

    expect(useApp.getState().side).toBe("otra.md");
  });

  it("al soltarla a la izquierda cambia quién manda y quién acompaña", async () => {
    app().openTab({ kind: "note", path: "principal.md" });
    app().openTab({ kind: "note", path: "otra.md" });

    app().splitTab("note:otra.md", "note:principal.md", "left");
    await flush();

    expect(useApp.getState().side).toBe("principal.md");
    expect(useApp.getState().activeTabId).toBe("note:otra.md");
  });

  it("una funcionalidad abre su propio panel, y no comparte el de las notas", () => {
    app().openTab({ kind: "module", id: "notas" });
    app().openTab({ kind: "module", id: "ejercicio" });
    app().splitTab("note:x.md", "note:x.md", "right");

    app().splitTab("module:ejercicio", "module:notas", "right");

    expect(useApp.getState().sideModule).toBe("ejercicio");
    expect(useApp.getState().side).toBeNull();
  });

  it("cerrar el panel derecho lo deja vacío", () => {
    app().openTab({ kind: "module", id: "ejercicio" });
    app().splitTab("module:ejercicio", null, "right");
    expect(useApp.getState().sideModule).toBe("ejercicio");

    app().setSideModule(null);
    expect(useApp.getState().sideModule).toBeNull();
  });

  it("una página del navegador no se divide: vive en su barra", () => {
    app().openTab({ kind: "web" });
    app().openTab({ kind: "note", path: "principal.md" });

    app().splitTab("web", "note:principal.md", "right");

    expect(useApp.getState().side).toBeNull();
    expect(useApp.getState().sideModule).toBeNull();
  });
});

describe("aperturas lentas desde Mentor", () => {
  it("mantiene la pestaña elegida mientras carga una nota y conserva todas las pestañas", async () => {
    let release!: (value: unknown) => void;
    invoke.mockImplementation(async (method: string, args?: unknown[]) => method === "read_note" && args?.[0] === "Tema/Tema.md" ? new Promise((resolve) => { release = resolve; }) : noteData(String(args?.[0] ?? "")));
    await app().openNote("original.md");
    app().setModule("mentor");
    const opening = app().openNote("Tema/Tema.md");
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    app().setActiveTab("note:original.md");
    release(noteData("Tema/Tema.md"));
    await opening;
    expect(app().activeTabId).toBe("note:original.md");
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["note:original.md", "module:mentor", "note:Tema/Tema.md"]);
  });
  it("un canvas resuelto tarde se añade sin robar el foco a otra pestaña", async () => {
    let release!: (value: unknown) => void;
    invoke.mockImplementation(async (method: string) => method === "list_dir" ? new Promise((resolve) => { release = resolve; }) : {ok: true});
    const { openTopicCanvas } = await import("../components/mentor/openTopic");
    app().setModule("home"); app().setModule("mentor");
    const opening = openTopicCanvas("Tema");
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    app().setActiveTab("module:home");
    release([{type:"note",kind:"canvas",name:"Tema.canvas",path:"Tema/Tema.canvas"}]);
    await opening;
    expect(app().activeTabId).toBe("module:home");
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["module:home", "module:mentor", "canvas:Tema/Tema.canvas"]);
  });
  it("una práctica resuelta tarde no cambia la pestaña que el usuario seleccionó", async () => {
    let release!: (value: unknown) => void;
    invoke.mockImplementation(async (method: string, args?: unknown[]) => {
      if (method === "study_view_ensure") return new Promise((resolve) => { release = resolve; });
      if (method === "read_note") return noteData(String(args?.[0] ?? ""));
      return {ok:true};
    });
    const { openTopic } = await import("../components/mentor/openTopic");
    app().setModule("home"); app().setModule("mentor");
    const opening = openTopic("Tema");
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    app().setActiveTab("module:home");
    release({ok:true,path:"Tema/Tema.practica.md",created:[],tagged:[],errors:[]});
    await opening;
    expect(app().activeTabId).toBe("module:home");
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["module:home", "module:mentor", "note:Tema/Tema.practica.md"]);
  });
});
  it("una teoría resuelta tarde no interrumpe la pestaña seleccionada", async () => {
    let release!: (value: unknown) => void;
    let reads = 0;
    invoke.mockImplementation(async (method: string, args?: unknown[]) => {
      if (method === "read_note" && reads++ === 0) return new Promise((resolve) => { release = resolve; });
      if (method === "read_note") return noteData(String(args?.[0] ?? ""));
      return {ok:true};
    });
    const { openTopicNote } = await import("../components/mentor/openTopic");
    app().setModule("home"); app().setModule("mentor");
    const opening = openTopicNote("Tema");
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    app().setActiveTab("module:home");
    release(noteData("Tema/Tema.md"));
    await opening;
    expect(app().activeTabId).toBe("module:home");
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["module:home", "module:mentor", "note:Tema/Tema.md"]);
  });

it("cerrar una nota que guarda lentamente no cambia la pestaña elegida durante el guardado", async () => {
  invoke.mockImplementation(async (method: string, args?: unknown[]) => method === "read_note" ? noteData(String(args?.[0] ?? "")) : { ok: true });
  await app().openNote("a.md"); await app().openNote("b.md"); app().setModule("mentor");
  app().editRaw("a.md", "# cambio");
  let finish!: () => void;
  const oldSave = app().save;
  useApp.setState({ save: async () => new Promise<void>((resolve) => { finish = resolve; }) });
  const closing = app().closeTab("note:a.md");
  app().setActiveTab("note:b.md");
  useApp.setState((s) => ({ notes: { ...s.notes, "a.md": { ...s.notes["a.md"]!, dirty: false } } }));
  finish(); await closing;
  expect(app().activeTabId).toBe("module:b.md".replace("module:", "note:"));
  expect(app().openTabs.map((t) => t.tabId)).toEqual(["note:b.md", "module:mentor"]);
  useApp.setState({ save: oldSave });
});

describe("session restore & splitTab", () => {
  it("restores persisted canvas tabs as canvas tabs rather than markdown notes", async () => {
    const vaultKey = "C:/vault-a";
    localStorage.setItem(
      `nv.sessionTabs:${vaultKey}`,
      JSON.stringify({
        openTabs: [
          { kind: "module", id: "home", tabId: "module:home" },
          { kind: "canvas", path: "diagrama.canvas", tabId: "canvas:diagrama.canvas" },
        ],
        activeTabId: "canvas:diagrama.canvas",
      }),
    );
    invoke.mockImplementation(async (method: string) => {
      if (method === "app_info") return { vault_path: vaultKey, theme: "dark", ai_configured: false };
      return { ok: true };
    });

    await app().init();

    expect(invoke).not.toHaveBeenCalledWith("read_note", ["diagrama.canvas"]);
    expect(app().openTabs.map((t) => t.tabId)).toEqual(["module:home", "canvas:diagrama.canvas"]);
    expect(app().activeTabId).toBe("canvas:diagrama.canvas");
    expect(app().module).toBe("notas");
  });

  it("never sets both module and sideModule to the same non-notes module on left split", () => {
    app().openTab({ kind: "note", path: "principal.md" });
    app().openTab({ kind: "module", id: "ejercicio" });
    app().setActiveTab("note:principal.md");

    app().splitTab("module:ejercicio", "note:principal.md", "left");

    expect(useApp.getState().sideModule).toBe("ejercicio");
    expect(useApp.getState().module).not.toBe("ejercicio");
  });
});

describe("a module that is removed", () => {
  it("the browser takes its tab with it, and does not open again", () => {
    useApp.setState({ info: {} as never, openTabs: [], activeTabId: null, sideModule: null });
    useApp.getState().setModule("web");
    expect(useApp.getState().activeTabId).toBe("module:web");
    useApp.getState().setOptionalModuleAvailable("web", false);
    expect(useApp.getState().openTabs.some((t) => t.tabId === "module:web")).toBe(false);
    useApp.getState().setModule("web");
    expect(useApp.getState().activeTabId).toBe("module:home");
    useApp.getState().setOptionalModuleAvailable("web", true);
    useApp.getState().setModule("web");
    expect(useApp.getState().activeTabId).toBe("module:web");
  });
});
