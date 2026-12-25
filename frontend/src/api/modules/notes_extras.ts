import * as fs from "node:fs";
import * as path from "node:path";
import { ApiError } from "../../core/errors.js";
import { listTemplates } from "../../core/templates.js";
import { AppConfig } from "../appConfig.js";
import { AppState } from "../appState.js";

export function isInsideOrRoot(root: string, child: string): boolean {
  try {
    const rel = path.relative(root, path.resolve(child));
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  } catch {
    return false;
  }
}

export function dailyFolder(root: string): string {
  const folder = AppConfig.get_daily_notes_dir(root);
  return isInsideOrRoot(root, folder) ? folder : path.join(root, "Diario");
}

/** Where the notes module keeps its folders and templates: the settings of the app and the chat read them too. */
export function notesExtrasApi(app: AppState) {
  function templatesDir(): string {
    return AppConfig.get_templates_dir(app.root);
  }

  const dailyDir = (): string => dailyFolder(app.root);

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
  };
}
