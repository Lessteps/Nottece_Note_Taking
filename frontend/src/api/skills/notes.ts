import * as fs from "node:fs";
import * as path from "node:path";
import { block, lines, objectOf, requiredText, textOf, unknownAction, type AssistantSkill } from "../../core/assistantSkill.js";
import { CHANGED_LATER } from "../../core/changeSet.js";
import { ApiError } from "../../core/errors.js";
import type { AppState } from "../appState.js";
import { notesApi } from "../modules/notes.js";

const SHOWN = 60;
const MAX_TEXT = 200_000;

/** What a note was and what the action left: enough to take it back without reading the whole vault. */
interface NoteChange { path: string; before: string | null; after: string }

export function notesSkill(app: AppState): AssistantSkill {
  const api = notesApi(app);

  const folders = (): string[] => {
    const out: string[] = [];
    const visit = (rel: string, depth: number): void => {
      for (const e of app.service.childrenOf(app.resolve(rel, { allowRoot: true }))) {
        if (e.type !== "folder" || out.length >= SHOWN) continue;
        const folder = app.rel(e.path);
        out.push(folder);
        if (depth < 2) visit(folder, depth + 1);
      }
    };
    visit("", 1);
    return out;
  };

  return {
    id: "notas",
    name: "Notas",
    fence: "notas-action",
    // Notes are the whole vault, so their changes are given as data instead of being looked for.
    writes: [],
    context() {
      const list = folders();
      return list.length ? `Carpetas: ${list.join(", ")}.` : "Todavía no hay carpetas.";
    },
    guide: [
      "Crear una nota en Markdown (\"folder\" es una carpeta de la lista; vacía es la raíz):",
      block("notas-action", { action: "create_note", title: "Ideas del viaje", folder: "", content: "# Ideas del viaje\n\nTexto." }),
      "Añadir texto al final de una nota que ya existe:",
      block("notas-action", { action: "append_note", path: "Carpeta/Nota.md", content: "Texto nuevo." }),
    ].join("\n"),
    prepare(p) {
      const n = objectOf(p.note, p);
      const content = String(n.content ?? "").slice(0, MAX_TEXT);
      switch (p.action) {
        case "create_note": {
          const title = requiredText(n.title, "La nota necesita un título.", 120);
          if (/[\\/:*?"<>|]/.test(title) || title.startsWith(".")) throw new ApiError("Ese título no sirve como nombre de archivo.");
          const folder = textOf(n.folder, 400).replace(/^\/+|\/+$/g, "");
          const dir = app.resolve(folder, { allowRoot: true });
          if (!fs.statSync(dir).isDirectory()) throw new ApiError(`«${folder}» no es una carpeta.`);
          return {
            title: "Nueva nota",
            lines: lines(["Nota", title], ["Carpeta", folder || "Raíz"], ["Contenido", content]),
            run: (): NoteChange => {
              const made = api.create_note(title, folder).path;
              if (content.trim()) api.write_note(made, `${content.trimEnd()}\n`);
              return { path: made, before: null, after: fs.readFileSync(app.resolve(made), "utf8") };
            },
          };
        }
        case "append_note": {
          const rel = requiredText(n.path, "Falta decir en qué nota.", 400);
          const abs = app.resolve(rel);
          if (path.extname(abs).toLowerCase() !== ".md") throw new ApiError("Solo se puede añadir texto a una nota.");
          if (!content.trim()) throw new ApiError("Falta el texto que se añade.");
          return {
            title: "Añadir a la nota",
            lines: lines(["Nota", rel], ["Texto", content]),
            run: (): NoteChange => {
              const before = fs.readFileSync(abs, "utf8");
              const after = `${before.trimEnd()}\n\n${content.trimEnd()}\n`;
              api.write_note(rel, after);
              return { path: rel, before, after };
            },
          };
        }
        default: return unknownAction(p.action);
      }
    },
    undo(change: NoteChange) {
      const abs = app.resolve(change.path, { mustExist: false });
      if (!fs.existsSync(abs) || fs.readFileSync(abs, "utf8") !== change.after) throw new ApiError(CHANGED_LATER);
      if (change.before === null) api.delete(change.path);
      else api.write_note(change.path, change.before);
    },
  };
}
