import * as fs from "node:fs";
import * as path from "node:path";
import { ApiError } from "../../core/errors.js";
import { openOrCreateToday } from "../../core/dailyNotes.js";
import { listTemplates, readAndExpand } from "../../core/templates.js";
import { TagIndex } from "../../core/tagIndex.js";
import { AppConfig } from "../appConfig.js";
import { AppState } from "../appState.js";
import { oneLine } from "../common.js";
import { writeText } from "../../core/store.js";

export const MAX_TEMPLATE_BYTES = 512 * 1024;
const TAG_RE = /^[A-Za-z0-9_/\-]{1,80}$/;

function isInsideOrRoot(root: string, child: string): boolean {
  try {
    const rel = path.relative(root, path.resolve(child));
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  } catch {
    return false;
  }
}

export function notesExtrasApi(app: AppState) {
  function templatesDir(): string {
    return AppConfig.get_templates_dir(app.root);
  }

  function dailyDir(): string {
    const folder = AppConfig.get_daily_notes_dir(app.root);
    return isInsideOrRoot(app.root, folder) ? folder : path.join(app.root, "Diario");
  }

  /** A folder of the vault as the user writes it. It may not exist yet: it is created when it is needed. */
  function folderOf(value: unknown): string {
    const folder = app.resolve(value, { mustExist: false });
    if (fs.existsSync(folder) && !fs.statSync(folder).isDirectory()) throw new ApiError("Eso es un archivo, no una carpeta.");
    return app.rel(folder);
  }

  function noteSettings() {
    const { folder, templates } = templatesList();
    const template = AppConfig.get_daily_notes_template(app.root);
    const known = template && templates.find((t) => path.join(templatesDir(), t.name) === template);
    return { daily_folder: app.rel(dailyDir()), templates_folder: folder, daily_template: known ? known.name : "", templates };
  }

  function templatePath(name: string): string {
    const cleanName = String(name || "");
    const folder = templatesDir();
    for (const p of listTemplates(folder)) {
      if (path.basename(p) === cleanName) {
        const stat = fs.statSync(p);
        if (stat.size > MAX_TEMPLATE_BYTES) {
          throw new ApiError("La plantilla es demasiado grande.");
        }
        return p;
      }
    }
    throw new ApiError("Esa plantilla no existe.");
  }

  function templatesList() {
    const folder = templatesDir();
    return {
      folder: isInsideOrRoot(app.root, folder) ? app.rel(folder) : folder,
      templates: listTemplates(folder).map((p) => ({
        name: path.basename(p),
        title: path.parse(p).name,
      })),
    };
  }

  function tagIndex(): TagIndex {
    const idx = TagIndex.forVault(app.service.index);
    idx.build(app.service.index.notes(true));
    return idx;
  }

  return {
    templates_list: templatesList,

    /** Where the daily notes and the templates of this vault are. */
    note_settings: noteSettings,

    note_settings_set(patch: { daily_folder?: unknown; templates_folder?: unknown; daily_template?: unknown }) {
      const folders = { ...AppConfig.get_note_folders(app.root) };
      if (patch?.daily_folder !== undefined) folders.daily = folderOf(patch.daily_folder);
      if (patch?.templates_folder !== undefined) {
        const templates = folderOf(patch.templates_folder);
        if (path.join(app.root, templates) !== templatesDir()) folders.template = ""; // it was in the other folder
        folders.templates = templates;
      }
      if (patch?.daily_template !== undefined) {
        const template = String(patch.daily_template);
        const dir = folders.templates ? path.join(app.root, folders.templates) : templatesDir();
        if (template && !listTemplates(dir).some((p) => path.basename(p) === template)) throw new ApiError("Esa plantilla no existe.");
        folders.template = template;
      }
      AppConfig.set_note_folders(app.root, folders);
      return noteSettings();
    },

    template_text(name: string, title = "") {
      const p = templatePath(name);
      return {
        text: readAndExpand(p, { title: oneLine(title, 200) }),
      };
    },

    note_from_template(name: string, title: string, folderRel = "") {
      const cleanTitle = oneLine(title, 200);
      if (!cleanTitle) {
        throw new ApiError("El título está vacío.");
      }
      const text = readAndExpand(templatePath(name), { title: cleanTitle });
      const folder = app.resolve(folderRel, { allowRoot: true });
      if (!fs.statSync(folder).isDirectory()) {
        throw new ApiError("No es una carpeta.");
      }
      const note = app.vault.createNote(cleanTitle, folder);
      writeText(note.path, text);
      app.service.index.update(note.path, text);
      return { path: app.rel(note.path) };
    },

    daily_note() {
      const folder = dailyDir();
      let tmpl = AppConfig.get_daily_notes_template(app.root);
      if (tmpl !== null && tmpl !== undefined) {
        try {
          const stat = fs.statSync(tmpl);
          if (!stat.isFile() || stat.size > MAX_TEMPLATE_BYTES) {
            tmpl = null;
          }
        } catch {
          tmpl = null;
        }
      }
      const notePath = openOrCreateToday(app.root, folder, tmpl);
      return { path: app.rel(notePath) };
    },

    tags_list() {
      return tagIndex()
        .allTagsSorted()
        .map(([tag, count]) => ({ tag, count }));
    },

    tag_notes(tag: string) {
      const cleanTag = String(tag || "").replace(/^#+/, "");
      if (!TAG_RE.test(cleanTag)) {
        throw new ApiError("Etiqueta inválida.");
      }
      const out: Array<{ path: string; title: string }> = [];
      for (const p of tagIndex().pathsForTag(cleanTag)) {
        if (isInsideOrRoot(app.root, p)) {
          out.push({
            path: app.rel(p),
            title: path.parse(p).name,
          });
        }
      }
      return out.sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()));
    },
  };
}
