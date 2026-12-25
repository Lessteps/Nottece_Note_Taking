import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../core/errors.js";
import { todayIso } from "../../core/dates.js";
import { _setSettingsFileForTest, AppConfig } from "../appConfig.js";
import { AppState } from "../appState.js";
import { notesExtrasApi } from "./notes_extras.js";
import { notesSectionApi } from "./notesSection.js";

const extras = (app: AppState) => ({ ...notesExtrasApi(app), ...notesSectionApi(app) });

describe("notesExtrasApi", () => {
  let tmpDir: string;
  let outsideDir: string;
  let app: AppState;
  let api: ReturnType<typeof extras>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_extras_test_"));
    outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_out_test_"));

    const plantillasDir = path.join(tmpDir, "Plantillas");
    fs.mkdirSync(plantillasDir, { recursive: true });
    fs.writeFileSync(
      path.join(plantillasDir, "Clase.md"),
      "# {{title}}\nFecha: {{date}}\n",
      "utf-8"
    );

    vi.spyOn(AppConfig, "get_templates_dir").mockImplementation((root) =>
      path.join(root, "Plantillas")
    );
    vi.spyOn(AppConfig, "get_daily_notes_dir").mockImplementation((root) =>
      path.join(root, "Diario")
    );
    vi.spyOn(AppConfig, "get_daily_notes_template").mockReturnValue(null);

    app = new AppState(tmpDir);
    api = extras(app);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    try {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it("lists templates and expands template text", () => {
    const list = api.templates_list();
    const names = list.templates.map((t) => t.name);
    expect(names).toEqual(["Clase.md"]);

    const textRes = api.template_text("Clase.md", "Álgebra");
    expect(textRes.text).toContain("# Álgebra");
    expect(textRes.text).toContain(todayIso());

    expect(() => api.template_text("../secret.md")).toThrow(ApiError);
  });

  it("creates note from template", () => {
    const res = api.note_from_template("Clase.md", "Cálculo\nnext: x", "");
    const raw = fs.readFileSync(path.join(tmpDir, res.path), "utf-8");
    expect(raw.startsWith("# Cálculo next: x")).toBe(true);

    expect(() => api.note_from_template("Clase.md", "X", "../")).toThrow(ApiError);
    expect(() => api.note_from_template("Clase.md", "", "")).toThrow(ApiError);
  });

  it("daily_note is idempotent and confined to vault", () => {
    const a = api.daily_note().path;
    expect(a).toBe(`Diario/${todayIso()}.md`);

    fs.writeFileSync(path.join(tmpDir, a), "hola", "utf-8");
    expect(api.daily_note().path).toBe(a);
    expect(fs.readFileSync(path.join(tmpDir, a), "utf-8")).toBe("hola");

    vi.spyOn(AppConfig, "get_daily_notes_dir").mockReturnValue(outsideDir);
    expect(api.daily_note().path).toBe(a);
    expect(fs.readdirSync(outsideDir)).toHaveLength(0);
  });

  it("indexes tags and lists notes for a tag", () => {
    fs.writeFileSync(
      path.join(tmpDir, "a.md"),
      "---\ntags: [mate]\n---\nTexto #fisica\n",
      "utf-8"
    );
    fs.writeFileSync(
      path.join(tmpDir, "b.md"),
      "Nada #mate\n",
      "utf-8"
    );

    const tags = Object.fromEntries(
      api.tags_list().map((t) => [t.tag, t.count])
    );
    expect(tags["mate"]).toBe(2);
    expect(tags["fisica"]).toBe(1);

    const mateNotes = api.tag_notes("#mate").map((n) => n.title);
    expect(mateNotes).toEqual(["a", "b"]);

    expect(() => api.tag_notes("a b")).toThrow(ApiError);
  });
});

describe("where the daily notes and the templates go", () => {
  let dir: string;
  let app: AppState;
  let api: ReturnType<typeof extras>;
  const open = (name: string) => {
    fs.mkdirSync(path.join(dir, name), { recursive: true });
    app = new AppState(path.join(dir, name));
    api = extras(app);
  };
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "nv_note_settings_"));
    _setSettingsFileForTest(path.join(dir, "settings.json"));
    open("a");
    fs.mkdirSync(path.join(app.root, "Moldes"));
    fs.writeFileSync(path.join(app.root, "Moldes", "Día.md"), "# Hoy {{date}}\n");
  });
  afterEach(() => {
    _setSettingsFileForTest(null);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("starts with the usual folders and no template", () => {
    expect(api.note_settings()).toEqual({ daily_folder: "Diario", templates_folder: "Plantillas", daily_template: "", templates: [] });
  });

  it("creates the daily note in the chosen folder, from the chosen template", () => {
    expect(api.note_settings_set({ templates_folder: "Moldes" }).templates).toEqual([{ name: "Día.md", title: "Día" }]);
    expect(api.note_settings_set({ daily_folder: " Bitácora/2026/ ", daily_template: "Día.md" })).toMatchObject({ daily_folder: "Bitácora/2026", templates_folder: "Moldes", daily_template: "Día.md" });
    expect(api.daily_note().path).toBe(`Bitácora/2026/${todayIso()}.md`);
    expect(fs.readFileSync(path.join(app.root, "Bitácora/2026", `${todayIso()}.md`), "utf8")).toBe(`# Hoy ${todayIso()}\n`);
    expect(api.templates_list().folder).toBe("Moldes");
  });

  it("is kept for each vault", () => {
    api.note_settings_set({ daily_folder: "Bitácora", templates_folder: "Moldes", daily_template: "Día.md" });
    open("b");
    expect(api.note_settings()).toMatchObject({ daily_folder: "Diario", templates_folder: "Plantillas", daily_template: "" });
    open("a");
    expect(api.note_settings()).toMatchObject({ daily_folder: "Bitácora", daily_template: "Día.md" });
  });

  it.each(["../fuera", "/etc", ".notevault/x", ""])("does not accept «%s» as a folder", (folder) => {
    for (const key of ["daily_folder", "templates_folder"]) expect(() => api.note_settings_set({ [key]: folder })).toThrow(ApiError);
    expect(api.note_settings()).toMatchObject({ daily_folder: "Diario", templates_folder: "Plantillas" });
  });

  it("does not accept a file as a folder, nor a template that is not there", () => {
    fs.writeFileSync(path.join(app.root, "nota.md"), "x");
    expect(() => api.note_settings_set({ daily_folder: "nota.md" })).toThrow(ApiError);
    expect(() => api.note_settings_set({ daily_template: "../nota.md" })).toThrow(ApiError);
  });

  it("forgets the template when the folder of templates changes, and uses the plain note if it was deleted", () => {
    api.note_settings_set({ templates_folder: "Moldes", daily_template: "Día.md" });
    expect(api.note_settings_set({ templates_folder: "Plantillas" }).daily_template).toBe("");
    api.note_settings_set({ templates_folder: "Moldes", daily_template: "Día.md" });
    fs.rmSync(path.join(app.root, "Moldes", "Día.md"));
    expect(api.note_settings().daily_template).toBe("");
    expect(fs.readFileSync(path.join(app.root, api.daily_note().path), "utf8")).toContain("tags: []");
  });

  it("still reads the folders an older version had saved", () => {
    AppConfig.set_daily_notes_dir(path.join(app.root, "Viejo"));
    expect(api.note_settings().daily_folder).toBe("Viejo");
  });
});
