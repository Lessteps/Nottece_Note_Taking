import * as fs from "node:fs";
import * as path from "node:path";
import { block, counted, lines, listed, numberOf, objectOf, plain, requiredText, says, textOf, unknownAction, type AssistantSkill } from "../../core/assistantSkill.js";
import { CHANGED_LATER } from "../../core/changeSet.js";
import { ApiError } from "../../core/errors.js";
import type { AppState } from "../appState.js";
import { notesApi } from "../modules/notes.js";
import { invalidateVaultCaches } from "../vaultInvalidate.js";

const SHOWN = 60;
const MAX_TEXT = 200_000;
/** What fits in one answer, and the notes read before letting the app breathe. */
const PART = 14_000;
const BATCH = 200;

/** What a note was and what the action left: enough to take it back without reading the whole vault. */
interface NoteChange { path: string; before: string | null; after: string }
/** Where a note was and where it is now, the trash included. */
interface NoteMove { from: string; to: string }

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

  const noteAt = (value: unknown): { rel: string; abs: string } => {
    const rel = requiredText(value, "Falta decir en qué nota.", 400);
    const abs = app.resolve(rel);
    if (path.extname(abs).toLowerCase() !== ".md" || !fs.statSync(abs).isFile()) throw new ApiError(`«${rel}» no es una nota.`);
    return { rel: app.rel(abs), abs };
  };
  const folderAt = (value: unknown): string => {
    const folder = textOf(value, 400).replace(/^\/+|\/+$/g, "");
    if (!fs.statSync(app.resolve(folder, { allowRoot: true })).isDirectory()) throw new ApiError(`«${folder}» no es una carpeta.`);
    return folder;
  };
  const titleOf = (value: unknown): string => {
    const title = requiredText(value, "La nota necesita un título.", 120);
    if (/[\\/:*?"<>|]/.test(title) || title.startsWith(".")) throw new ApiError("Ese título no sirve como nombre de archivo.");
    return title;
  };

  /** Every note of the vault, the last changed first. */
  const newest = async (): Promise<Array<{ rel: string; text: string; title: string }>> => {
    const at = (p: string): number => fs.statSync(p, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    return (await app.service.index.ensureReadyAsync())
      .map((n) => ({ rel: app.rel(n.path), text: n.text, title: n.title, at: at(n.path) }))
      .filter((n) => n.at && !n.rel.split("/").some((part) => part.startsWith(".")))
      .sort((a, b) => b.at - a.at);
  };

  const read = async (wanted: string, part: number): Promise<string> => {
    const there = app.resolve(wanted, { mustExist: false });
    const rel = fs.existsSync(there) ? wanted : (await api.resolve_link(wanted)).path;
    if (!rel) throw new ApiError(`No se encontró «${wanted.slice(0, 80)}».`);
    const raw = String(api.read_note(rel).raw ?? "");
    const parts = Math.max(1, Math.ceil(raw.length / PART));
    if (part > parts) throw new ApiError(`Esa nota solo tiene ${counted(parts, "parte", "partes")}.`);
    return `${rel}${parts > 1 ? ` (parte ${part} de ${parts})` : ""}\n\n${raw.slice((part - 1) * PART, part * PART) || "La nota está vacía."}`;
  };

  const search = async (text: string): Promise<string> => {
    const notes = await newest();
    const found: string[] = [];
    for (let i = 0; i < notes.length; i++) {
      if (i % BATCH === BATCH - 1) await new Promise((next) => setImmediate(next));
      const n = notes[i]!;
      if (!says(text, n.rel, n.text)) continue;
      const words = plain(text).split(" ");
      // The lines with most of what was asked for, in their order.
      const rows = n.text.split(/\r?\n/).map((line, no) => ({ line: line.trim(), no, hits: words.filter((w) => plain(line).includes(w)).length }));
      const best = rows.filter((x) => x.hits).sort((a, b) => b.hits - a.hits || a.no - b.no).slice(0, 3).sort((a, b) => a.no - b.no);
      found.push(`${n.rel}${best.length ? `: ${best.map((x) => x.line.slice(0, 200)).join(" … ")}` : ""}`);
    }
    if (found.length) return listed(counted(found.length, "nota", "notas"), found, 40);
    // What its own search understands: tag:, path:, "a phrase".
    const hits = (await api.search(text, 60)).map((h) => `${h.path}: ${h.line}`);
    return listed("Notas", hits, 40) || "No hay notas así.";
  };

  const goBack = ({ from, to }: NoteMove): void => {
    const source = path.join(app.root, ...to.split("/"));
    const target = app.resolve(from, { mustExist: false });
    if (!fs.existsSync(source) || fs.existsSync(target)) throw new ApiError("La nota ya no está donde quedó, o hay otra en su lugar.");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.renameSync(source, target);
    app.service.index.forget(source);
    app.service.index.update(target, fs.readFileSync(target, "utf8"));
    invalidateVaultCaches(app.root);
  };

  return {
    id: "notas",
    name: "Notas",
    sees: "El contenido de cualquier nota de tu vault.",
    fence: "notas-action",
    // Notes are the whole vault, so their changes are given as data instead of being looked for.
    writes: [],
    context() {
      const list = folders();
      return list.length ? `Carpetas: ${list.join(", ")}.` : "Todavía no hay carpetas.";
    },
    asks: [
      "Buscar en el contenido de todas sus notas:",
      block("notas-consulta", { text: "presupuesto viaje" }),
      "Leer una nota entera (si es larga, \"part\" es la parte):",
      block("notas-consulta", { note: "Carpeta/Nota.md", part: 1 }),
      "Las notas de una carpeta, o sin nada, las últimas que cambió:",
      block("notas-consulta", { folder: "" }),
    ].join("\n"),
    async ask(q) {
      if (textOf(q.note ?? q.path, 400)) return read(textOf(q.note ?? q.path, 400), numberOf(q.part, "La parte", { min: 1, max: 10_000 }) || 1);
      if (textOf(q.text)) return search(textOf(q.text));
      const folder = folderAt(q.folder);
      const list = (await newest()).filter((n) => !folder || n.rel.startsWith(`${folder}/`)).map((n) => n.rel);
      return listed(folder ? `Notas de ${folder}` : "Notas, la última que cambió primero", list, 150) || "No hay notas ahí.";
    },
    guide: [
      "Crear una nota en Markdown (\"folder\" es una carpeta de la lista; vacía es la raíz):",
      block("notas-action", { action: "create_note", title: "Ideas del viaje", folder: "", content: "# Ideas del viaje\n\nTexto." }),
      "Añadir texto al final de una nota que ya existe:",
      block("notas-action", { action: "append_note", path: "Carpeta/Nota.md", content: "Texto nuevo." }),
      "Cambiar un texto de una nota (léela antes: \"find\" es el texto exacto, una sola vez en la nota):",
      block("notas-action", { action: "edit_note", path: "Carpeta/Nota.md", find: "texto que está", replace: "texto corregido" }),
      "Mover, renombrar o, solo si lo pide, borrar una nota:",
      block("notas-action", { action: "move_note", path: "Carpeta/Nota.md", folder: "Otra carpeta" }),
      block("notas-action", { action: "rename_note", path: "Carpeta/Nota.md", title: "Nuevo título" }),
      block("notas-action", { action: "delete_note", path: "Carpeta/Nota.md" }),
    ].join("\n"),
    prepare(p) {
      const n = objectOf(p.note, p);
      const content = String(n.content ?? "").slice(0, MAX_TEXT);
      switch (p.action) {
        case "create_note": {
          const title = titleOf(n.title);
          const folder = folderAt(n.folder);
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
          const { rel, abs } = noteAt(n.path);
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
        case "edit_note": {
          const { rel, abs } = noteAt(n.path);
          const find = String(n.find ?? "").slice(0, MAX_TEXT);
          const replace = String(n.replace ?? "").slice(0, MAX_TEXT);
          if (!find.trim()) throw new ApiError("Falta decir qué texto se cambia.");
          const times = fs.readFileSync(abs, "utf8").split(find).length - 1;
          if (!times) throw new ApiError("Ese texto no está en la nota.");
          if (times > 1) throw new ApiError("Ese texto está varias veces en la nota: hace falta un trozo más largo.");
          return {
            title: "Cambiar un texto de la nota",
            lines: lines(["Nota", rel], ["Antes", find], ["Después", replace.trim() || "(se quita)"]),
            run: (): NoteChange => {
              const before = fs.readFileSync(abs, "utf8");
              const after = before.split(find).join(replace);
              api.write_note(rel, after);
              return { path: rel, before, after };
            },
          };
        }
        case "move_note": {
          const { rel } = noteAt(n.path);
          const folder = folderAt(n.folder);
          if (path.posix.dirname(rel) === (folder || ".")) throw new ApiError("La nota ya está en esa carpeta.");
          return { title: "Mover nota", lines: lines(["Nota", rel], ["A la carpeta", folder || "Raíz"]), run: (): NoteMove => ({ from: rel, to: api.move(rel, folder).path }) };
        }
        case "rename_note": {
          const { rel } = noteAt(n.path);
          const title = titleOf(n.title);
          return { title: "Renombrar nota", lines: lines(["Nota", rel], ["Nuevo título", title]), run: (): NoteMove => {
            const to = api.rename(rel, title).path;
            if (to === rel) throw new ApiError("Ya hay una nota con ese título.");
            return { from: rel, to };
          } };
        }
        case "delete_note": {
          const { rel } = noteAt(n.path);
          return { title: "Borrar nota", danger: true, lines: lines(["Nota", rel]), run: (): NoteMove => ({ from: rel, to: api.delete(rel).trash }) };
        }
        default: return unknownAction(p.action);
      }
    },
    undo(change: NoteChange | NoteMove) {
      if ("from" in change) return goBack(change);
      const abs = app.resolve(change.path, { mustExist: false });
      if (!fs.existsSync(abs) || fs.readFileSync(abs, "utf8") !== change.after) throw new ApiError(CHANGED_LATER);
      if (change.before === null) api.delete(change.path);
      else api.write_note(change.path, change.before);
    },
  };
}
