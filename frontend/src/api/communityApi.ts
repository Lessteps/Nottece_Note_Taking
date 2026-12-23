// What a community module can ask of the app. Everything it sends is untrusted.

import * as fs from "node:fs";
import * as path from "node:path";
import { ApiError } from "../core/errors.js";
import { loadJson, writeText } from "../core/store.js";
import type { CommunityEntry, CommunityPermission } from "../lib/community.js";
import type { AppState } from "./appState.js";
import { communityDataDir } from "./moduleData.js";
import { notesApi } from "./modules/notes.js";

const MAX_STORAGE = 5 * 1024 * 1024;
/** The largest request: the data of a module and what goes around it. */
const MAX_REQUEST = MAX_STORAGE + 1024 * 1024;
const MAX_NOTE = 1024 * 1024;
/** Notes a module may create per minute: a broken or hostile one must not flood the vault. */
const NOTES_PER_MINUTE = 20;

/**
 * One per open module. `module` says what the user accepted. A request is the text `[method, ...args]`: an object could
 * be small to send and endless to read, while the length of a text is known before touching it.
 */
export function createCommunityApi(app: AppState, module: CommunityEntry, now: () => number = Date.now): (request: unknown) => unknown {
  const notes = notesApi(app);
  const created: number[] = [];
  const need = (permission: CommunityPermission): void => {
    if (!module.permissions.includes(permission)) throw new ApiError(`El módulo no tiene el permiso ${permission}.`);
  };
  const store = (): string => {
    const file = path.join(app.root, communityDataDir(module.id), "datos.json");
    const dir = path.dirname(file);
    // A vault received from somebody else could carry a link to a file outside it.
    if ([path.dirname(dir), dir, file].some((p) => fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink())) throw new ApiError("La carpeta de datos del módulo es un enlace. No se usa por seguridad.");
    return file;
  };
  /** The same list for both: what the app hides from its own list does not exist for a module. */
  const visible = () => notes.note_index(20_000);

  const methods: Record<string, (...args: unknown[]) => unknown> = {
    "storage.get": () => loadJson(store()),
    "storage.set": (value) => {
      const text = JSON.stringify(value);
      if (text === undefined) throw new ApiError("Solo se puede guardar JSON.");
      if (Buffer.byteLength(text) > MAX_STORAGE) throw new ApiError("Los datos del módulo superan el máximo (5 MB).");
      writeText(store(), text); // without indentation, which multiplies the size of deep data
      return true;
    },
    "notes.list": async () => {
      need("notes:read");
      return (await visible()).map(({ path: rel, title }) => ({ path: rel, title }));
    },
    "notes.read": async (rel) => {
      need("notes:read");
      const note = (await visible()).find((n) => n.path === rel);
      if (!note) throw new ApiError("Esa nota no existe.");
      const { path: at, title, raw } = notes.read_note(note.path);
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

  return (request) => {
    if (typeof request !== "string" || request.length > MAX_REQUEST) throw new ApiError("Petición inválida o demasiado grande.");
    const [method, ...args] = JSON.parse(request) as unknown[];
    if (typeof method !== "string" || !Object.hasOwn(methods, method)) throw new ApiError("Operación desconocida.");
    return methods[method]!(...args);
  };
}
