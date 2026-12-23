import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommunityEntry } from "../lib/community.js";
import { AppState } from "./appState.js";
import { createCommunityApi } from "./communityApi.js";
import { parseCatalog, parseEntry } from "./communityCatalog.js";
import { CommunityModules } from "./communityModules.js";
import { moduleDataSummary, trashModuleData } from "./moduleData.js";
import { deleteTrashed, readTrash, restoreTrashed } from "./moduleTrash.js";

const REPO = path.resolve(import.meta.dirname, "../../../community-modules");
const sha = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
const entry = (version: string, page: string, permissions: string[] = []) => ({
  id: "mis-ideas", name: "Mis ideas", description: "Apunta ideas.", author: "Ana", version, permissions,
  file: `mis-ideas/mis-ideas-${version}.html`, byteLength: Buffer.byteLength(page), sha256: sha(page),
}) as CommunityEntry;

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv-community-")); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe("catalog", () => {
  const good = entry("1.0.0", "<p>1");
  it("every module published in the repository is the approved file", () => {
    const text = fs.readFileSync(path.join(REPO, "catalog.json"), "utf8");
    const { modules, blocked } = parseCatalog(text);
    const raw = JSON.parse(text) as { modules: unknown[]; blocked: unknown[] };
    expect(modules).toEqual(raw.modules);
    expect(blocked).toEqual(raw.blocked);
    for (const m of modules) {
      const bytes = fs.readFileSync(path.join(REPO, m.file));
      expect([m.file, bytes.length, sha(bytes)]).toEqual([m.file, m.byteLength, m.sha256]);
    }
  });
  it.each([
    { id: "../x" }, { id: "finanzas" }, { id: "Mis-Ideas" }, { name: " x" }, { name: "a\u202eb" }, { author: "" }, { description: "x".repeat(301) },
    { version: "1.0" }, { file: "mis-ideas/../../x.html" }, { file: "https://example.com/a.html" }, { permissions: ["files:all"] },
    { permissions: ["notes:read", "notes:read"] }, { permissions: ["constructor"] }, { byteLength: 0 }, { byteLength: 2 ** 21 }, { sha256: "abc" },
  ])("leaves out an entry with %j", (wrong) => {
    expect(parseEntry(good)).toEqual(good);
    expect(parseEntry({ ...good, ...wrong })).toBeNull();
  });
  it("a repeated id does not replace the first one, and what is not a catalog is refused", () => {
    expect(parseCatalog(JSON.stringify({ format: 1, modules: [good, entry("2.0.0", "x"), 3], blocked: ["x"] }))).toEqual({ modules: [good], blocked: [] });
    expect(() => parseCatalog("{}")).toThrow();
  });
});

describe("installing", () => {
  let files: Record<string, string>;
  let changed: string[];
  const publish = (modules: CommunityEntry[], blocked: string[] = []) => { files["catalog.json"] = JSON.stringify({ format: 1, modules, blocked }); };
  const open = () => new CommunityModules(dir, async (file) => {
    if (files[file] === undefined) throw new Error("offline");
    return Buffer.from(files[file]);
  }, (id) => changed.push(id));
  const v1 = entry("1.0.0", "<p>1");
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    changed = [];
    files = { [v1.file]: "<p>1" };
    publish([v1]);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("installs what was shown, keeps it without connection and uninstalls it", async () => {
    const store = open();
    expect((await store.refresh()).modules).toMatchObject([{ status: "missing", canOpen: false }]);
    expect(store.page("mis-ideas")).toBeNull();
    await expect(store.install("mis-ideas", sha("other"))).rejects.toThrow("cambió");
    await store.install("mis-ideas", v1.sha256);
    files = {};
    const later = open();
    expect(await later.refresh()).toMatchObject({ offline: true, modules: [{ status: "active", canOpen: true }] });
    expect(later.page("mis-ideas")?.toString()).toBe("<p>1");
    later.uninstall("mis-ideas");
    expect(later.page("mis-ideas")).toBeNull();
    expect(open().list()).toMatchObject([{ status: "missing" }]);
    expect(changed).toEqual(["mis-ideas", "mis-ideas"]);
  });
  it("refuses a download that is not the approved file, and a stored file that changed", async () => {
    const store = open();
    await store.refresh();
    files[v1.file] = "<p>2";
    await expect(store.install("mis-ideas", v1.sha256)).rejects.toThrow("no es el que se aprobó");
    expect(store.running("mis-ideas")).toBeNull();
    files[v1.file] = "<p>1";
    await store.install("mis-ideas", v1.sha256);
    fs.writeFileSync(path.join(dir, "mis-ideas.html"), "<p>9");
    expect(store.page("mis-ideas")).toBeNull();
  });
  it("updates on its own, except when the new version asks for more", async () => {
    const store = open();
    await store.refresh();
    await store.install("mis-ideas", v1.sha256);
    const v2 = entry("1.1.0", "<p>22");
    const v3 = entry("1.2.0", "<p>333", ["notes:read"]);
    Object.assign(files, { [v2.file]: "<p>22", [v3.file]: "<p>333" });
    publish([v2]);
    expect((await store.refresh()).modules).toMatchObject([{ version: "1.1.0", status: "active" }]);
    publish([v3]);
    expect((await store.refresh()).modules).toMatchObject([{ version: "1.2.0", status: "outdated", canOpen: true, newPermissions: ["notes:read"] }]);
    expect(store.running("mis-ideas")).toMatchObject({ version: "1.1.0", permissions: [] });
    expect(store.page("mis-ideas")?.toString()).toBe("<p>22");
    await store.install("mis-ideas", v3.sha256);
    expect(store.running("mis-ideas")!.permissions).toEqual(["notes:read"]);
  });
  it("a withdrawn version stops opening, is closed, and stays blocked without connection", async () => {
    const store = open();
    await store.refresh();
    await store.install("mis-ideas", v1.sha256);
    changed = [];
    publish([], [v1.sha256]);
    expect((await store.refresh()).modules).toMatchObject([{ status: "blocked", canOpen: false }]);
    expect(changed).toEqual(["mis-ideas"]);
    files = {};
    expect(open().page("mis-ideas")).toBeNull();
    await expect(store.install("mis-ideas", v1.sha256)).rejects.toThrow();
  });
});

describe("what a module can do", () => {
  let app: AppState;
  let clock: number;
  const api = (...permissions: string[]) => createCommunityApi(app, entry("1.0.0", "x", permissions), () => clock);
  beforeEach(() => {
    clock = 1_000_000;
    app = new AppState(dir);
    fs.writeFileSync(path.join(app.root, "Diario.md"), "secreto");
    fs.mkdirSync(path.join(app.root, ".notevault", "x"), { recursive: true });
    fs.writeFileSync(path.join(app.root, ".notevault", "x", "a.md"), "interno");
  });

  it("without permissions it only keeps its own data", async () => {
    const call = api();
    expect(call("storage.get", [])).toBeNull();
    call("storage.set", [{ a: 1 }]);
    expect(call("storage.get", [])).toEqual({ a: 1 });
    expect(fs.existsSync(path.join(app.root, ".notevault/comunidad/mis-ideas/datos.json"))).toBe(true);
    await expect(async () => call("notes.list", [])).rejects.toThrow("permiso");
    expect(() => call("notes.read", ["Diario.md"])).toThrow("permiso");
    expect(() => call("notes.create", ["a", "b"])).toThrow("permiso");
    expect(() => call("storage.set", ["x".repeat(5 * 1024 * 1024)])).toThrow("máximo");
    for (const method of ["read_note", "constructor", "__proto__", 3]) expect(() => call(method, [])).toThrow("desconocida");
  });
  it("reads visible notes and nothing else", async () => {
    const call = api("notes:read");
    expect(await call("notes.list", [])).toEqual([{ path: "Diario.md", title: "Diario" }]);
    expect(call("notes.read", ["Diario.md"])).toMatchObject({ content: "secreto" });
    fs.writeFileSync(path.join(dir, "..", "nv-outside.md"), "fuera");
    for (const rel of [".notevault/x/a.md", "./.notevault/x/a.md", "../nv-outside.md", path.join(dir, "..", "nv-outside.md"), "/etc/passwd", "Diario.txt", null]) {
      expect(() => call("notes.read", [rel])).toThrow();
    }
    fs.rmSync(path.join(dir, "..", "nv-outside.md"));
  });
  it("creates notes without touching the ones there are, and not too many", () => {
    const call = api("notes:create");
    expect(call("notes.create", ["Diario", "nuevo"])).toEqual({ path: "Diario 1.md" });
    expect(fs.readFileSync(path.join(app.root, "Diario.md"), "utf8")).toBe("secreto");
    for (const title of ["../x", ".oculta", "", "a\nb", 3]) expect(() => call("notes.create", [title, ""])).toThrow("Título");
    for (let n = 0; n < 19; n++) call("notes.create", [`n${n}`, ""]);
    expect(() => call("notes.create", ["otra", ""])).toThrow("demasiadas");
    clock += 60_001;
    call("notes.create", ["otra", ""]);
  });
  it("its data goes to the trash, comes back and is deleted like that of any module", () => {
    expect(moduleDataSummary(app, "mis-ideas")).toBeNull();
    api()("storage.set", [{ a: 1 }]);
    expect(moduleDataSummary(app, "mis-ideas")).toMatchObject({ items: [{ path: ".notevault/comunidad/mis-ideas", files: 1 }] });
    trashModuleData(app, "mis-ideas");
    expect(api()("storage.get", [])).toBeNull();
    restoreTrashed(app, "mis-ideas", readTrash(app).modules[0]!.stamp);
    expect(api()("storage.get", [])).toEqual({ a: 1 });
    trashModuleData(app, "mis-ideas");
    deleteTrashed(app, "mis-ideas", readTrash(app).modules[0]!.stamp);
    expect(readTrash(app).modules).toEqual([]);
  });
});
