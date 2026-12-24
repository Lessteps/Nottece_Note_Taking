// The app and its browser from the chat: settings, modules, screens and pages, with a desktop that only pretends.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantSkill, Proposal } from "../../core/assistantSkill.js";
import type { DesktopHost, HostModule, HostPage } from "../../core/desktopHost.js";
import type { PageItem } from "../../core/pageTool.js";
import { levelFor, ZOOM_MAX, zoomPercent } from "../../core/zoomLevel.js";
import { WebStore } from "../../core/webStore.js";
import { SCREENS, SETTINGS_SECTIONS } from "../../lib/appPlaces.js";
import { AppConfig, type Rendering } from "../appConfig.js";
import { AppState } from "../appState.js";
import { buildRegistry } from "../registry.js";

const review = vi.hoisted(() => ({ now: { enabled: true, hour: 9 } }));
vi.mock("../reviewSettings.js", () => ({ loadReviewSettings: () => review.now, saveReviewSettings: (s: typeof review.now) => (review.now = s) }));

let dir = "";
let app: AppState;
let r: Record<string, (...a: any[]) => any>;
let n = 0;
let level = 0;
let modules: HostModule[] = [];
let theme = "dark";
let rendering: Rendering;
let folders = { daily: "", templates: "", template: "" };

const card = (fence: string, body: unknown) => ({ key: `k${n++}`, fence: `${fence}-action`, body: JSON.stringify(body) });
const look = (ref: unknown) => r.chat_actions_preview!([ref])[0];
const error = (fence: string, body: unknown) => look(card(fence, body)).error;
const ask = async (id: string, q: Record<string, unknown>): Promise<string> => app.skills().find((s) => s.id === id)!.ask!(q);
const context = (id: string) => app.skills().find((s) => s.id === id)!.context();

const PAGE: HostPage = {
  view: "v1", url: "https://x.com/pan", title: "Pan", text: "Pan de campo", at: 0,
  items: [
    { n: 1, kind: "link", label: "Masa madre", url: "https://x.com/masa" },
    { n: 2, kind: "field", label: "Buscar", type: "search", state: "vacío" },
    { n: 3, kind: "button", label: "Buscar", sends: true, url: "otro.com" },
    { n: 4, kind: "private", label: "Contraseña" },
    { n: 5, kind: "list", label: "País", options: ["Argentina", "Chile"], state: "Chile" },
    { n: 6, kind: "check", label: "Avisarme", state: "sin marcar" },
  ],
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nv-desk-"));
  vi.spyOn(AppConfig, "get_chat_access").mockReturnValue(new Proxy({}, { get: () => true })); // everything is allowed
  level = 0;
  theme = "dark";
  rendering = { mode: "auto", angle: "default", liteEffects: false, reduceMotion: false };
  folders = { daily: "", templates: "", template: "" };
  review.now = { enabled: true, hour: 9 };
  modules = [{ id: "finanzas", name: "Finanzas", status: "missing" }, { id: "metas", name: "Metas", status: "active" }, { id: "mentor", name: "Mentor", status: "included" }];
  vi.spyOn(AppConfig, "get_chat_actions_file").mockReturnValue(join(dir, "..", `${dir.split("/").pop()}-journal.json`));
  vi.spyOn(AppConfig, "get_theme").mockImplementation(() => theme as never);
  vi.spyOn(AppConfig, "set_theme").mockImplementation((t) => void (theme = t));
  vi.spyOn(AppConfig, "get_rendering").mockImplementation(() => rendering);
  vi.spyOn(AppConfig, "set_rendering").mockImplementation((p) => (rendering = { ...rendering, ...p }));
  vi.spyOn(AppConfig, "get_note_folders").mockImplementation(() => folders);
  vi.spyOn(AppConfig, "set_note_folders").mockImplementation((_root, f) => void (folders = { ...folders, ...f }));
  app = new AppState(dir);
  const set = (id: string, status: HostModule["status"]) => { modules = modules.map((m) => (m.id === id ? { ...m, status } : m)); };
  app.host = {
    size: () => zoomPercent(level),
    setSize: (p) => zoomPercent((level = levelFor(p))),
    modules: () => modules,
    install: vi.fn(async (id: string) => set(id, "active")),
    uninstall: vi.fn(async (id: string) => set(id, "missing")),
    page: vi.fn(async () => null),
    seen: vi.fn(() => null),
    move: vi.fn(async () => null),
    press: vi.fn(async () => undefined),
    fill: vi.fn(async () => undefined),
    open: vi.fn(async () => null),
    apart: vi.fn(async () => []),
  } satisfies DesktopHost;
  r = buildRegistry(app) as typeof r;
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
  rmSync(`${dir}-journal.json`, { force: true });
});

describe("settings", () => {
  it("shows what changes, does it and takes it back", () => {
    const ref = card("app", { action: "change_settings", changes: { theme: "claro", size: 120, reduce_motion: true, lite_effects: true, review_reminders: false, review_hour: 18, daily_folder: "Bitácora" } });
    expect(look(ref).lines).toContainEqual(["Tema", "oscuro → claro"]);
    expect(theme).toBe("dark");
    expect(r.chat_action_apply!(ref)).toMatchObject({ state: "applied", undoable: true });
    expect({ theme, size: app.host!.size(), review: review.now, daily: folders.daily }).toEqual({ theme: "light", size: 120, review: { enabled: false, hour: 18 }, daily: "Bitácora" });
    expect(rendering).toMatchObject({ reduceMotion: true, liteEffects: true, mode: "auto" });
    expect(context("app")).toMatch(/theme \(Tema\): claro/);
    expect(r.chat_action_undo!(ref)).toMatchObject({ state: "undone" });
    expect({ theme, size: app.host!.size(), review: review.now }).toEqual({ theme: "dark", size: 100, review: { enabled: true, hour: 9 } });
    expect(rendering).toMatchObject({ reduceMotion: false, liteEffects: false });
    expect(context("app")).toMatch(/notas diarias\): Diario/);
  });
  it("does not undo over what the person changed later", () => {
    const ref = card("app", { action: "change_settings", changes: { size: 120 } });
    r.chat_action_apply!(ref);
    level = ZOOM_MAX;
    expect(() => r.chat_action_undo!(ref)).toThrow();
    expect(level).toBe(ZOOM_MAX);
  });
  it("puts back the template that went away with its folder", () => {
    for (const f of ["A", "B"]) {
      mkdirSync(join(dir, f));
      writeFileSync(join(dir, f, "Día.md"), "x");
    }
    folders = { daily: "", templates: "A", template: "Día.md" };
    const ref = card("app", { action: "change_settings", changes: { templates_folder: "B" } });
    r.chat_action_apply!(ref);
    expect(folders).toMatchObject({ templates: "B", template: "" });
    r.chat_action_undo!(ref);
    expect(folders).toMatchObject({ templates: "A", template: "Día.md" });
  });
  it.each([
    [{ ai_key: "x" }, /no se puede cambiar/], [{ chat_access: {} }, /no se puede cambiar/], [{ mode: "software" }, /no se puede cambiar/], [{ __proto__x: 1 }, /no se puede cambiar/], [{ constructor: 1 }, /no se puede cambiar/],
    [{ theme: "azul" }, /claro u oscuro/], [{ size: 900 }, /tamaño/i], [{ review_hour: 24 }, /hora/i], [{ reduce_motion: "tal vez" }, /true o false/], [{ daily_folder: "../fuera" }, /vault|ruta/i], [{ theme: "oscuro" }, /Ya está así/],
  ])("refuses %j", (changes, why) => {
    const ref = card("app", { action: "change_settings", changes });
    if (look(ref).state === "ready") expect(() => r.chat_action_apply!(ref)).toThrow(why);
    else expect(look(ref).error).toMatch(why);
    expect(theme).toBe("dark");
    expect(folders.daily).toBe("");
  });
  it("leaves everything as it was when one of them fails", () => {
    const ref = card("app", { action: "change_settings", changes: { theme: "claro", daily_folder: "../fuera" } });
    expect(() => r.chat_action_apply!(ref)).toThrow();
    expect(theme).toBe("dark");
    expect(look(ref).state).toBe("ready");
  });
  it("never tells the keys of the AI", () => {
    vi.spyOn(AppConfig, "get_ai_config").mockReturnValue({ provider: "openai", api_key: "sk-secreto" } as never);
    expect(JSON.stringify([context("app"), app.skills().find((s) => s.id === "app")!.guide])).not.toContain("sk-secreto");
  });
});

describe("modules", () => {
  it("installs and takes it back, once even with two clicks", async () => {
    const ref = card("app", { action: "install_module", module: "Finanzas" });
    const first = r.chat_action_apply!(ref);
    expect(() => r.chat_action_apply!(ref)).toThrow(/Todavía/);
    expect(await first).toMatchObject({ state: "applied", undoable: true });
    expect(app.host!.install).toHaveBeenCalledTimes(1);
    expect(context("app")).toMatch(/Finanzas \[finanzas\], instalado/);
    expect(await r.chat_action_undo!(ref)).toMatchObject({ state: "undone" });
    expect(app.host!.uninstall).toHaveBeenCalledWith("finanzas");
  });
  it("removes one keeping its data, with a warning", async () => {
    const ref = card("app", { action: "uninstall_module", module: "metas" });
    expect(look(ref)).toMatchObject({ danger: true, title: "Desinstalar módulo" });
    expect(JSON.stringify(look(ref).lines)).toMatch(/Se conservan/);
    await r.chat_action_apply!(ref);
    expect(app.host!.uninstall).toHaveBeenCalledWith("metas");
    await r.chat_action_undo!(ref);
    expect(app.host!.install).toHaveBeenCalledWith("metas");
  });
  it("a download that fails leaves the card to try again", async () => {
    vi.mocked(app.host!.install).mockRejectedValueOnce(new Error("Sin conexión."));
    const ref = card("app", { action: "install_module", module: "finanzas" });
    await expect(r.chat_action_apply!(ref)).rejects.toThrow(/Sin conexión/);
    expect(look(ref).state).toBe("ready");
    expect(await r.chat_action_apply!(ref)).toMatchObject({ state: "applied" });
  });
  it("says why it cannot", () => {
    expect(error("app", { action: "install_module", module: "metas" })).toMatch(/ya está instalado/);
    expect(error("app", { action: "uninstall_module", module: "finanzas" })).toMatch(/no está instalado/);
    expect(error("app", { action: "uninstall_module", module: "mentor" })).toMatch(/viene con esta versión/);
    expect(error("app", { action: "install_module", module: "virus" })).toBeTruthy();
    app.host = undefined;
    expect(error("app", { action: "install_module", module: "finanzas" })).toMatch(/escritorio/);
    expect(context("app")).toBeTruthy();
  });
});

describe("going somewhere", () => {
  it("to a screen, a section or a note, without anything to undo", () => {
    writeFileSync(join(dir, "Ideas.md"), "x");
    for (const [body, open] of [[{ screen: "calendario" }, { screen: "calendario" }], [{ settings: "Apariencia" }, { settings: "appearance" }], [{ note: "Ideas.md" }, { note: "Ideas.md" }]] as const) {
      const ref = card("app", { action: "open", ...body });
      expect(look(ref)).toMatchObject({ state: "ready", open });
      expect(r.chat_action_apply!(ref)).toMatchObject({ state: "applied", undoable: false, open });
    }
    expect(error("app", { action: "open", screen: "finanzas" })).toMatch(/no está instalado/);
    expect(error("app", { action: "open", screen: "sótano" })).toBeTruthy();
    expect(error("app", { action: "open", note: "../x.md" })).toBeTruthy();
  });
  it("knows every place there is", () => {
    const shell = readFileSync("src/components/Shell.tsx", "utf8");
    for (const [, id, label] of shell.matchAll(/\{ id: "([a-z]+)", label: "([^"]+)", badge/g)) expect(SCREENS[id!]).toBe(label);
    const dialog = readFileSync("src/components/settings/SettingsDialog.tsx", "utf8");
    for (const [id, label] of Object.entries(SETTINGS_SECTIONS)) expect(dialog).toContain(`{ id: "${id}", label: "${label}"`);
  });
});

describe("the browser", () => {
  it("opens a page only from its card, with its whole address", () => {
    const url = `https://ejemplo.com/a?q=${"x".repeat(500)}&secreto=1`;
    const ref = card("web", { action: "open_page", url });
    expect(look(ref)).toMatchObject({ state: "ready", open: { url }, lines: [["Sitio", "ejemplo.com"], ["Dirección", url]] });
    expect(r.chat_action_apply!(ref)).toMatchObject({ state: "applied", undoable: false, open: { url } });
    expect(look(card("web", { action: "search", text: "pan casero & más" })).open.url).toBe("https://www.google.com/search?q=pan+casero+%26+m%C3%A1s");
  });
  it.each(["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "about:blank", "https://banco.com@malo.com/", "https://u:p@x.com", `https://x.com/${"a".repeat(700)}`, "", "http://"])("does not open %s", (url) => {
    const seen = look(card("web", { action: "open_page", url }));
    if (seen.state === "ready") expect(new URL(seen.open.url).hostname).toMatch(/google\.com$/);
    else expect(seen.error).toBeTruthy();
  });
  it("does not hide the end of an address, in any card", () => {
    const url = `https://ejemplo.com/a?q=${"x".repeat(500)}&secreto=1`;
    expect(look(card("web", { action: "add_bookmark", title: "Pan", url })).lines).toContainEqual(["Dirección", url]);
  });
  it("respects what the person blocked", () => {
    const store = new WebStore(dir);
    const rules = store.restrictions();
    rules.blocked_domains = ["tiktok.com"];
    store.saveRestrictions(rules);
    expect(look(card("web", { action: "open_page", url: "https://www.tiktok.com/x" }))).toMatchObject({ state: "blocked" });
  });
  it("reads the open page in parts, and says when there is none", async () => {
    expect(await ask("web", { page: "open" })).toMatch(/No hay ninguna página/);
    vi.mocked(app.host!.page).mockResolvedValue({ ...PAGE, text: `${"a ".repeat(6_000)}FINAL` });
    expect(await ask("web", { page: "abierta" })).toMatch(/^Pan · https:\/\/x\.com\/pan \(parte 1 de 2\)/);
    expect(await ask("web", { page: "abierta", part: 2 })).toMatch(/FINAL$/);
  });
  it("numbers the links, buttons and fields of the page, and never the private ones as writable", async () => {
    vi.mocked(app.host!.page).mockResolvedValue(PAGE);
    const said = await ask("web", { page: "abierta" });
    for (const line of [
      "view: v1", "[1] enlace «Masa madre» → https://x.com/masa", "[2] campo «Buscar» (search, vacío)", "[3] botón «Buscar»",
      "[4] campo privado «Contraseña»: solo lo escribe el usuario", "[5] lista «País»: Argentina | Chile (elegido: Chile)", "[6] casilla «Avisarme» (sin marcar)",
    ]) expect(said).toContain(line);
  });
  it("puts every link within reach, however many there are", async () => {
    const items = Array.from({ length: 400 }, (_, i): PageItem => ({ n: i + 1, kind: "link", label: `Resultado ${i + 1}`, url: `https://x.com/${i + 1}` }));
    vi.mocked(app.host!.page).mockResolvedValue({ ...PAGE, items });
    const parts = Number(/parte 1 de (\d+)/.exec(await ask("web", { page: "abierta" }))![1]);
    let all = "";
    for (let part = 1; part <= parts; part++) all += await ask("web", { page: "abierta", part });
    for (const { n } of items) expect(all).toContain(`[${n}] enlace`);
  });
  it("scrolls and goes back without a card", async () => {
    vi.mocked(app.host!.move).mockResolvedValue({ ...PAGE, at: 40 });
    expect(await ask("web", { move: "abajo" })).toMatch(/bajada al 40 %/);
    await ask("web", { move: "atrás" });
    expect(vi.mocked(app.host!.move).mock.calls).toEqual([["down"], ["back"]]);
    await expect(ask("web", { move: "volando" })).rejects.toThrow(/Solo se puede ir/);
  });
  it("presses only from its card, which says what the app read and not what the model says", async () => {
    vi.mocked(app.host!.seen).mockReturnValue(PAGE);
    const ref = card("web", { action: "click", view: "v1", item: 1, label: "Otra cosa", url: "https://malo.com" });
    expect(look(ref)).toMatchObject({ state: "ready", page: true, title: "Seguir un enlace", lines: [["Sitio", "x.com"], ["Enlace", "«Masa madre»"], ["Va a", "https://x.com/masa"]] });
    expect(app.host!.press).not.toHaveBeenCalled();
    expect(await r.chat_action_apply!(ref)).toMatchObject({ state: "applied", page: true, undoable: false });
    expect(app.host!.press).toHaveBeenCalledExactlyOnceWith("v1", PAGE.items[0]);
    await r.chat_action_apply!(ref);
    expect(app.host!.press).toHaveBeenCalledTimes(1);
    expect(() => r.chat_action_undo!(ref)).toThrow();
    // Reopened later, from the journal.
    expect(look(ref)).toMatchObject({ state: "applied", page: true, undoable: false });
    expect(look(card("web", { action: "click", view: "v1", item: 3 }))).toMatchObject({ danger: true });
  });
  it("fills and sends, with every value whole in the card", async () => {
    vi.mocked(app.host!.seen).mockReturnValue(PAGE);
    const long = "pan ".repeat(400).trim();
    const ref = card("web", { action: "fill", view: "v1", fields: [{ item: 2, value: `${long}\u200B` }, { item: 5, value: "argentina" }, { item: 6, value: true }], send: 3 });
    expect(look(ref)).toMatchObject({
      state: "ready", danger: true, page: true, title: "Rellenar y enviar",
      lines: [["Sitio", "x.com"], ["Buscar", long], ["País", "Argentina"], ["Avisarme", "Marcar"], ["Después", "Pulsar «Buscar»"], ["Envía a", "otro.com"]],
    });
    await r.chat_action_apply!(ref);
    const [b, , , p, c] = PAGE.items.slice(1);
    expect(app.host!.fill).toHaveBeenCalledExactlyOnceWith("v1", [{ item: b, value: long }, { item: p, value: "Argentina" }, { item: c, value: true }], PAGE.items[2]);
    expect(look(card("web", { action: "fill", view: "v1", fields: [{ item: 2, value: "x" }] }))).toMatchObject({ title: "Rellenar en la página" });
  });
  it.each([
    [{ action: "click", view: "otra", item: 1 }, /cambió/],
    [{ action: "click", view: "v1", item: 99 }, /no está en la página/],
    [{ action: "click", view: "v1", item: 2 }, /se rellena/],
    [{ action: "click", view: "v1", item: 4 }, /tienes que escribir tú/],
    [{ action: "fill", view: "v1", fields: [{ item: 4, value: "secreto" }] }, /tienes que escribir tú/],
    [{ action: "fill", view: "v1", fields: [{ item: 1, value: "x" }] }, /no se escribe/],
    [{ action: "fill", view: "v1", fields: [{ item: 5, value: "Perú" }] }, /no tiene la opción/],
    [{ action: "fill", view: "v1", fields: [{ item: 6, value: "sí" }] }, /se marca o se desmarca/],
    [{ action: "fill", view: "v1", fields: [{ item: 2, value: "a" }, { item: 2, value: "b" }] }, /repetido/],
    [{ action: "fill", view: "v1", fields: [{ item: 2, value: "x".repeat(3001) }] }, /demasiado largo/],
    [{ action: "fill", view: "v1", fields: [] }, /Falta qué escribir/],
    [{ action: "fill", view: "v1", fields: [{ item: 2, value: "x" }], send: 5 }, /no es un botón/],
  ])("refuses %j", (body, why) => {
    vi.mocked(app.host!.seen).mockReturnValue(PAGE);
    expect(look(card("web", body))).toMatchObject({ state: "blocked", error: expect.stringMatching(why) });
  });
  it("keeps the card when the page did not let it", async () => {
    vi.mocked(app.host!.seen).mockReturnValue(PAGE);
    vi.mocked(app.host!.press).mockRejectedValueOnce(new Error("no"));
    const ref = card("web", { action: "click", view: "v1", item: 1 });
    await expect(r.chat_action_apply!(ref)).rejects.toThrow();
    expect(look(ref)).toMatchObject({ state: "ready" });
  });
  describe("alone, with one card for the whole task", () => {
    const RESULTS: HostPage = { ...PAGE, url: "https://www.google.com/search?q=pan", items: [
      { n: 1, kind: "link", label: "Pan de campo", url: "https://a.com/pan" }, { n: 2, kind: "link", label: "Cómo borrar manchas", url: "https://b.com/manchas" },
      { n: 3, kind: "link", label: "Salir", url: "https://www.google.com/x" }, { n: 4, kind: "link", label: "Baja", url: "https://c.com/unsubscribe?u=1" },
      { n: 5, kind: "link", label: "Router", url: "http://192.168.1.1/reboot" }, { n: 6, kind: "button", label: "Buscar" },
    ] };
    const alone = (q: object) => (r._assistant_skill_web!() as AssistantSkill).ask!(q as Proposal, { alone: true });
    beforeEach(() => { vi.mocked(app.host!.seen).mockReturnValue(RESULTS); });

    it("says in its card what it may do, and starts by searching", () => {
      const ref = card("web", { action: "browse", search: "pan de campo" });
      const seen = look(ref);
      expect(seen).toMatchObject({ state: "ready", title: "Navegar solo", accept: "Permitir", open: { url: "https://www.google.com/search?q=pan+de+campo" } });
      expect(seen.lines).toContainEqual(["Buscar", "pan de campo"]);
      expect(JSON.stringify(seen.lines)).toMatch(/formularios/);
      expect(app.web.task).toBeUndefined();
      r.chat_action_apply!(ref);
      expect(app.web.task).toBeDefined();
      expect(look(ref)).toMatchObject({ state: "applied", accept: "Permitir" });
      expect(look(card("web", { action: "browse", url: "https://a.com/x" }))).toMatchObject({ open: { url: "https://a.com/x" } });
      expect(look(card("web", { action: "browse", url: "javascript:alert(1)" })).open?.url ?? "https://www.google.com").not.toMatch(/^javascript/);
      expect(look(card("web", { action: "browse" }))).toMatchObject({ page: true, lines: expect.arrayContaining([["Empieza en", "https://www.google.com/search?q=pan"]]) });
    });
    it("neither searches nor enters without that card", async () => {
      expect(await ask("web", { search: "pan" })).toMatch(/permiso/);
      expect(await ask("web", { view: "v1", enter: [1] })).toMatch(/permiso/);
      expect(app.host!.open).not.toHaveBeenCalled();
    });
    it("searches and enters a link in front of the person", async () => {
      vi.mocked(app.host!.open).mockResolvedValue(RESULTS);
      expect(await alone({ search: "pan" })).toContain("[1] enlace «Pan de campo» → https://a.com/pan");
      expect(app.host!.open).toHaveBeenLastCalledWith("https://www.google.com/search?q=pan");
      await alone({ view: "v1", enter: [1] });
      expect(app.host!.open).toHaveBeenLastCalledWith("https://a.com/pan");
      expect(app.host!.press).not.toHaveBeenCalled();
    });
    it("reads several links at once", async () => {
      vi.mocked(app.host!.apart).mockResolvedValue([{ url: "https://a.com/pan", title: "Pan", text: `${"a".repeat(9000)}` }, { url: "https://b.com/manchas", error: "No cargó." }]);
      const said = await alone({ view: "v1", enter: [1, 2] });
      expect(app.host!.apart).toHaveBeenCalledExactlyOnceWith(["https://a.com/pan", "https://b.com/manchas"]);
      expect(said).toMatch(/Pan · https:\/\/a\.com\/pan/);
      expect(said).toContain("https://b.com/manchas: No cargó.");
      expect(said.length).toBeLessThan(16_000);
    });
    it.each([
      [[3], /tarjeta/], [[4], /tarjeta/], [[5], /tarjeta/], [[6], /no es un enlace/], [[99], /no está en la página/], [[], /Falta/], [[1, 2, 1, 2, 1, 2], /Pan/],
    ])("does not enter %j by itself when it could do something else", async (enter, why) => {
      vi.mocked(app.host!.apart).mockResolvedValue([{ url: "https://a.com/pan", title: "Pan", text: "x" }]);
      const said = await Promise.resolve(alone({ view: "v1", enter })).catch((e: Error) => e.message);
      expect(said).toMatch(why);
      expect(app.host!.open).not.toHaveBeenCalled();
    });
    it.each([
      "https://a.com/users/sign_out", "https://a.com/log_out", "https://a.com/#/logout", "https://a.com/deleteAccount", "https://a.com/x?action=delete",
      "https://a.com/unsubscribe-from-all-emails", "https://a.com/delete-my-account-now", "https://a.com/remove-item-12-from-the-cart", "https://a.com/please-log-out-of-this-session", "https://a.com/post/1/like", "https://a.com/subscribe",
      "http://localhost./admin", "http://router.lan/reboot", "http://router/x", "http://nas.local/x",
    ])("does not enter %s", async (url) => {
      vi.mocked(app.host!.seen).mockReturnValue({ ...RESULTS, items: [{ n: 1, kind: "link", label: "x", url }] });
      await expect(alone({ view: "v1", enter: [1] })).rejects.toThrow(/tarjeta/);
      expect(app.host!.open).not.toHaveBeenCalled();
    });
    it.each([["Unsubscribe", false], ["Darse de baja", false], ["Click here to unsubscribe", false], ["Cómo darse de baja de una web", true], ["How to remove stains", true]])("«%s» of another site: %s", async (label, enters) => {
      vi.mocked(app.host!.seen).mockReturnValue({ ...RESULTS, items: [{ n: 1, kind: "link", label, url: "https://correo.com/how-to-remove-old-stains/8f3a" }] });
      vi.mocked(app.host!.open).mockResolvedValue(RESULTS);
      await Promise.resolve(alone({ view: "v1", enter: [1] })).catch(() => undefined);
      expect(vi.mocked(app.host!.open).mock.calls).toHaveLength(enters ? 1 : 0);
    });
    it("does not press what subscribes in its own site", async () => {
      vi.mocked(app.host!.seen).mockReturnValue({ ...RESULTS, items: [{ n: 1, kind: "link", label: "Suscribirme", url: "https://www.google.com/a1" }] });
      await expect(alone({ view: "v1", enter: [1] })).rejects.toThrow(/tarjeta/);
    });
    it("shows the whole text it searches, without what is not seen", () => {
      expect(look(card("web", { action: "browse", search: "pan\u202E\u200B casero" })).lines).toContainEqual(["Buscar", "pan casero"]);
    });
    it("also works by copy and paste, in the conversation that has the card", async () => {
      vi.spyOn(AppConfig, "get_chat_access").mockReturnValue({ web: true });
      vi.mocked(app.host!.open).mockResolvedValue(RESULTS);
      const body = { action: "browse", search: "pan" };
      const asks = '```web-consulta\n{"search":"pan de centeno"}\n```';
      const talk = [`Lo busco.\n\n\`\`\`web-action\n${JSON.stringify(body)}\n\`\`\``];
      expect((await r.chat_lookup!(asks, undefined, talk)).text).toMatch(/permiso/);
      r.chat_action_apply!(card("web", body));
      expect((await r.chat_lookup!(asks, undefined, ["Otra charla."])).text).toMatch(/permiso/);
      expect((await r.chat_lookup!(asks, undefined, talk)).text).toContain("Pan de campo");
    });
    it("respects what the person blocked, and does not trust another page", async () => {
      const store = new WebStore(dir);
      const rules = store.restrictions();
      rules.blocked_domains = ["a.com"];
      store.saveRestrictions(rules);
      await expect(alone({ view: "v1", enter: [1] })).rejects.toThrow();
      await expect(alone({ view: "otra", enter: [1] })).rejects.toThrow(/cambió/);
      expect(app.host!.open).not.toHaveBeenCalled();
    });
    it("goes on in DuckDuckGo when Google asks whether it is a robot", async () => {
      const wall: HostPage = { ...PAGE, items: [], url: `https://www.google.com/sorry/index?continue=${encodeURIComponent("https://www.google.com/search?q=pan+casero")}&q=xx` };
      const duck: HostPage = { ...RESULTS, url: "https://duckduckgo.com/?q=pan+casero" };
      vi.mocked(app.host!.page).mockResolvedValue(wall);
      vi.mocked(app.host!.open).mockResolvedValue(duck);
      // Not a search of the chat: the person sees to it.
      expect(await ask("web", { page: "abierta" })).toMatch(/robot/);
      expect(app.host!.open).not.toHaveBeenCalled();
      r.chat_action_apply!(card("web", { action: "search", text: "pan casero" }));
      expect(await ask("web", { page: "abierta" })).toMatch(/duckduckgo\.com/);
      expect(app.host!.open).toHaveBeenCalledExactlyOnceWith("https://duckduckgo.com/?q=pan+casero");
      // And does not try Google again for a while.
      expect(look(card("web", { action: "search", text: "otra" })).open.url).toBe("https://duckduckgo.com/?q=otra");
    });
    it("searches where the person chose", () => {
      r.web_search_engine!("duckduckgo");
      expect(look(card("web", { action: "search", text: "pan" })).open.url).toBe("https://duckduckgo.com/?q=pan");
      expect(() => r.web_search_engine!("malo")).toThrow();
      expect(r.web_search_engine!()).toBe("duckduckgo");
      r.web_search_engine!("google");
    });
  });
  it("saves and removes bookmarks, and takes it back", async () => {
    const add = card("web", { action: "add_bookmark", title: "Pan", url: "https://x.com/pan" });
    r.chat_action_apply!(add);
    expect(await ask("web", { bookmarks: "pan" })).toMatch(/https:\/\/x\.com\/pan/);
    const remove = card("web", { action: "remove_bookmark", bookmark: "Pan" });
    r.chat_action_apply!(remove);
    expect(new WebStore(dir).bookmarks()).toEqual([]);
    r.chat_action_undo!(remove);
    expect(new WebStore(dir).bookmarks()).toHaveLength(1);
    r.chat_action_undo!(add);
    expect(new WebStore(dir).bookmarks()).toEqual([]);
  });
});
