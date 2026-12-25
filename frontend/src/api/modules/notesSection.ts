// What only the Notes section uses: its explorer, its tags, its graph, the daily note and the templates.
// Reading and writing a file of the vault is in notes.ts, which every module uses.

import * as fs from "node:fs";
import * as path from "node:path";
import { openOrCreateToday } from "../../core/dailyNotes.js";
import { ApiError } from "../../core/errors.js";
import { KnowledgeGraph } from "../../core/knowledgeGraph.js";
import { writeText } from "../../core/store.js";
import { TagIndex } from "../../core/tagIndex.js";
import { listTemplates, readAndExpand } from "../../core/templates.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";
import { oneLine } from "../common.js";
import { invalidateVaultCaches } from "../vaultInvalidate.js";
import { dailyFolder, isInsideOrRoot } from "./notes_extras.js";

export const MAX_TEMPLATE_BYTES = 512 * 1024;
const TAG_RE = /^[A-Za-z0-9_/\-]{1,80}$/;

export function notesSectionApi(app: AppState) {
  function templatePath(name: string): string {
    const cleanName = String(name || "");
    const folder = AppConfig.get_templates_dir(app.root);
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

  function tagIndex(): TagIndex {
    const idx = TagIndex.forVault(app.service.index);
    idx.build(app.service.index.notes(true));
    return idx;
  }

  return {
    create_folder(name: string, parent_rel = ""): { path: string } {
      const n = (name || "").trim();
      if (!n || n.startsWith(".")) {
        throw new ApiError("Nombre de carpeta inválido.");
      }
      const parent = app.resolve(parent_rel, { allowRoot: true });
      const folder = app.service.createFolder(n, parent);
      invalidateVaultCaches(app.root);
      return { path: app.rel(folder) };
    },

    bookmarks(): { path: string; label: string }[] {
      const out: { path: string; label: string }[] = [];
      for (const b of app.service.bookmarksRich()) {
        if (b.type !== "note") continue;
        try {
          const p = app.resolve(b.target || "");
          out.push({ path: app.rel(p), label: b.label || path.parse(p).name });
        } catch {
          continue;
        }
      }
      return out;
    },

    knowledge_graph(): ReturnType<KnowledgeGraph["buildGraph"]> {
      return new KnowledgeGraph(app.root).buildGraph();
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
      const folder = dailyFolder(app.root);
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
