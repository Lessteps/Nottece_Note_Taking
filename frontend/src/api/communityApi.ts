// What a community module can ask of the app. Everything it sends is untrusted.

import * as path from "node:path";
import { ApiError } from "../core/errors.js";
import { loadJson, writeJson } from "../core/store.js";
import type { CommunityEntry, CommunityPermission } from "../lib/community.js";
import type { AppState } from "./appState.js";
import { communityDataDir } from "./moduleData.js";
import { notesApi } from "./modules/notes.js";

const MAX_STORAGE = 5 * 1024 * 1024;
const MAX_NOTE = 1024 * 1024;
/** Notes a module may create per minute: a broken or hostile one must not flood the vault. */
const NOTES_PER_MINUTE = 20;

/** Only what is visible in the note list: no hidden folder, and only Markdown. */
function visibleNote(value: unknown): string {
  if (typeof value !== "string" || !/\.md$/i.test(value) || value.split(/[\\/]/).some((part) => part.startsWith("."))) throw new ApiError("Esa nota no existe.");
  return value;
}

/** One per open module. `module` says what the user accepted. */
export function createCommunityApi(app: AppState, module: CommunityEntry, now: () => number = Date.now): (method: unknown, args: unknown) => unknown {
  const notes = notesApi(app);
  const created: number[] = [];
  const need = (permission: CommunityPermission): void => {
    if (!module.permissions.includes(permission)) throw new ApiError(`El módulo no tiene el permiso ${permission}.`);
  };
  const store = (): string => path.join(app.root, communityDataDir(module.id), "datos.json");

  const methods: Record<string, (...args: unknown[]) => unknown> = {
    "storage.get": () => loadJson(store()),
    "storage.set": (value) => {
      const text = JSON.stringify(value);
      if (text === undefined) throw new ApiError("Solo se puede guardar JSON.");
      if (Buffer.byteLength(text) > MAX_STORAGE) throw new ApiError("Los datos del módulo superan el máximo (5 MB).");
      writeJson(store(), value);
      return true;
    },
    "notes.list": async () => {
      need("notes:read");
      return (await notes.note_index(20_000)).map(({ path: rel, title }) => ({ path: rel, title }));
    },
    "notes.read": (rel) => {
      need("notes:read");
      const { path: at, title, raw } = notes.read_note(visibleNote(rel));
      return { path: at, title, content: raw };
    },
    "notes.create": (title, content) => {
      need("notes:create");
      if (typeof title !== "string" || !title.trim() || title.length > 120 || /[\\/\p{Cc}]/u.test(title) || title.trim().startsWith(".")) throw new ApiError("Título inválido.");
      if (typeof content !== "string" || Buffer.byteLength(content) > MAX_NOTE) throw new ApiError("Contenido inválido.");
      const minuteAgo = now() - 60_000;
      while (created.length && created[0]! <= minuteAgo) created.shift();
      if (created.length >= NOTES_PER_MINUTE) throw new ApiError("El módulo está creando demasiadas notas. Espera un minuto.");
      created.push(now());
      const { path: rel } = notes.create_note(title.trim());
      notes.write_note(rel, content);
      return { path: rel };
    },
  };

  return (method, args) => {
    if (typeof method !== "string" || !Object.hasOwn(methods, method) || !Array.isArray(args)) throw new ApiError("Operación desconocida.");
    return methods[method]!(...args);
  };
}
